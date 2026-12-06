import { dirname, join } from 'node:path'
import { openArchive, appendMessage, searchMessages } from '../archive.js'
import { listActive, recallMemory, loadActive } from '../active.js'
import { putMemory, renewShallow, expireShallow, listExpiredShallow, decaySalience, trashMemory, restoreTrash, purgeTrash, promoteShallow } from './memory-core.js'
import { exportMemoryBackup, restoreMemoryBackup, mergeMemoryBackup } from './backup.js'
import { savePersona, listPersonaHistory, diffPersona, restorePersona } from './persona.js'
import { appendEmotion, deriveEmotionState, resetEmotionState, reconcileEmotionLedger } from './emotion.js'

function payloadOf(input) { return input?.payload && typeof input.payload === 'object' ? input.payload : {} }

export function createBrainMemory(options = {}) {
  const activePath = options.activePath
  const baseDir = dirname(activePath)
  const archivePath = options.archivePath
  const backupPath = options.backupPath ?? join(baseDir, 'brain-backup.json')
  const personaPath = options.personaPath ?? join(baseDir, 'persona.md')
  const personaHistoryDir = options.personaHistoryDir ?? `${personaPath}.history`
  const emotionPath = options.emotionPath ?? join(baseDir, 'emotion-ledger.jsonl')
  const outcomesPath = options.outcomesPath ?? join(baseDir, 'outcomes.json')
  if (!activePath) throw new Error('activePath is required')
  const withArchive = (callback) => {
    if (!archivePath) throw new Error('archivePath is required for archive operations')
    const db = openArchive(archivePath)
    try { return callback(db) } finally { db.close() }
  }
  const inRange = (createdAt, payload) => {
    const value = Date.parse(createdAt ?? '')
    if (!Number.isFinite(value)) return !payload.from && !payload.to
    const from = Date.parse(payload.from ?? '')
    const to = Date.parse(payload.to ?? '')
    return (!Number.isFinite(from) || value >= from) && (!Number.isFinite(to) || value <= to)
  }
  const queryActive = (payload) => {
    const query = String(payload.query ?? '').trim()
    const candidates = query ? recallMemory(activePath, query, { limit: 100, maxChars: Number.MAX_SAFE_INTEGER }) : listActive(activePath)
    return candidates.filter((item) => (!payload.source || String(item.source ?? '') === String(payload.source)) && inRange(item.createdAt ?? item.updatedAt ?? item.importedAt, payload)).map((item) => ({
      kind: 'active',
      id: String(item.id ?? item.key),
      text: String(item.value ?? ''),
      createdAt: item.createdAt ?? item.updatedAt ?? item.importedAt ?? null,
      source: item.source ?? null,
      archived: Boolean(item.archived),
      trace: { file: activePath, eventId: item.eventId ?? null },
      salience: Number(item.salience ?? 0),
      confidence: Number(item.confidence ?? 0),
    })).sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0) || b.salience - a.salience || b.confidence - a.confidence).slice(0, Math.max(1, Number(payload.limit) || 20)).map(({ salience, confidence, ...item }) => item)
  }
  const queryArchive = (payload) => withArchive((db) => searchMessages(db, payload.query, { limit: payload.limit, from: payload.from, to: payload.to, source: payload.source }).map((item) => ({
    kind: 'archive',
    id: String(item.eventId ?? item.id),
    text: String(item.body ?? ''),
    createdAt: item.createdAt ? new Date(item.createdAt).toISOString() : null,
    source: item.source ?? null,
    archived: Boolean(item.archived || item.source === 'archive' || item.source === 'old-archive'),
    trace: { file: archivePath, eventId: item.eventId ?? null },
  })))
  const searchUnified = (payload) => {
    const scope = String(payload.scope ?? 'active')
    if (!['active', 'archive', 'all'].includes(scope)) throw new Error('scope must be active, archive, or all')
    const items = scope === 'active' ? queryActive(payload) : scope === 'archive' ? queryArchive(payload) : [...queryActive(payload), ...queryArchive(payload)].sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0)).slice(0, Math.max(1, Number(payload.limit) || 20))
    return { scope, items }
  }

  return async function brainMemory(input = {}) {
    const operation = String(input.operation ?? '')
    const payload = payloadOf(input)
    switch (operation) {
      case 'remember': {
        const item = putMemory(activePath, payload, payload.at)
        return { ok: true, operation, result: item }
      }
      case 'search':
        return { ok: true, operation, result: searchUnified(payload) }
      case 'list':
        return { ok: true, operation, result: listActive(activePath, payload.query) }
      case 'shallow_list': {
        expireShallow(activePath, payload.at)
        return { ok: true, operation, result: listExpiredShallow(activePath, payload.limit) }
      }
      case 'promote':
        return { ok: true, operation, result: promoteShallow(activePath, payload.key ?? payload.id, payload.at) }
      case 'archive_append':
        return { ok: true, operation, result: withArchive((db) => appendMessage(db, payload)) }
      case 'archive_search':
        return { ok: true, operation, result: withArchive((db) => searchMessages(db, payload.query, { limit: payload.limit, from: payload.from, to: payload.to })) }
      case 'renew':
        return { ok: true, operation, result: renewShallow(activePath, payload.key ?? payload.id, payload.at) }
      case 'decay':
        return { ok: true, operation, result: decaySalience(activePath, payload) }
      case 'trash':
        return { ok: true, operation, result: trashMemory(activePath, payload.key ?? payload.id, payload.at) }
      case 'restore':
        return { ok: true, operation, result: restoreTrash(activePath, payload.key ?? payload.id, payload.at) }
      case 'purge_trash':
        return { ok: true, operation, result: purgeTrash(activePath, payload.at) }
      case 'backup_plan':
        return { ok: true, operation, result: exportMemoryBackup(activePath, payload.file ?? backupPath, { ...payload, dryRun: true, personaFile: personaPath, emotionFile: emotionPath }) }
      case 'backup_apply':
        return { ok: true, operation, result: payload.merge
          ? mergeMemoryBackup(activePath, payload.file ?? backupPath, { ...payload, dryRun: payload.confirm !== true, personaFile: personaPath, emotionFile: emotionPath })
          : restoreMemoryBackup(activePath, payload.file ?? backupPath, { ...payload, dryRun: payload.confirm !== true, personaFile: personaPath, emotionFile: emotionPath }) }
      case 'persona_write':
        return { ok: true, operation, result: savePersona(personaPath, payload.content, { at: payload.at, historyDir: personaHistoryDir }) }
      case 'persona_history':
        return { ok: true, operation, result: listPersonaHistory(personaPath, { historyDir: personaHistoryDir }) }
      case 'persona_diff':
        return { ok: true, operation, result: diffPersona(personaPath, payload.version ?? payload.file) }
      case 'persona_restore':
        return { ok: true, operation, result: restorePersona(personaPath, payload.version ?? payload.file, { dryRun: payload.confirm !== true }) }
      case 'ledger_status':
        return { ok: true, operation, result: deriveEmotionState(emotionPath, payload) }
      case 'ledger_append':
        return { ok: true, operation, result: appendEmotion(emotionPath, payload, payload.at) }
      case 'ledger_reset':
        return { ok: true, operation, result: resetEmotionState(emotionPath, payload.at) }
      case 'ledger_reconcile':
        return { ok: true, operation, result: reconcileEmotionLedger(emotionPath, payload.outcomesFile ?? outcomesPath) }
      case 'status':
        return { ok: true, operation, result: { active: loadActive(activePath), emotion: deriveEmotionState(emotionPath) } }
      default:
        throw new Error(`unsupported brain memory operation: ${operation}`)
    }
  }
}
