import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { putActive, listActive, activeHealth } from '../src/active.js'

test('active memory keeps provenance and revision history', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-memory-'))
  const file = join(dir, 'active.json')
  putActive(file, { key: 'interest.music', value: 'jazz', source: 'e1', confidence: 0.8, related: ['sound'] })
  putActive(file, { key: 'interest.music', value: 'classical', source: 'e2', confidence: 0.6 })
  assert.equal(listActive(file)[0].value, 'classical')
  assert.deepEqual(listActive(file)[0].related, ['sound'])
  assert.equal(activeHealth(file).revisions, 1)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).history[0].source, 'e1')
  rmSync(dir, { recursive: true, force: true })
})


import { recallMemory, decayMemory } from '../src/active.js'

test('recalls associated memories and decays low-confidence items', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-recall-'))
  const file = join(dir, 'active.json')
  putActive(file, { key: 'music.jazz', value: 'jazz', related: ['music'], confidence: 0.9, source: 'e1' })
  putActive(file, { key: 'music.old', value: 'old', confidence: 0.1, source: 'e2' })
  assert.equal(recallMemory(file, 'music')[0].key, 'music.jazz')
  decayMemory(file, 1000000000000)
  assert.equal(listActive(file).some((x) => x.key === 'music.old'), false)
  rmSync(dir, { recursive: true, force: true })
})


test('bounds recalled memory characters', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-budget-'))
  const file = join(dir, 'active.json')
  putActive(file, { key: 'long', value: 'abcdefghij', related: ['topic'], confidence: 0.9, source: 'e1' })
  putActive(file, { key: 'long2', value: 'klmnopqrst', related: ['topic'], confidence: 0.8, source: 'e2' })
  assert.equal(recallMemory(file, 'topic', { maxChars: 12 }).length, 1)
  rmSync(dir, { recursive: true, force: true })
})

test('clamps confidence and repairs malformed active files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-memory-invalid-'))
  const file = join(dir, 'active.json')
  writeFileSync(file, JSON.stringify({ items: 'bad', history: null }))
  putActive(file, { key: 'x', value: 'y', confidence: 9 })
  assert.equal(listActive(file)[0].confidence, 1)
  rmSync(dir, { recursive: true, force: true })
})

test('recall matches multiple natural-language terms', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-terms-'))
  const file = join(dir, 'active.json')
  putActive(file, { key: 'work.shift', value: 'night shift schedule' })
  assert.equal(recallMemory(file, 'work shift').length, 1)
  rmSync(dir, { recursive: true, force: true })
})
