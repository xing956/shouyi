import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openArchive, appendMessage, searchMessages, listRecentMessages, listRecentRounds } from '../src/archive.js'

test('archives text arrays and deduplicates event ids', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-'))
  const db = openArchive(join(dir, 'archive.sqlite'))
  const message = { eventId: 'e1', sessionId: 's1', role: 'user', body: [{ type: 'text', text: 'hello' }, { type: 'text', text: 'world' }] }
  assert.equal(appendMessage(db, message).inserted, true)
  assert.equal(appendMessage(db, message).inserted, false)
  assert.equal(searchMessages(db, 'hello')[0].body, 'hello world')
  db.close(); rmSync(dir, { recursive: true, force: true })
})

test('archive search tolerates punctuation and quoted text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-fts-'))
  const db = openArchive(join(dir, 'archive.sqlite'))
  appendMessage(db, { eventId: 'punct', role: 'user', body: 'a:b "quoted" work.shift' })
  assert.equal(searchMessages(db, 'a:b').length, 1)
  assert.equal(searchMessages(db, '"quoted"').length, 1)
  db.close(); rmSync(dir, { recursive: true, force: true })
})

test('archive searches Chinese text through the bounded local path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-archive-cjk-'))
  const db = openArchive(join(dir, 'archive.sqlite'))
  appendMessage(db, { eventId: 'cjk-1', role: 'user', body: '今天记录了上海的工作安排' })
  const results = searchMessages(db, '上海', 5)
  assert.equal(results.length, 1)
  assert.equal(results[0].body, '今天记录了上海的工作安排')
  assert.equal(results.searchPath, 'like')
  db.close()
})

test('recent archive messages keep conversational text and exclude command noise', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-recent-'))
  const db = openArchive(join(dir, 'archive.sqlite'))
  appendMessage(db, { eventId: 'old', role: 'user', body: '旧消息', createdAt: '2026-12-06T09:00:00.000Z' })
  appendMessage(db, { eventId: 'assistant', role: 'assistant', body: '保留的回答 {{原样}}', createdAt: '2026-12-06T10:00:00.000Z' })
  appendMessage(db, { eventId: 'tool', role: 'tool', body: '工具输出不进入提示词', createdAt: '2026-12-06T11:00:00.000Z' })
  appendMessage(db, { eventId: 'stderr', role: 'assistant', body: '[stderr] 失败输出', createdAt: '2026-12-06T12:00:00.000Z' })
  appendMessage(db, { eventId: 'command', role: 'user', body: '=== 命令回显', createdAt: '2026-12-06T13:00:00.000Z' })
  appendMessage(db, { eventId: 'long', role: 'user', body: '长'.repeat(801), createdAt: '2026-12-06T14:00:00.000Z' })
  appendMessage(db, { eventId: 'sampled', role: 'assistant', body: 'Time sampled while preparing turn 2039, elapsed 20ms', createdAt: '2026-12-06T15:00:00.000Z' })
  appendMessage(db, { eventId: 'local-time', role: 'assistant', body: '当前本地时间：2026-12-07 06:05（GMT+8）。', createdAt: '2026-12-06T16:00:00.000Z' })
  appendMessage(db, { eventId: 'path', role: 'assistant', body: '@shouyi\\shouyi清醒迁移实施交接-20261207.md', createdAt: '2026-12-06T17:00:00.000Z' })
  appendMessage(db, { eventId: 'schedule', role: 'assistant', body: '[SCHEDULE REMINDER BATCH] This is a scheduled message.', createdAt: '2026-12-06T18:00:00.000Z' })
  appendMessage(db, { eventId: 'json', role: 'assistant', body: '{"seed_ids":[],"doing":""}', createdAt: '2026-12-06T19:00:00.000Z' })
  appendMessage(db, { eventId: 'heartbeat-prompt', role: 'user', body: '这是心跳插件素材投递,请你根据当前处境判断要不要开口:……', createdAt: '2026-12-06T20:00:00.000Z' })
  appendMessage(db, { eventId: 'heartbeat-round', role: 'user', body: '这是心跳轮次的反刍备料环节……', createdAt: '2026-12-06T21:00:00.000Z' })
  appendMessage(db, { eventId: 'heartbeat-wanderer', role: 'user', body: '你是心跳的闲逛者。用 web_search 搜索……', createdAt: '2026-12-06T22:00:00.000Z' })
  appendMessage(db, { eventId: 'system-reminder', role: 'user', body: '<system-reminder>当前会话环境说明</system-reminder>', createdAt: '2026-12-06T23:00:00.000Z' })
  const recent = listRecentMessages(db, { limit: 10, maxBodyChars: 200 })
  assert.deepEqual(recent.map((item) => item.eventId), ['long', 'assistant', 'old'])
  assert.equal(recent[0].body, `${'长'.repeat(200)}…`)
  assert.equal(recent[1].body, '保留的回答 {{原样}}')
  db.close(); rmSync(dir, { recursive: true, force: true })
})

test('recent archive query reports sparse filtered results once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-recent-sparse-'))
  const db = openArchive(join(dir, 'archive.sqlite'))
  appendMessage(db, { eventId: 'sparse-valid', role: 'user', body: '只有一条真实消息', createdAt: '2026-12-06T10:00:00.000Z' })
  let warnings = 0
  const options = { limit: 10, onSparse: () => { warnings += 1 } }
  assert.equal(listRecentMessages(db, options).length, 1)
  assert.equal(listRecentMessages(db, options).length, 1)
  assert.equal(warnings, 1)
  db.close(); rmSync(dir, { recursive: true, force: true })
})

test('recent archive rounds pair user messages with following assistant replies', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-rounds-'))
  const db = openArchive(join(dir, 'archive.sqlite'))
  appendMessage(db, { eventId: 'u1', role: 'user', body: '第一轮问题', createdAt: '2026-12-06T10:00:00.000Z' })
  appendMessage(db, { eventId: 'a1', role: 'assistant', body: '第一轮回答'.repeat(100), createdAt: '2026-12-06T10:01:00.000Z' })
  appendMessage(db, { eventId: 'a1-short', role: 'assistant', body: '没有。', createdAt: '2026-12-06T10:02:00.000Z' })
  appendMessage(db, { eventId: 'a1-question', role: 'assistant', body: '？', createdAt: '2026-12-06T10:03:00.000Z' })
  appendMessage(db, { eventId: 'u2', role: 'user', body: '第二轮问题', createdAt: '2026-12-06T11:00:00.000Z' })
  appendMessage(db, { eventId: 'a2', role: 'assistant', body: '第二轮回答', createdAt: '2026-12-06T11:01:00.000Z' })
  const rounds = listRecentRounds(db, { limitRounds: 2, maxUserChars: 200, maxAssistantChars: 200 })
  assert.deepEqual(rounds.map((round) => round.user.eventId), ['u2', 'u1'])
  assert.deepEqual(rounds[0].assistant.map((item) => item.eventId), ['a2'])
  assert.deepEqual(rounds[1].assistant.map((item) => item.eventId), ['a1', 'a1-question'])
  assert.equal(rounds[1].assistant[0].body.length, 201)
  db.close(); rmSync(dir, { recursive: true, force: true })
})
