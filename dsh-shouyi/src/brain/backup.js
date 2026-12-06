import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { loadMemory } from './memory-core.js'

function nowIso(value) {
  const parsed = value instanceof Date ? value : new Date(value ?? Date.now())
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString()
}

function fileSha256(file) { return createHash('sha256').update(readFileSync(file)).digest('hex') }
function counts(value) { return { active: Array.isArray(value?.items) ? value.items.length : 0, trash: Array.isArray(value?.trash) ? value.trash.length : 0, history: Array.isArray(value?.history) ? value.history.length : 0 } }

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

function backupPayload(activeFile, options = {}) {
  const payload = {
    version: 1,
    createdAt: nowIso(options.at),
    active: loadMemory(activeFile),
  }
  if (options.personaFile && existsSync(options.personaFile)) payload.persona = readFileSync(options.personaFile, 'utf8')
  if (options.emotionFile && existsSync(options.emotionFile)) payload.emotionLedger = readFileSync(options.emotionFile, 'utf8')
  return payload
}

export function exportMemoryBackup(activeFile, backupFile, options = {}) {
  const payload = backupPayload(activeFile, options)
  if (options.dryRun) return { dryRun: true, written: false, backupFile, snapshot: payload, writes: [backupFile] }
  writeJson(backupFile, payload)
  return { dryRun: false, written: true, backupFile, snapshot: payload }
}

function readPayload(backupFile) {
  const parsed = JSON.parse(readFileSync(backupFile, 'utf8'))
  if (parsed?.active && typeof parsed.active === 'object' && !Array.isArray(parsed.active)) return parsed
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray(parsed.items)) return { version: 1, active: parsed }
  throw new Error('backup active payload is required')
}

function mergeActive(current, incoming) {
  const existingKeys = new Set(current.items.map((item) => item.key))
  const items = [...current.items]
  for (const item of incoming.items ?? []) {
    if (!existingKeys.has(item.key)) { items.push(item); existingKeys.add(item.key) }
  }
  const history = [...current.history, ...(incoming.history ?? [])]
  const trashKeys = new Set(current.trash.map((entry) => entry.item?.key))
  const trash = [...current.trash]
  for (const entry of incoming.trash ?? []) {
    const key = entry.item?.key
    if (key && !trashKeys.has(key)) { trash.push(entry); trashKeys.add(key) }
  }
  return { ...current, version: current.version || 1, items, history: history.slice(-5000), trash }
}

export function restoreMemoryBackup(activeFile, backupFile, options = {}) {
  const dryRun = options.dryRun !== false
  const payload = readPayload(backupFile)
  const operationId = options.operationId ?? randomUUID()
  const backupSha256 = fileSha256(backupFile)
  const current = loadMemory(activeFile)
  const next = options.merge ? mergeActive(current, payload.active ?? {}) : payload.active
  const beforeCounts = counts(current)
  const afterCounts = counts(next)
  const writes = [activeFile]
  if (payload.persona !== undefined && options.personaFile) writes.push(options.personaFile)
  if (payload.emotionLedger !== undefined && options.emotionFile) writes.push(options.emotionFile)
  if (dryRun) return { dryRun: true, restored: false, operationId, backupSha256, writes, snapshot: current, data: next, beforeCounts, afterCounts }

  const stamp = Date.now()
  const snapshot = `${activeFile}.snapshot-${stamp}.json`
  const snapshots = [snapshot]
  writeJson(snapshot, current)
  if (payload.persona !== undefined && options.personaFile && existsSync(options.personaFile)) {
    const personaSnapshot = `${options.personaFile}.snapshot-${stamp}`
    copyFileSync(options.personaFile, personaSnapshot)
    snapshots.push(personaSnapshot)
  }
  if (payload.emotionLedger !== undefined && options.emotionFile && existsSync(options.emotionFile)) {
    const emotionSnapshot = `${options.emotionFile}.snapshot-${stamp}`
    copyFileSync(options.emotionFile, emotionSnapshot)
    snapshots.push(emotionSnapshot)
  }
  writeJson(activeFile, next)
  if (payload.persona !== undefined && options.personaFile) writeFileSync(options.personaFile, payload.persona, 'utf8')
  if (payload.emotionLedger !== undefined && options.emotionFile) writeFileSync(options.emotionFile, payload.emotionLedger, 'utf8')
  return { dryRun: false, restored: true, operationId, backupSha256, snapshot, snapshots, writes, data: next, beforeCounts, afterCounts }
}

export function mergeMemoryBackup(activeFile, backupFile, options = {}) {
  return restoreMemoryBackup(activeFile, backupFile, { ...options, merge: true })
}

export const backupMemory = exportMemoryBackup
export const restoreBackup = restoreMemoryBackup
