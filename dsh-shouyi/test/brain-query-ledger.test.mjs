import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createBrainMemory } from '../src/brain/brain-memory.js'
import { appendEmotion, reconcileEmotionLedger } from '../src/brain/emotion.js'

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-query-ledger-'))
  return {
    dir,
    active: join(dir, 'active.json'),
    archive: join(dir, 'archive.sqlite'),
    emotion: join(dir, 'emotion-ledger.jsonl'),
    outcomes: join(dir, 'outcomes.json'),
  }
}

test('brain search defaults to active and returns the unified trace shape', async () => {
  const f = fixture()
  const brain = createBrainMemory({ activePath: f.active, archivePath: f.archive, emotionPath: f.emotion, outcomesPath: f.outcomes })
  await brain({ operation: 'remember', payload: { key: 'topic', value: 'active value', source: 'manual', createdAt: '2026-12-01T00:00:00Z' } })
  const result = await brain({ operation: 'search', payload: { query: 'topic' } })
  assert.equal(result.result.scope, 'active')
  assert.equal(result.result.items.length, 1)
  assert.deepEqual(result.result.items[0], {
    kind: 'active', id: 'topic', text: 'active value', createdAt: '2026-12-01T00:00:00Z', source: 'manual', archived: false,
    trace: { file: f.active, eventId: null },
  })
  rmSync(f.dir, { recursive: true, force: true })
})

test('brain search supports archive and all scopes with time, source, and limit filters', async () => {
  const f = fixture()
  const brain = createBrainMemory({ activePath: f.active, archivePath: f.archive, emotionPath: f.emotion, outcomesPath: f.outcomes })
  await brain({ operation: 'remember', payload: { key: 'same', value: 'active text', source: 'memory', createdAt: '2026-12-02T00:00:00Z' } })
  await brain({ operation: 'archive_append', payload: { eventId: 'old', role: 'user', body: 'same archive old', source: 'chat', createdAt: '2026-12-01T00:00:00Z' } })
  await brain({ operation: 'archive_append', payload: { eventId: 'new', role: 'user', body: 'same archive new', source: 'chat', createdAt: '2026-12-03T00:00:00Z' } })
  const archive = await brain({ operation: 'search', payload: { scope: 'archive', query: 'same', source: 'chat', from: '2026-12-02T00:00:00Z', limit: 1 } })
  assert.equal(archive.result.scope, 'archive')
  assert.equal(archive.result.items.length, 1)
  assert.deepEqual(archive.result.items[0], {
    kind: 'archive', id: 'new', text: 'same archive new', createdAt: '2026-12-03T00:00:00.000Z', source: 'chat', archived: false,
    trace: { file: f.archive, eventId: 'new' },
  })
  const all = await brain({ operation: 'search', payload: { scope: 'all', query: 'same', limit: 5 } })
  assert.deepEqual(all.result.items.map((item) => item.id), ['new', 'same', 'old'])
  rmSync(f.dir, { recursive: true, force: true })
})

test('emotion reconcile reports missing, mismatched, and ignored reset records', () => {
  const f = fixture()
  writeFileSync(f.outcomes, JSON.stringify({ outcomes: [
    { id: 'same', outcome: 'success', gap: 0, wantAgain: true, evidence: 'ok', createdAt: '2026-12-01T00:00:00.000Z' },
    { id: 'old-only', outcome: 'failure', gap: 1, wantAgain: false, evidence: 'old', createdAt: '2026-12-01T00:00:00.000Z' },
  ] }))
  appendEmotion(f.emotion, { id: 'same', outcome: 'failure', gap: 0, wantAgain: true, evidence: 'changed' }, '2026-12-01T00:00:01.000Z')
  appendEmotion(f.emotion, { id: 'new-only', outcome: 'success', gap: 0, wantAgain: true, evidence: 'new' }, '2026-12-02T00:00:00.000Z')
  appendEmotion(f.emotion, { type: 'reset', outcome: 'reset' }, '2026-12-03T00:00:00.000Z')
  const result = reconcileEmotionLedger(f.emotion, f.outcomes)
  assert.equal(result.consistent, false)
  assert.deepEqual(result.missingInEmotion, ['old-only'])
  assert.deepEqual(result.missingInOutcomes, ['new-only'])
  assert.equal(result.mismatched[0].id, 'same')
  assert.equal(result.mismatched[0].fields.includes('outcome'), true)
  rmSync(f.dir, { recursive: true, force: true })
})

test('brain ledger reconciliation uses the new ledger as the status source', async () => {
  const f = fixture()
  const brain = createBrainMemory({ activePath: f.active, archivePath: f.archive, emotionPath: f.emotion, outcomesPath: f.outcomes })
  await brain({ operation: 'ledger_append', payload: { id: 'one', outcome: 'success', at: '2026-12-01T00:00:00Z' } })
  writeFileSync(f.outcomes, JSON.stringify({ outcomes: [] }))
  const status = await brain({ operation: 'ledger_status' })
  const reconcile = await brain({ operation: 'ledger_reconcile' })
  assert.equal(status.result.count, 1)
  assert.equal(reconcile.result.consistent, false)
  assert.deepEqual(reconcile.result.missingInOutcomes, ['one'])
  rmSync(f.dir, { recursive: true, force: true })
})
