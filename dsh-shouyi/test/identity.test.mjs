import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadIdentity, bindSession, updateIdentity } from '../src/identity.js'

test('keeps one subject across sessions and reloads', () => {
  const dir = mkdtempSync(join(tmpdir(), "shouyi-id-"))
  const file = join(dir, "identity.json")
  const a = loadIdentity(file)
  const b = bindSession(a, "session-a")
  const c = bindSession(b, "session-b")
  assert.equal(c.subjectId, a.subjectId)
  assert.equal(c.sessions.length, 2)
  updateIdentity(file, c)
  assert.equal(loadIdentity(file).subjectId, a.subjectId)
  rmSync(dir, { recursive: true, force: true })
})

test('repairs incomplete identity records without changing a valid subject id', () => {
  const dir = mkdtempSync(join(tmpdir(), "shouyi-id-repair-"))
  const file = join(dir, "identity.json")
  writeFileSync(file, JSON.stringify({ subjectId: 'stable', sessions: 'bad' }))
  const identity = loadIdentity(file)
  assert.equal(identity.subjectId, 'stable')
  assert.deepEqual(identity.sessions, [])
  rmSync(dir, { recursive: true, force: true })
})

test('persists a newly created subject identity immediately', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-id-new-'))
  const file = join(dir, 'identity.json')
  const first = loadIdentity(file)
  updateIdentity(file, first)
  assert.equal(loadIdentity(file).subjectId, first.subjectId)
  rmSync(dir, { recursive: true, force: true })
})
