import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, toDshParameters } from '../index.js'

function assertValueSchema(spec, path) {
  assert.equal(typeof spec, 'object', `${path} must be an object`)
  assert.equal(typeof spec.type, 'string', `${path}.type must be a string`)
  assert.equal(typeof spec.description, 'string', `${path}.description must be a string`)
  if (spec.type === 'object') {
    assert.equal(typeof spec.additionalProperties, 'boolean', `${path}.additionalProperties must be boolean`)
    for (const [key, nested] of Object.entries(spec.properties ?? {})) assertValueSchema(nested, `${path}.properties.${key}`)
  }
  if (spec.type === 'array' && spec.items) assertValueSchema(spec.items, `${path}.items`)
}

test('plugin entry registers and executes core runtime tools', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-runtime-'))
  writeFileSync(join(root, 'features.json'), JSON.stringify({ memory: true, archive: true, life: true, learning: true, computer: true, browser: true, vision: true, connectors: true, console: true, budget: true, context: true }))
  const defs = new Map()
  const disposers = []
  const ctx = {
    get: (name) => name === 'tools' ? { register: (definition) => { defs.set(definition.name, definition); return () => defs.delete(definition.name) } } : null,
    effect: (fn) => disposers.push(fn),
    on: () => {},
    logger: { warn: () => {} }
  }
  apply(ctx, { enabled: true, coreOnly: false, archivePath: join(root, 'archive.sqlite'), activePath: join(root, 'active.json'), autonomyPath: join(root, 'autonomy.json'), policyPath: join(root, 'policy.json'), featurePath: join(root, 'features.json'), profilePath: root, videoBinary: 'ffmpeg', desktopBinary: 'agent-desktop' })
  assert.equal(defs.size, 46)
  for (const [name, definition] of defs) {
    for (const [key, spec] of Object.entries(definition.parameters ?? {})) assertValueSchema(spec, `${name}.parameters.${key}`)
    assert.ok(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'].includes(definition.output?.schema?.type), `${name}.output.schema.type`)
    assert.equal(typeof definition.output?.render, 'function', `${name}.output.render`)
  }
  assert.equal(defs.get('shouyi_memory_import').parameters.sources.required, true)
  assert.equal(defs.get('shouyi_life_finish').parameters.result.type, 'json')
  const health = await defs.get('shouyi_health').execute({})
  assert.equal(health.archive.messages, 0)
  const identity = await defs.get('shouyi_identity').execute({})
  assert.match(identity.subjectId, /^[0-9a-f-]{36}$/)
  const memory = await defs.get('shouyi_memory_put').execute({ key: 'test.preference', value: 'bounded' })
  assert.equal(memory.status, 'pending')
  const pending = await defs.get('shouyi_memory_pending').execute({})
  assert.equal(pending.length, 1)
  await defs.get('shouyi_memory_review').execute({ id: pending[0].id, action: 'confirm' })
  const recalled = await defs.get('shouyi_memory_recall').execute({ query: 'test.preference', maxChars: 200 })
  assert.equal(recalled.length, 1)
  const policy = await defs.get('shouyi_policy').execute({})
  assert.equal(policy.allowPublishing, false)
  assert.equal((await defs.get('shouyi_feature_status').execute({})).vision, true)
  assert.equal((await defs.get('shouyi_autonomy_tick').execute({ now: 600000, intervalMs: 1000 })).status, 'silent')
  await defs.get('shouyi_set_pause').execute({ paused: true })
  assert.equal((await defs.get('shouyi_autonomy_tick').execute({ now: 700000, intervalMs: 1000 })).status, 'paused')
  await defs.get('shouyi_set_pause').execute({ paused: false })
  assert.equal((await defs.get('shouyi_check_action').execute({ action: { type: 'publish' } })).permission.allowed, false)
  assert.equal((await defs.get('shouyi_connector_set').execute({ id: 'qq', enabled: true })).enabled, true)
  for (const dispose of disposers) { const cleanup = dispose(); if (typeof cleanup === 'function') cleanup() }
  rmSync(root, { recursive: true, force: true })
})

test('plugin entry disposes earlier registrations when a later registration fails', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-register-failure-'))
  const crashPath = join(homedir(), '.dsh', 'shouyi', 'crash.log')
  const crashBefore = existsSync(crashPath) ? readFileSync(crashPath, 'utf8') : ''
  let calls = 0
  let disposed = 0
  const effects = []
  const ctx = {
    get: (name) => name === 'tools' ? { register: () => { calls += 1; if (calls === 2) throw new Error('register failed'); return () => { disposed += 1 } } } : null,
    effect: (effect) => effects.push(effect),
    on: () => {},
    logger: { warn: () => {} }
  }
  try {
    assert.throws(() => apply(ctx, { enabled: true, coreOnly: true, archivePath: join(root, 'archive.sqlite'), activePath: join(root, 'active.json'), policyPath: join(root, 'policy.json'), featurePath: join(root, 'features.json'), profilePath: root }), /register failed/)
    assert.equal(disposed, 1)
    const crashAfter = existsSync(crashPath) ? readFileSync(crashPath, 'utf8') : ''
    assert.match(crashAfter.slice(crashBefore.length), /@ register:shouyi_[a-z_]+/)
    assert.doesNotThrow(() => effects.forEach((effect) => {
      const cleanup = effect()
      if (typeof cleanup === 'function') cleanup()
    }))
  } finally {
    if (crashBefore === '') {
      if (existsSync(crashPath)) unlinkSync(crashPath)
    } else {
      writeFileSync(crashPath, crashBefore)
    }
    rmSync(root, { recursive: true, force: true })
  }
})

test('parameter normalization recurses through nested objects and arrays', () => {
  const normalized = toDshParameters({
    type: 'object',
    properties: {
      config: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'] },
      items: { type: 'array', items: { type: 'object', properties: { value: {} }, required: ['value'] } },
    },
    required: ['config'],
  })
  assert.equal(normalized.config.required, true)
  assert.equal(normalized.config.additionalProperties, true)
  assert.equal(normalized.config.properties.enabled.type, 'boolean')
  assert.equal(normalized.config.properties.enabled.required, true)
  assert.equal(normalized.items.items.type, 'object')
  assert.equal(normalized.items.items.additionalProperties, true)
  assert.equal(normalized.items.items.properties.value.type, 'json')
  assert.equal(normalized.items.items.properties.value.required, true)
})
