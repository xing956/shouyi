import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMemoryInjection, formatMemoryForPrompt } from '../src/context.js'

test('memory injection is bounded to 500 tokens and auditable', () => {
  const memories = Array.from({ length: 50 }, (_, i) => ({ key: `k${i}`, value: '长记忆内容'.repeat(100), source: `source-${i}`, confidence: 1, importance: 1 }))
  const pack = buildMemoryInjection(memories, '长记忆', 500)
  assert.ok(pack.estimatedTokens <= 500)
  assert.equal(pack.audit.tokenLimit, 500)
  assert.equal(pack.audit.selected.length, pack.items.length)
  assert.ok(pack.audit.selected.every((x) => x.source))
})

test('prompt formatter combines recent and durable memory as readable text under 1400 characters', () => {
  const text = formatMemoryForPrompt({
    recent: [
      { role: 'user', body: '最近发生的事 {{不要插值}}', createdAt: '2026-12-06T20:00:00.000Z' },
      { role: 'assistant', body: '最近的回答', createdAt: '2026-12-06T19:00:00.000Z' },
    ],
    durable: [
      { key: 'home', value: '他住在纽宾凯尚居 hotel', importance: 1, confidence: 1, updatedAt: '2026-12-02T00:00:00.000Z' },
      { key: 'character', value: '他喜欢的字是守', importance: 0.8, confidence: 1, updatedAt: '2026-12-02T00:00:00.000Z' },
    ],
  })
  assert.ok(text.length <= 1400)
  assert.match(text, /【shouyi 记忆·最近】/)
  assert.match(text, /【shouyi 记忆·沉淀】/)
  assert.match(text, /- 12-06 用户：最近发生的事 \{\{不要插值\}\}/)
  assert.match(text, /- 他住在纽宾凯尚居 hotel/)
  assert.doesNotMatch(text, /^\s*[\[{]/)
})

test('prompt formatter is pure and truncates deterministic high-priority items', () => {
  const durable = Object.freeze([
    Object.freeze({ key: 'low', value: '低优先级'.repeat(300), importance: 0.1, confidence: 0.2 }),
    Object.freeze({ key: 'high', value: '高优先级'.repeat(20), importance: 1, confidence: 1 }),
  ])
  const text = formatMemoryForPrompt({ durable }, { maxChars: 100 })
  assert.ok(text.length <= 160)
  assert.match(text, /高优先级/)
  assert.doesNotMatch(text, /低优先级/)
  assert.equal(formatMemoryForPrompt({ recent: [], durable: [] }), '')
})

test('prompt formatter prioritizes recent memory with a 1200/200 split', () => {
  const text = formatMemoryForPrompt({
    recent: Array.from({ length: 10 }, (_, index) => ({ role: 'user', eventId: `recent-${index}`, body: `最近消息${index}${'近'.repeat(100)}`, createdAt: `2026-12-06T20:${String(index).padStart(2, '0')}:00.000Z` })),
    durable: Array.from({ length: 10 }, (_, index) => ({ key: `durable-${index}`, value: `沉淀记忆${index}${'沉'.repeat(100)}`, importance: 1, confidence: 1 })),
  })
  const [recentBlock, durableBlock] = text.split('\n\n')
  assert.ok(recentBlock.length > 900)
  assert.ok(recentBlock.length <= 1200)
  assert.ok(durableBlock.length <= 200)
  assert.ok(text.length <= 1400)
})

test('prompt formatter skips an oversized recent line and continues with later short messages', () => {
  const text = formatMemoryForPrompt({
    recent: [
      { role: 'assistant', eventId: 'long', body: '长回复'.repeat(100), createdAt: '2026-12-06T20:00:00.000Z' },
      { role: 'user', eventId: 'short', body: '短问题', createdAt: '2026-12-06T19:00:00.000Z' },
    ],
  }, { recentMaxChars: 200, durableMaxChars: 200, maxChars: 400 })
  assert.match(text, /短问题/)
  assert.match(text, /跳过/)
})

test('prompt formatter compresses durable memory entries to 60 characters', () => {
  const text = formatMemoryForPrompt({ durable: [{ key: 'long', value: '沉淀'.repeat(100), importance: 1, confidence: 1 }] }, { durableMaxChars: 200, maxChars: 200 })
  const line = text.split('\n').find((item) => item.startsWith('- '))
  assert.ok(line)
  assert.ok(line.length <= 63)
})

test('prompt formatter keeps user text with the paired assistant reply', () => {
  const text = formatMemoryForPrompt({ recentRounds: [{ user: { body: '用户原话', createdAt: '2026-12-06T20:00:00.000Z' }, assistant: [{ body: '守一回答' }] }] }, { recentMaxChars: 1200, durableMaxChars: 200, maxChars: 1400 })
  assert.match(text, /用户原话/)
  assert.match(text, /守一：守一回答/)
})
