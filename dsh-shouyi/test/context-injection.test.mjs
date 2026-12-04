import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMemoryInjection } from '../src/context.js'

test('memory injection is bounded to 500 tokens and auditable', () => {
  const memories = Array.from({ length: 50 }, (_, i) => ({ key: `k${i}`, value: '长记忆内容'.repeat(100), source: `source-${i}`, confidence: 1, importance: 1 }))
  const pack = buildMemoryInjection(memories, '长记忆', 500)
  assert.ok(pack.estimatedTokens <= 500)
  assert.equal(pack.audit.tokenLimit, 500)
  assert.equal(pack.audit.selected.length, pack.items.length)
  assert.ok(pack.audit.selected.every((x) => x.source))
})
