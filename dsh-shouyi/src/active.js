import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'

function empty() { return { version: 1, items: [], history: [] } }
function normalizeItem(item) {
  if (!item || typeof item !== 'object') return null
  const key = String(item.key ?? '').trim(); const value = String(item.value ?? '').trim()
  if (!key || !value) return null
  const related = Array.isArray(item.related) ? [...new Set(item.related.map(String).map((x) => x.trim()).filter(Boolean))].slice(0, 64) : []
  const confidence = Number(item.confidence)
  return { ...item, key, value, kind: String(item.kind ?? 'fact'), confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.5, related }
}
export function loadActive(file) {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'))
    return { version: Number(value.version) || 1, items: Array.isArray(value.items) ? value.items.map(normalizeItem).filter(Boolean) : [], history: Array.isArray(value.history) ? value.history.slice(-5000) : [] }
  } catch { return empty() }
}
function save(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
  renameSync(tmp, file)
}
export function putActive(file, input) {
  const data = loadActive(file)
  const key = String(input.key ?? '').trim()
  const value = String(input.value ?? '').trim()
  if (!key || !value) throw new Error('key and value are required')
  const now = new Date().toISOString()
  const previous = data.items.find((x) => x.key === key)
  if (previous) data.history.push({ ...previous, supersededAt: now })
  const confidence = Number(input.confidence)
  const related = Array.isArray(input.related) ? input.related : (previous?.related ?? [])
  const item = { key, value, kind: input.kind ?? 'fact', confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.5, source: input.source ?? null, importedAt: input.importedAt ?? null, importKey: input.importKey ?? null, related: [...new Set(related.map(String).map((x) => x.trim()).filter(Boolean))].slice(0, 64), updatedAt: now }
  data.items = data.items.filter((x) => x.key !== key)
  data.items.push(item)
  data.history = data.history.slice(-5000)
  save(file, data)
  return item
}
export function listActive(file, query = '') {
  const q = String(query).toLowerCase().trim()
  return loadActive(file).items.filter((x) => !q || `${x.key} ${x.value} ${x.kind}`.toLowerCase().includes(q))
}
export function activeHealth(file) { const d = loadActive(file); return { items: d.items.length, revisions: d.history.length, file } }



export function recallMemory(file, query, options = {}) {
  const q = String(query ?? "").toLowerCase().trim()
  if (!q) return []
  const limit = typeof options === "number" ? options : Math.max(1, Number(options.limit) || 8)
  const maxChars = typeof options === "object" ? Math.max(1, Number(options.maxChars) || 12000) : 12000
  const terms = q.match(/[\p{L}\p{N}]+/gu) ?? [q]
  const matches = loadActive(file).items.map((item) => {
    const text = [item.key, item.value, ...(item.related ?? [])].join(" ").toLowerCase()
    const score = terms.reduce((total, term) => total + (text.includes(term) ? 1 : 0), 0)
    return { item, score }
  }).filter((x) => x.score === terms.length).sort((a, b) => (b.score - a.score) || ((b.item.confidence ?? 0) - (a.item.confidence ?? 0)))
  const out = []; let chars = 0
  for (const match of matches) { const size = String(match.item.value ?? "").length; if (out.length >= limit || chars + size > maxChars) break; out.push(match.item); chars += size }
  return out
}
export function decayMemory(file) {
  const data = loadActive(file)
  const kept = []
  for (const item of data.items) {
    if ((item.confidence ?? 0.5) < 0.2) data.history.push({ ...item, forgottenAt: new Date().toISOString() })
    else kept.push(item)
  }
  data.items = kept
  save(file, data)
  return { remaining: kept.length, forgotten: data.history.length }
}


