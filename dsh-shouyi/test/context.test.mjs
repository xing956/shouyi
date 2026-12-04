import test from 'node:test'
import assert from 'node:assert/strict'
import { buildContextPack, estimateTokens, contextPolicy } from '../src/context.js'

test('energy levels select different context tradeoffs', () => {
  assert.equal(contextPolicy('low').lossy, true)
  assert.equal(contextPolicy('medium').lossy, true)
  assert.equal(contextPolicy('high').lossy, false)
  assert.equal(contextPolicy('extreme').lossy, false)
  assert.ok(contextPolicy('extreme').defaultTokenBudget > contextPolicy('high').defaultTokenBudget)
})

test('context pack prioritizes relevant memory and stays under token budget', () => {
  const pack = buildContextPack({
    query: 'night shift',
    tokenBudget: 20,
    memories: [
      { key: 'work.shift', value: 'night shift schedule', confidence: 0.9, source: 'memory-1' },
      { key: 'food', value: 'a long unrelated note', confidence: 1, source: 'memory-2' }
    ],
    messages: [{ eventId: 'm1', role: 'user', body: 'night shift tomorrow', createdAt: '2026-11-28T00:00:00Z' }]
  })
  assert.equal(pack.items[0].source, 'memory-1')
  assert.ok(pack.estimatedTokens <= 20)
  assert.equal(pack.items.filter((item, i, all) => all.findIndex((x) => x.text === item.text) === i).length, pack.items.length)
})

test('context pack handles empty input and CJK token estimates deterministically', () => {
  const empty = buildContextPack({ tokenBudget: 1 })
  assert.deepEqual(empty.items, [])
  assert.ok(estimateTokens('你好世界') >= 4)
  assert.ok(estimateTokens('') >= 0)
})

test('low power may shorten an item while high power preserves it', () => {
  const value = 'a'.repeat(1800)
  const low = buildContextPack({ energyLevel: 'low', memories: [{ key: 'long', value }], query: 'long' })
  const high = buildContextPack({ energyLevel: 'high', memories: [{ key: 'long', value }], query: 'long' })
  assert.equal(low.lossy, true)
  assert.equal(high.lossy, false)
  assert.ok(low.items[0].text.length < high.items[0].text.length)
})
