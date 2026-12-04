import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openArchive, appendMessage, searchMessages } from '../src/archive.js'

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
