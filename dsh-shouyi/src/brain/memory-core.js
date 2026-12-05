import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { openArchive, searchMessages } from '../archive.js'

const DAY_MS = 24 * 60 * 60 * 1000
const SHALLOW_TTL_MS = 7 * DAY_MS
const TRASH_TTL_MS = 30 * DAY_MS

function asTime(value, fallback = Date.now()) {
  const time = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value ?? '')
  return Number.isFinite(time) ? time : fallback
}

function iso(value) { return new Date(asTime(value)).toISOString() }
function clean(value) { return typeof value === 'string' ? value.trim() : String(value ?? '').trim() }
function finite(value, fallback) { const n = Number(value); return Number.isFinite(n) ? n : fallback }

function emptyMemory() { return { version: 1, items: [], history: [], trash: [] } }
function normalizeItem(item) {
  if (!item || typeof item !== 'object') return null
  const key = clean(item.key ?? item.id)
  const value = clean(item.value ?? item.text)
  if (!key || !value) return null
  const normalized = { ...item, key, value }
  if (item.related && Array.isArray(item.related)) normalized.related = [...new Set(item.related.map(clean).filter(Boolean))]
  if (item.confidence !== undefined) normalized.confidence = Math.max(0, Math.min(1, finite(item.confidence, 0.5)))
  if (item.salience !== undefined) normalized.salience = Math.max(0, finite(item.salience, 1))
  return normalized
}

export function loadMemory(file) {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyMemory()
    return {
      ...value,
      version: Number(value.version) || 1,
      items: Array.isArray(value.items) ? value.items.map(normalizeItem).filter(Boolean) : [],
      history: Array.isArray(value.history) ? value.history.slice(-5000) : [],
      trash: Array.isArray(value.trash) ? value.trash.map((entry) => ({ ...entry, item: normalizeItem(entry.item) ?? normalizeItem(entry) })).filter((entry) => entry.item) : [],
    }
  } catch { return emptyMemory() }
}

function saveMemory(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(temporary, JSON.stringify(data, null, 2) + '\n', 'utf8')
  renameSync(temporary, file)
}

function findItem(items, keyOrId) {
  const needle = clean(keyOrId)
  return items.find((item) => item.key === needle || item.id === needle)
}

export function putShallow(file, input, at = Date.now()) {
  const data = loadMemory(file)
  const key = clean(input?.key ?? input?.id)
  const value = clean(input?.value ?? input?.text)
  if (!key || !value) throw new Error('key and value are required')
  const timestamp = asTime(at)
  const previous = findItem(data.items, key)
  const item = {
    ...(previous ?? {}),
    ...(input ?? {}),
    key,
    value,
    layer: 'shallow',
    createdAt: previous?.createdAt ?? iso(timestamp),
    lastMentionedAt: iso(timestamp),
    expiresAt: iso(timestamp + SHALLOW_TTL_MS),
  }
  data.items = data.items.filter((candidate) => candidate.key !== key)
  data.items.push(item)
  saveMemory(file, data)
  return item
}

export function putMemory(file, input, at = Date.now()) {
  if (input?.layer === 'shallow') return putShallow(file, input, at)
  const data = loadMemory(file)
  const key = clean(input?.key ?? input?.id)
  const value = clean(input?.value ?? input?.text)
  if (!key || !value) throw new Error('key and value are required')
  const previous = findItem(data.items, key)
  const timestamp = iso(at)
  if (previous) data.history.push({ ...previous, supersededAt: timestamp })
  const item = { ...(previous ?? {}), ...(input ?? {}), key, value, updatedAt: timestamp }
  data.items = data.items.filter((candidate) => candidate.key !== key)
  data.items.push(item)
  data.history = data.history.slice(-5000)
  saveMemory(file, data)
  return item
}

export function promoteShallow(file, keyOrId, at = Date.now()) {
  const data = loadMemory(file)
  const item = findItem(data.items, keyOrId)
  if (!item || item.layer !== 'shallow') return { promoted: false }
  delete item.expiresAt
  item.layer = 'core'
  item.promotedAt = iso(at)
  saveMemory(file, data)
  return { promoted: true, item }
}

export function renewShallow(file, keyOrId, at = Date.now()) {
  const data = loadMemory(file)
  const item = findItem(data.items, keyOrId)
  if (!item || item.layer !== 'shallow') return { renewed: false }
  const timestamp = asTime(at)
  item.lastMentionedAt = iso(timestamp)
  item.expiresAt = iso(timestamp + SHALLOW_TTL_MS)
  saveMemory(file, data)
  return { renewed: true, item }
}

export function expireShallow(file, at = Date.now()) {
  const data = loadMemory(file)
  const timestamp = asTime(at)
  const expired = []
  const kept = []
  for (const item of data.items) {
    const deadline = item.layer === 'shallow' ? asTime(item.expiresAt, asTime(item.createdAt, Infinity) + SHALLOW_TTL_MS) : Infinity
    if (item.layer === 'shallow' && deadline <= timestamp) {
      const record = { ...item, expiredAt: iso(timestamp), reason: 'shallow-ttl' }
      data.history.push(record)
      expired.push(item)
    } else kept.push(item)
  }
  data.items = kept
  data.history = data.history.slice(-5000)
  if (expired.length) saveMemory(file, data)
  return { expired: expired.length, items: expired }
}

export function listExpiredShallow(file, limit = 10) {
  return loadMemory(file).history.filter((entry) => entry?.reason === 'shallow-ttl' || entry?.expiredAt).slice(-Math.max(1, Number(limit) || 10)).reverse()
}

export function decaySalience(file, options = {}) {
  const data = loadMemory(file)
  const factor = Math.max(0, finite(options.factor, 0.9))
  const traitFactor = Math.max(0, finite(options.traitFactor, 0.97))
  let updated = 0
  for (const item of data.items) {
    const current = Math.max(0, finite(item.salience, 1))
    const trait = item.kind === 'trait' || item.kind === 'personality' || item.layer === 'trait'
    item.salience = current * (trait ? traitFactor : factor)
    updated += 1
  }
  if (updated) saveMemory(file, data)
  return { updated, items: data.items }
}

export function trashMemory(file, keyOrId, at = Date.now()) {
  const data = loadMemory(file)
  const item = findItem(data.items, keyOrId)
  if (!item) return { trashed: false }
  const timestamp = asTime(at)
  data.items = data.items.filter((candidate) => candidate !== item)
  data.trash = data.trash.filter((entry) => entry.item?.key !== item.key)
  data.trash.push({ item, deletedAt: iso(timestamp), expiresAt: iso(timestamp + TRASH_TTL_MS) })
  saveMemory(file, data)
  return { trashed: true, item }
}

export function restoreTrash(file, keyOrId, at = Date.now()) {
  const data = loadMemory(file)
  const timestamp = asTime(at)
  const keptTrash = []
  let restored = null
  for (const entry of data.trash) {
    const item = entry.item
    const match = !restored && (item?.key === clean(keyOrId) || item?.id === clean(keyOrId))
    if (match && asTime(entry.expiresAt, asTime(entry.deletedAt) + TRASH_TTL_MS) > timestamp && !findItem(data.items, keyOrId)) {
      restored = { ...item, restoredAt: iso(timestamp) }
      data.items.push(restored)
    } else if (!match && asTime(entry.expiresAt, 0) > timestamp) keptTrash.push(entry)
  }
  data.trash = keptTrash
  if (restored) saveMemory(file, data)
  return { restored: Boolean(restored), item: restored }
}

export function purgeTrash(file, at = Date.now()) {
  const data = loadMemory(file)
  const timestamp = asTime(at)
  const before = data.trash.length
  data.trash = data.trash.filter((entry) => asTime(entry.expiresAt, 0) > timestamp)
  if (data.trash.length !== before) saveMemory(file, data)
  return { purged: before - data.trash.length, remaining: data.trash.length }
}

export function listMemory(file, query = '') {
  const needle = clean(query).toLowerCase()
  return loadMemory(file).items.filter((item) => !needle || `${item.key} ${item.value}`.toLowerCase().includes(needle))
}

export function searchArchive(file, query, limit = 20) {
  const db = openArchive(file)
  try { return searchMessages(db, query, limit) } finally { db.close() }
}

export const loadActiveMemory = loadMemory

export { DAY_MS, SHALLOW_TTL_MS, TRASH_TTL_MS }
