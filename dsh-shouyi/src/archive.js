import { mkdirSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

export function openArchive(file) {
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA busy_timeout=5000;
    PRAGMA temp_store=MEMORY;
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT UNIQUE,
      session_id TEXT,
      role TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'dsh',
      body_sha256 TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(body, content='messages', content_rowid='id');`)
  try { db.exec(`INSERT INTO messages_fts(messages_fts) VALUES('integrity-check')`) } catch { db.exec(`INSERT INTO messages_fts(messages_fts) VALUES('rebuild')`) }
  return db
}

export function appendMessage(db, message) {
  const rawBody = message.body ?? ''
  const body = Array.isArray(rawBody) ? rawBody.map((part) => {
    if (typeof part === 'string') return part
    const type = String(part?.type ?? '').toLowerCase()
    return type === 'text' && !['reasoning', 'thinking', 'tool-call', 'tool_result'].includes(type) && typeof part.text === 'string' ? part.text : ''
  }).filter(Boolean).join(' ') : String(rawBody)
  if (!body) throw new Error('body is required')
  const createdAt = message.createdAt ?? new Date().toISOString()
  const hash = createHash('sha256').update(body, 'utf8').digest('hex')
  const eventId = message.eventId ?? `${message.sessionId ?? ''}:${createdAt}:${hash}`
  const windowMs = Math.max(0, Number(message.dedupeWindowMs ?? 86400000))
  if (windowMs > 0) {
    const since = new Date(Date.parse(createdAt) - windowMs).toISOString()
    const duplicate = db.prepare('SELECT event_id AS eventId FROM messages WHERE body_sha256 = ? AND created_at >= ? ORDER BY id DESC LIMIT 1').get(hash, since)
    if (duplicate) return { eventId, inserted: false, duplicate: 'content', sha256: hash, duplicateEventId: duplicate.eventId }
  }
  const stmt = db.prepare(`INSERT OR IGNORE INTO messages(event_id,session_id,role,body,created_at,source,body_sha256) VALUES(?,?,?,?,?,?,?)`)
  const result = stmt.run(eventId, message.sessionId ?? null, String(message.role ?? 'unknown'), body, createdAt, message.source ?? 'dsh', hash)
  if (result.changes) db.prepare(`INSERT INTO messages_fts(rowid,body) VALUES(last_insert_rowid(),?)`).run(body)
  return { eventId, inserted: Boolean(result.changes), sha256: hash }
}

export function searchMessages(db, query, limitOrOptions = 20) {
  const options = limitOrOptions && typeof limitOrOptions === 'object' ? limitOrOptions : { limit: limitOrOptions }
  const q = String(query ?? '').trim()
  if (!q) return []
  const cap = Math.max(1, Math.min(100, Number(options.limit) || 20))
  const shortCjk = [...q].some((x) => /\p{Script=Han}/u.test(x)) && [...q].length < 3
  const filters = []
  const values = []
  const from = Date.parse(options.from ?? '')
  const to = Date.parse(options.to ?? '')
  if (Number.isFinite(from)) { filters.push('m.created_at >= ?'); values.push(new Date(from).toISOString()) }
  if (Number.isFinite(to)) { filters.push('m.created_at <= ?'); values.push(new Date(to).toISOString()) }
  if (options.source) { filters.push('m.source = ?'); values.push(String(options.source)) }
  const suffix = filters.length ? ' AND ' + filters.join(' AND ') : ''
  try {
    let results
    if (shortCjk) {
      results = db.prepare('SELECT m.id,m.event_id as eventId,m.session_id as sessionId,m.role,m.body,m.created_at as createdAt,m.source FROM messages m WHERE m.body LIKE ?' + suffix + ' ORDER BY m.id DESC LIMIT ?').all('%' + q + '%', ...values, cap)
      Object.defineProperty(results, 'searchPath', { value: 'like', enumerable: false })
      return results
    }
    results = db.prepare('SELECT m.id,m.event_id as eventId,m.session_id as sessionId,m.role,m.body,m.created_at as createdAt,m.source FROM messages_fts f JOIN messages m ON m.id=f.rowid WHERE messages_fts MATCH ?' + suffix + ' ORDER BY m.id DESC LIMIT ?').all(q, ...values, cap)
    Object.defineProperty(results, 'searchPath', { value: 'fts', enumerable: false })
    return results
  } catch {
    const results = db.prepare('SELECT m.id,m.event_id as eventId,m.session_id as sessionId,m.role,m.body,m.created_at as createdAt,m.source FROM messages m WHERE m.body LIKE ?' + suffix + ' ORDER BY m.id DESC LIMIT ?').all('%' + q + '%', ...values, cap)
    Object.defineProperty(results, 'searchPath', { value: 'like-fallback', enumerable: false })
    return results
  }
}

const ARCHIVE_PROMPT_NOISE = /(^===|^<system-reminder>|\[stderr\]|traceback|exit code|^time sampled\b|^当前本地时间[:：]|^@\S+\.(?:md|js|mjs|txt|json)(?:\s|$)|^\[(?:schedule reminder|scheduled|心跳)|^这是心跳插件素材投递|^这是心跳轮次|^你是心跳的)/i
const sparseReports = new WeakSet()

function isStructuredOutput(body) {
  if (!/^[{[]/.test(body)) return false
  try { JSON.parse(body); return true } catch { return false }
}

function cleanPromptBody(rawBody, maxBodyChars) {
  const body = String(rawBody ?? '').trim()
  if (!body || ARCHIVE_PROMPT_NOISE.test(body) || isStructuredOutput(body)) return null
  return body.length > maxBodyChars ? `${body.slice(0, maxBodyChars)}…` : body
}

export function listRecentMessages(db, options = {}) {
  const limit = Math.max(1, Math.min(100, Number(options.limit) || 40))
  const maxBodyChars = Math.max(1, Number(options.maxBodyChars) || 800)
  const rows = db.prepare(`
    SELECT event_id AS eventId, session_id AS sessionId, role, body,
           created_at AS createdAt, source
      FROM messages
     WHERE role IN ('user', 'assistant')
     ORDER BY created_at DESC, id DESC
     LIMIT ?
  `).all(Math.min(1000, limit * 10))
  const filtered = rows.map((row) => ({ ...row, body: cleanPromptBody(row.body, maxBodyChars) })).filter((row) => row.body).slice(0, limit)
  if (filtered.length < Math.min(10, limit) && typeof options.onSparse === 'function' && !sparseReports.has(options)) {
    sparseReports.add(options)
    options.onSparse({ requested: limit, returned: filtered.length })
  }
  return filtered
}

export function listRecentRounds(db, options = {}) {
  const limitRounds = Math.max(1, Math.min(50, Number(options.limitRounds) || 20))
  const maxUserChars = Math.max(1, Number(options.maxUserChars) || 200)
  const maxAssistantChars = Math.max(1, Number(options.maxAssistantChars) || 200)
  const users = db.prepare(`
    SELECT id, event_id AS eventId, session_id AS sessionId, role, body,
           created_at AS createdAt, source
      FROM messages
     WHERE role = 'user'
     ORDER BY id DESC
     LIMIT ?
  `).all(Math.min(500, limitRounds * 10)).map((row) => ({
    ...row,
    body: cleanPromptBody(row.body, maxUserChars),
  })).filter((row) => row.body).slice(0, limitRounds).sort((a, b) => a.id - b.id)
  if (!users.length) return []
  const assistants = db.prepare(`
    SELECT id, event_id AS eventId, session_id AS sessionId, role, body,
           created_at AS createdAt, source
      FROM messages
     WHERE role = 'assistant' AND id > ?
     ORDER BY id ASC
     LIMIT 1000
  `).all(users[0].id).map((row) => ({
    ...row,
    body: cleanPromptBody(row.body, maxAssistantChars),
  })).filter((row) => row.body && (row.body.length > 4 || /[?？]/u.test(row.body)))
  const rounds = users.map((user, index) => ({ roundId: String(user.eventId), user, assistant: [] }))
  for (const assistant of assistants) {
    const index = users.findIndex((user, userIndex) => assistant.id > user.id && (userIndex === users.length - 1 || assistant.id < users[userIndex + 1].id))
    if (index >= 0) rounds[index].assistant.push(assistant)
  }
  const result = rounds.reverse()
  if (result.length < Math.min(10, limitRounds) && typeof options.onSparse === 'function' && !sparseReports.has(options)) {
    sparseReports.add(options)
    options.onSparse({ requested: limitRounds, returned: result.length })
  }
  return result
}

export function archiveHealth(db) {
  return db.prepare('SELECT (SELECT count(*) FROM messages) AS messages, (SELECT count(*) FROM messages_fts) AS indexed').get()
}


