import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  putShallow,
  renewShallow,
  expireShallow,
  decaySalience,
  trashMemory,
  restoreTrash,
  promoteShallow,
  loadMemory,
} from '../src/brain/memory-core.js'
import { createBrainMemory } from '../src/brain/brain-memory.js'
import { exportMemoryBackup, restoreMemoryBackup, mergeMemoryBackup } from '../src/brain/backup.js'
import { savePersona, listPersonaHistory, diffPersona, restorePersona } from '../src/brain/persona.js'
import { appendEmotion, deriveEmotionState, resetEmotionState } from '../src/brain/emotion.js'

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-brain-'))
  return { dir, active: join(dir, 'active-memory.json'), archive: join(dir, 'archive.sqlite'), backup: join(dir, 'backup.json'), persona: join(dir, 'persona.md'), emotions: join(dir, 'emotion.jsonl') }
}

const DAY = 24 * 60 * 60 * 1000

test('salience decay changes ranking metadata only and keeps active records', () => {
  const { active } = fixture()
  writeFileSync(active, JSON.stringify({ version: 1, items: [
    { key: 'fact', value: 'x', confidence: 0.8, salience: 1 },
    { key: 'trait', value: 'y', confidence: 0.7, salience: 1, kind: 'trait' },
  ], history: [] }))
  const result = decaySalience(active)
  const data = loadMemory(active)
  assert.equal(result.updated, 2)
  assert.equal(data.items.length, 2)
  assert.equal(data.items[0].confidence, 0.8)
  assert.equal(data.items[0].salience, 0.9)
  assert.equal(data.items[1].salience, 0.97)
})

test('shallow memories expire after seven days and renewal extends their deadline', () => {
  const { active } = fixture()
  const start = Date.parse('2026-12-01T00:00:00Z')
  putShallow(active, { key: 'topic', value: 'remember this' }, start)
  renewShallow(active, 'topic', start + 3 * DAY)
  assert.equal(expireShallow(active, start + 7 * DAY - 1).expired, 0)
  assert.equal(expireShallow(active, start + 10 * DAY - 1).expired, 0)
  assert.equal(expireShallow(active, start + 10 * DAY + 1).expired, 1)
  assert.equal(loadMemory(active).items.length, 0)
})

test('trash keeps a memory restorable for thirty days', () => {
  const { active } = fixture()
  const start = Date.parse('2026-12-01T00:00:00Z')
  putShallow(active, { key: 'restore-me', value: 'value' }, start)
  const removed = trashMemory(active, 'restore-me', start + DAY)
  assert.equal(removed.trashed, true)
  assert.equal(loadMemory(active).items.length, 0)
  assert.equal(restoreTrash(active, 'restore-me', start + 29 * DAY).restored, true)
  assert.equal(loadMemory(active).items[0].value, 'value')
  trashMemory(active, 'restore-me', start + DAY)
  assert.equal(restoreTrash(active, 'restore-me', start + 31 * DAY).restored, false)
})

test('backup restore defaults to dry-run and real restore snapshots first', () => {
  const { active, backup } = fixture()
  putShallow(active, { key: 'old', value: 'one' }, Date.now())
  assert.equal(exportMemoryBackup(active, backup).written, true)
  putShallow(active, { key: 'new', value: 'two' }, Date.now())
  const dry = restoreMemoryBackup(active, backup)
  assert.equal(dry.dryRun, true)
  assert.equal(loadMemory(active).items.length, 2)
  const restored = restoreMemoryBackup(active, backup, { dryRun: false })
  assert.equal(restored.restored, true)
  assert.equal(existsSync(restored.snapshot), true)
  assert.match(restored.operationId, /^[0-9a-f-]{36}$/)
  assert.match(restored.backupSha256, /^[0-9a-f]{64}$/)
  assert.equal(restored.beforeCounts.active, 2)
  assert.equal(restored.afterCounts.active, 1)
  assert.equal(loadMemory(active).items.length, 1)
})

test('persona writes keep history, provide diff, and restore a prior version', () => {
  const { persona } = fixture()
  savePersona(persona, '# one', { at: '2026-12-01T00:00:00Z' })
  savePersona(persona, '# two\nline', { at: '2026-12-02T00:00:00Z' })
  const history = listPersonaHistory(persona)
  assert.equal(history.length, 1)
  assert.equal(diffPersona(persona, history[0].path).changed, true)
  const restored = restorePersona(persona, history[0].path)
  assert.equal(restored.restored, true)
  assert.equal(readFileSync(persona, 'utf8'), '# one')
})

test('emotion is append-only and empty or reset-derived state is plain', () => {
  const { emotions } = fixture()
  assert.equal(deriveEmotionState(emotions).tone, 'plain')
  appendEmotion(emotions, { outcome: 'success', gap: 0, wantAgain: true, evidence: 'done' }, '2026-12-01T00:00:00Z')
  assert.equal(deriveEmotionState(emotions).tone, 'positive')
  appendEmotion(emotions, { outcome: 'failure', gap: 1, wantAgain: false }, '2026-12-02T00:00:00Z')
  assert.equal(deriveEmotionState(emotions).count, 2)
  resetEmotionState(emotions, '2026-12-03T00:00:00Z')
  assert.equal(deriveEmotionState(emotions).tone, 'plain')
  assert.equal(deriveEmotionState(emotions).count, 0)
})





test('shallow memories can be promoted before expiry', () => {
  const { active } = fixture()
  const start = Date.parse('2026-12-01T00:00:00Z')
  putShallow(active, { key: 'promote-me', value: 'keep this' }, start)
  const result = promoteShallow(active, 'promote-me', start + DAY)
  assert.equal(result.promoted, true)
  assert.equal(loadMemory(active).items[0].layer, 'core')
  assert.equal(loadMemory(active).items[0].expiresAt, undefined)
  assert.equal(expireShallow(active, start + 20 * DAY).expired, 0)
})

test('brain memory reads and appends the raw archive with a time filter', async () => {
  const { active, archive } = fixture()
  const brain = createBrainMemory({ activePath: active, archivePath: archive })
  const first = await brain({ operation: 'archive_append', payload: { eventId: 'one', role: 'user', body: '原始消息一', createdAt: '2026-12-01T00:00:00Z' } })
  await brain({ operation: 'archive_append', payload: { eventId: 'two', role: 'user', body: '原始消息二', createdAt: '2026-12-03T00:00:00Z' } })
  assert.equal(first.result.inserted, true)
  const result = await brain({ operation: 'archive_search', payload: { query: '原始', from: '2026-12-02T00:00:00Z', to: '2026-12-04T00:00:00Z' } })
  assert.equal(result.result.length, 1)
  assert.equal(result.result[0].body, '原始消息二')
})


test('backup restore rejects a malformed payload before writing', () => {
  const { active, backup } = fixture()
  putShallow(active, { key: 'keep', value: 'keep' }, Date.now())
  writeFileSync(backup, JSON.stringify({ persona: 'invalid-only' }))
  assert.throws(() => restoreMemoryBackup(active, backup, { dryRun: false }), /active/i)
  assert.equal(loadMemory(active).items[0].key, 'keep')
})
