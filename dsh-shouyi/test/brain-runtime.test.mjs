import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

test('plugin exposes brain, atomic hand, and heartbeat interfaces beside legacy core tools', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-brain-runtime-'))
  writeFileSync(join(root, 'features.json'), JSON.stringify({ memory: true, archive: true, context: true, heartbeat: false, hand: true }))
  const defs = new Map()
  const effects = []
  const ctx = {
    get: (name) => name === 'tools' ? { register(definition) { defs.set(definition.name, definition); return () => {} } } : null,
    effect: (fn) => effects.push(fn),
    on: () => {},
    logger: { warn: () => {} },
  }
  apply(ctx, {
    enabled: true,
    coreOnly: true,
    archivePath: join(root, 'archive.sqlite'),
    activePath: join(root, 'active.json'),
    policyPath: join(root, 'policy.json'),
    featurePath: join(root, 'features.json'),
    emotionPath: join(root, 'emotion.jsonl'),
    profilePath: root,
    desktopRunner: async () => ({ ok: true, evidence: { state: 'snapshot' } }),
  })

  for (const name of ['shouyi_health', 'shouyi_brain_memory', 'shouyi_hand_action', 'shouyi_heartbeat_control']) assert.ok(defs.has(name), name)
  const memory = await defs.get('shouyi_brain_memory').execute({ operation: 'remember', payload: { key: 'phase-one', value: 'brain' } })
  assert.equal(memory.ok, true)
  const found = await defs.get('shouyi_brain_memory').execute({ operation: 'search', payload: { query: 'phase-one' } })
  assert.equal(found.ok, true)
  assert.equal(found.result.length, 1)
  await defs.get('shouyi_brain_memory').execute({ operation: 'remember', payload: { key: 'trash-me', value: 'keep me', layer: 'shallow' } })
  await defs.get('shouyi_brain_memory').execute({ operation: 'trash', payload: { key: 'trash-me' } })
  await defs.get('shouyi_brain_memory').execute({ operation: 'remember', payload: { key: 'after-trash', value: 'preserve trash' } })
  const restored = await defs.get('shouyi_brain_memory').execute({ operation: 'restore', payload: { key: 'trash-me' } })
  assert.equal(restored.result.restored, true)
  const hand = await defs.get('shouyi_hand_action').execute({ kind: 'desktop_snapshot', payload: {} })
  assert.equal(hand.ok, true)
  assert.match(readFileSync(join(root, 'emotion.jsonl'), 'utf8'), /\"outcome\":\"success\"/)
  const heartbeat = await defs.get('shouyi_heartbeat_control').execute({ operation: 'status' })
  assert.equal(heartbeat.enabled, false)

  for (const effect of effects) { const cleanup = effect(); if (typeof cleanup === 'function') cleanup() }
  rmSync(root, { recursive: true, force: true })
})
