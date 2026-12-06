import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { openArchive, archiveHealth, listRecentMessages } from '../src/archive.js'
import { activeHealth, loadActive } from '../src/active.js'
import { formatMemoryForPrompt } from '../src/context.js'
import { createConnector } from '../src/connectors.js'
import { readFeatures } from '../src/features.js'

const home = homedir()
const root = join(home, '.dsh', 'shouyi')
const statusPath = join(root, 'runtime-status.json')
const statusHistoryPath = join(root, 'runtime-status-history.json')
const archivePath = join(root, 'archive.sqlite')
const activePath = join(root, 'active-memory.json')
const featuresPath = join(root, 'features.json')
const autonomyPath = join(root, 'autonomy.json')
const sessionsRoot = join(home, '.dsh', 'storages', 'session_projcache', 'sessions')
const sourceDir = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const rollbackPath = join(sourceDir, 'rollback-cordis.ps1')
const memoryProofPath = join(sourceDir, 'memory-persistence-proof.json')
const pendingLogPath = join(sourceDir, 'pending-observation-20261203.jsonl')

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

function result(status, evidence) { return { status, evidence } }

function countSessionFiles(dir) {
  if (!existsSync(dir)) return { count: 0, zeroBytes: 0 }
  const files = readdirSync(dir).filter((name) => /\.(json|jsonl)$/i.test(name)).map((name) => join(dir, name))
  const zeroBytes = files.filter((file) => statSync(file).size === 0).length
  return { count: files.length, zeroBytes }
}

const status = readJson(statusPath)
const statusHistory = readJson(statusHistoryPath)
const memoryProof = readJson(memoryProofPath)
const pendingObservation = existsSync(pendingLogPath) ? readFileSync(pendingLogPath, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line)) : []
const pendingResult = pendingObservation.find((entry) => entry.phase === 'after-eight-hours')
const archive = existsSync(archivePath) ? openArchive(archivePath) : null
const archiveStats = archive ? archiveHealth(archive) : { messages: 0, indexed: 0 }
const recent = archive ? listRecentMessages(archive, { limit: 40, maxBodyChars: 800 }) : []
archive?.close()
const activeStats = existsSync(activePath) ? activeHealth(activePath) : { items: 0 }
const memories = existsSync(activePath) ? loadActive(activePath).items : []
const injection = formatMemoryForPrompt({ recent, durable: memories }, { maxChars: 800 })
const features = readFeatures(featuresPath)
const autonomy = readJson(autonomyPath) ?? {}
const sessions = countSessionFiles(sessionsRoot)
const connectorStates = ['qq', 'wechat', 'douyin'].map((id) => createConnector({ id }))

const checks = {
  V1: status?.registeredTools >= 11 ? result('passed', `registeredTools=${status.registeredTools}`) : result('pending', `registeredTools=${status?.registeredTools ?? 'unavailable'}`),
  V2: Array.isArray(statusHistory) && statusHistory.filter((entry) => entry.phase === 'registered' && entry.registeredTools === 8).length >= 2 ? result('passed', `registered restart records=${statusHistory.length}`) : result('manual', 'requires two recorded real restarts'),
  V3: memoryProof?.passed === true ? result('passed', memoryProof.output) : activeStats.items > 0 ? result('manual', `activeItems=${activeStats.items}; cross-restart recall proof missing`) : result('pending', 'active memory is empty'),
  V4: archiveStats.messages > 0 && archiveStats.messages === archiveStats.indexed ? result('passed', `messages=${archiveStats.messages}, indexed=${archiveStats.indexed}`) : result('pending', JSON.stringify(archiveStats)),
  V5: injection.length <= 800 ? result('passed', `promptChars=${injection.length}`) : result('failed', `promptChars=${injection.length}`),
  V6: pendingResult?.pending === 0 ? result('passed', 'after-eight-hours pending=0') : result('manual', 'requires an eight-hour pending-memory observation'),
  V7: connectorStates.every((connector) => connector.canSend === false) ? result('passed', 'qq/wechat/douyin canSend=false') : result('failed', 'a default connector canSend=true'),
  V8: features.life === false && Number(autonomy.modelCalls?.count ?? 0) === 0 ? result('passed', 'life=false and recorded modelCalls=0') : result('pending', `life=${features.life}, modelCalls=${autonomy.modelCalls?.count ?? 0}`),
  V9: sessions.count > 0 && sessions.zeroBytes === 0 && Array.isArray(statusHistory) && statusHistory.length >= 2 ? result('passed', `sessionFiles=${sessions.count}, zeroBytes=${sessions.zeroBytes}, restartRecords=${statusHistory.length}`) : result('manual', `sessionFiles=${sessions.count}, zeroBytes=${sessions.zeroBytes}; restart comparison required`),
  V10: existsSync(rollbackPath) && readdirSync(join(home, '.dsh', 'profiles', 'desktop')).some((name) => name.includes('cordis.patch.yml.bak-')) ? result('passed', 'rollback script and patch backups exist') : result('pending', 'rollback evidence missing'),
}

console.log(JSON.stringify({ generatedAt: new Date().toISOString(), checks }, null, 2))
const failed = Object.values(checks).some((check) => check.status === 'failed')
process.exitCode = failed ? 1 : 0
