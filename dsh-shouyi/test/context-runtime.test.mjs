import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

test('plugin registers bounded context and workspace tools', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-context-runtime-'))
  writeFileSync(join(root, 'features.json'), JSON.stringify({ memory: true, archive: true, context: true }))
  const defs = new Map(); const cleanups = []
  const ctx = { get: (name) => name === 'tools' ? { register: (definition) => { defs.set(definition.name, definition); return () => {} } } : null, effect: (fn) => cleanups.push(fn), on: () => {}, logger: { warn: () => {} } }
  apply(ctx, { enabled: true, coreOnly: false, archivePath: join(root, 'archive.sqlite'), activePath: join(root, 'active.json'), policyPath: join(root, 'policy.json'), featurePath: join(root, 'features.json'), profilePath: root })
  const pack = await defs.get('shouyi_context_build').execute({ query: 'night shift', tokenBudget: 12, memories: [{ key: 'work.shift', value: 'night shift' }] })
  assert.equal(pack.items.length, 1)
  assert.ok(pack.estimatedTokens <= 12)
  assert.ok((await defs.get('shouyi_context_status').execute({})).enabled)
  assert.equal((await defs.get('shouyi_workspace_search').execute({ root, query: 'missing' })).length, 0)
  for (const cleanup of cleanups) { const close = cleanup(); if (typeof close === 'function') close() }
  rmSync(root, { recursive: true, force: true })
})
