import { dirname, join } from 'node:path'
import { openArchive, appendMessage, searchMessages } from '../archive.js'
import { listActive, recallMemory, loadActive } from '../active.js'
import { putMemory, renewShallow, expireShallow, listExpiredShallow, decaySalience, trashMemory, restoreTrash, purgeTrash, promoteShallow } from './memory-core.js'
import { exportMemoryBackup, restoreMemoryBackup, mergeMemoryBackup } from './backup.js'
import { savePersona, listPersonaHistory, diffPersona, restorePersona } from './persona.js'
import { appendEmotion, deriveEmotionState, resetEmotionState } from './emotion.js'

function payloadOf(input) { return input?.payload && typeof input.payload === 'object' ? input.payload : {} }

export function createBrainMemory(options = {}) {
  const activePath = options.activePath
  const baseDir = dirname(activePath)
  const archivePath = options.archivePath
  const backupPath = options.backupPath ?? join(baseDir, 'brain-backup.json')
  const personaPath = options.personaPath ?? join(baseDir, 'persona.md')
  const personaHistoryDir = options.personaHistoryDir ?? `${personaPath}.history`
  const emotionPath = options.emotionPath ?? join(baseDir, 'emotion-ledger.jsonl')
  if (!activePath) throw new Error('activePath is required')
  const withArchive = (callback) => {
    if (!archivePath) throw new Error('archivePath is required for archive operations')
    const db = openArchive(archivePath)
    try { return callback(db) } finally { db.close() }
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
        return { ok: true, operation, result: recallMemory(activePath, payload.query, { limit: payload.limit, maxChars: payload.maxChars }) }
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
      case 'status':
        return { ok: true, operation, result: { active: loadActive(activePath), emotion: deriveEmotionState(emotionPath) } }
      default:
        throw new Error(`unsupported brain memory operation: ${operation}`)
    }
  }
}
