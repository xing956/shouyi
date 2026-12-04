import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bufferMemory, listPending } from '../src/memory-buffer.js'

test('pending memory expires after eight hours', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-pending-'))
  const created = new Date('2026-12-03T00:00:00.000Z')
  bufferMemory(dir, { key: 'old', value: 'discard me' }, created)
  assert.equal(listPending(dir, created.getTime() + 8 * 60 * 60 * 1000 + 1).length, 0)
})

test('pending memory keeps at most twenty newest entries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-pending-limit-'))
  const start = new Date('2026-12-03T00:00:00.000Z')
  for (let i = 0; i < 21; i += 1) bufferMemory(dir, { key: `k${i}`, value: `v${i}` }, new Date(start.getTime() + i))
  const pending = listPending(dir, start.getTime() + 21)
  assert.equal(pending.length, 20)
  assert.equal(pending.some((item) => item.key === 'k0'), false)
  assert.equal(pending.some((item) => item.key === 'k20'), true)
})
