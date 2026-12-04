import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

test('plugin leaves system prompt injection disabled by default', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-prompt-')); const sections = []
  writeFileSync(join(root, 'features.json'), JSON.stringify({ memory: true, archive: true, context: true }))
  const effects = []; const ctx = { systemPrompt: { section: (value) => sections.push(value) }, get: () => ({ register: () => () => {} }), effect: (fn) => effects.push(fn), on: () => {}, logger: { warn: () => {} } }
  apply(ctx, { enabled: true, archivePath: join(root, 'archive.sqlite'), activePath: join(root, 'active.json'), featurePath: join(root, 'features.json'), profilePath: root })
  assert.equal(sections.length, 0)
  for (const effect of effects) { const cleanup = effect(); if (typeof cleanup === 'function') cleanup() }; rmSync(root, { recursive: true, force: true })
})
