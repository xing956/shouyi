import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'
import { openArchive, appendMessage } from '../src/archive.js'

function createAgent(sections, cleanups, { withSystemPrompt = true } = {}) {
  const agent = { id: 'acceptance-agent', ctx: {} }
  agent.ctx.inject = (names, callback) => {
    assert.deepEqual(names, ['systemPrompt'])
    callback({
      systemPrompt: withSystemPrompt ? {
        section(definition) {
          sections.push(definition)
          return () => { sections.splice(sections.indexOf(definition), 1) }
        },
      } : null,
      effect(effect) {
        const cleanup = effect()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
      },
      logger: { warn() {} },
    })
    return { dispose() {} }
  }
  return agent
}

function createContext(agent, cleanups) {
  const tools = { register() { return () => {} } }
  const events = new Map()
  return {
    inject(names, callback) {
      assert.deepEqual(names, ['agents'])
      callback({
        agents: { list: () => [agent] },
        effect(effect) {
          const cleanup = effect()
          if (typeof cleanup === 'function') cleanups.push(cleanup)
        },
        logger: { warn() {} },
      })
      return { dispose() {} }
    },
    get(name) {
      if (name === 'systemPrompt') throw new Error('boot-time systemPrompt lookup is forbidden')
      return name === 'tools' ? tools : null
    },
    effect(effect) {
      const cleanup = effect()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
    on(name, handler) { events.set(name, handler); return () => events.delete(name) },
    events,
  }
}

test('plugin registers a native agent-scoped Shouyi prompt section without boot-time lookup', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-prompt-'))
  const activePath = join(root, 'active.json')
  const archivePath = join(root, 'archive.sqlite')
  writeFileSync(activePath, JSON.stringify({ version: 1, items: [{ key: 'character', value: '他喜欢的字是守', importance: 1, confidence: 1 }] }))
  const db = openArchive(archivePath)
  appendMessage(db, { eventId: 'recent-1', role: 'user', body: '最近发生的事情 {{不要插值}}', createdAt: '2026-12-06T20:00:00.000Z' })
  db.close()
  const sections = [{ name: 'fish:memory', order: 100, text: '旧记忆', interpolate: false }]
  const cleanups = []
  const agent = createAgent(sections, cleanups)
  const ctx = createContext(agent, cleanups)
  ctx.get = (name) => name === 'tools' ? { register() { return () => {} } } : null
  apply(ctx, { enabled: true, archivePath, activePath, identityPath: join(root, 'identity.json'), crashPath: join(root, 'crash.log'), policyPath: join(root, 'policy.json'), featurePath: join(root, 'features.json'), profilePath: root })
  const section = sections.find((item) => item.name === 'shouyi:memory')
  assert.ok(section)
  assert.equal(section.order, 100)
  assert.equal(section.interpolate, false)
  assert.equal(typeof section.text, 'function')
  assert.match(section.text({ agent }), /最近发生的事情 \{\{不要插值\}\}/)
  assert.match(section.text({ agent }), /他喜欢的字是守/)
  for (const cleanup of cleanups) cleanup()
  rmSync(root, { recursive: true, force: true })
})

test('missing systemPrompt leaves core tools registered', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-prompt-missing-'))
  const sections = []
  const cleanups = []
  const agent = createAgent(sections, cleanups, { withSystemPrompt: false })
  const ctx = createContext(agent, cleanups)
  const registered = []
  ctx.get = (name) => name === 'tools' ? { register(definition) { registered.push(definition.name); return () => {} } } : null
  assert.doesNotThrow(() => apply(ctx, { enabled: true, coreOnly: true, archivePath: join(root, 'archive.sqlite'), activePath: join(root, 'active.json'), identityPath: join(root, 'identity.json'), crashPath: join(root, 'crash.log'), policyPath: join(root, 'policy.json'), featurePath: join(root, 'features.json'), profilePath: root }))
  assert.equal(registered.length, 11)
  assert.equal(sections.some((item) => item.name === 'shouyi:memory'), false)
  for (const cleanup of cleanups) cleanup()
  rmSync(root, { recursive: true, force: true })
})

test('context and activeMemory switches prevent prompt registration', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-prompt-disabled-'))
  writeFileSync(join(root, 'features.json'), JSON.stringify({ context: false, memory: true, archive: true }))
  const sections = []; const cleanups = []; const agent = createAgent(sections, cleanups); const ctx = createContext(agent, cleanups)
  apply(ctx, { enabled: true, activeMemory: false, archivePath: join(root, 'archive.sqlite'), activePath: join(root, 'active.json'), identityPath: join(root, 'identity.json'), crashPath: join(root, 'crash.log'), featurePath: join(root, 'features.json'), policyPath: join(root, 'policy.json'), profilePath: root })
  assert.equal(sections.some((item) => item.name === 'shouyi:memory'), false)
  for (const cleanup of cleanups) cleanup()
  rmSync(root, { recursive: true, force: true })
})

test('archive and durable memory switches work independently', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-prompt-independent-'))
  const archivePath = join(root, 'archive.sqlite'); const activePath = join(root, 'active.json')
  writeFileSync(join(root, 'features.json'), JSON.stringify({ context: true, memory: false, archive: true }))
  writeFileSync(activePath, JSON.stringify({ version: 1, items: [{ key: 'durable', value: '沉淀内容' }] }))
  const db = openArchive(archivePath); appendMessage(db, { eventId: 'archive-only', role: 'user', body: '最近内容', createdAt: '2026-12-06T20:00:00.000Z' }); db.close()
  const sections = []; const cleanups = []; const agent = createAgent(sections, cleanups); const ctx = createContext(agent, cleanups)
  apply(ctx, { enabled: true, archivePath, activePath, activeMemory: true, identityPath: join(root, 'identity.json'), crashPath: join(root, 'crash.log'), policyPath: join(root, 'policy.json'), featurePath: join(root, 'features.json'), profilePath: root })
  const section = sections.find((item) => item.name === 'shouyi:memory')
  assert.ok(section)
  assert.match(section.text({ agent }), /最近内容/)
  assert.doesNotMatch(section.text({ agent }), /沉淀内容/)
  for (const cleanup of cleanups) cleanup()
  rmSync(root, { recursive: true, force: true })
})

test('late agent mount installs once and dispose permits a clean reapply', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-prompt-reapply-'))
  const sections = []; const cleanups = []; const agent = createAgent(sections, cleanups)
  const events = new Map()
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['agents'])
      callback({ agents: { list: () => [] }, effect(effect) { const cleanup = effect(); if (typeof cleanup === 'function') cleanups.push(cleanup) }, logger: { warn() {} } })
      return { dispose() {} }
    },
    get(name) { return name === 'tools' ? { register() { return () => {} } } : null },
    effect(effect) { const cleanup = effect(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
    on(name, handler) { events.set(name, handler); return () => events.delete(name) },
    logger: { warn() {} },
  }
  const config = { enabled: true, archivePath: join(root, 'archive.sqlite'), activePath: join(root, 'active.json'), identityPath: join(root, 'identity.json'), crashPath: join(root, 'crash.log'), policyPath: join(root, 'policy.json'), featurePath: join(root, 'features.json'), profilePath: root }
  apply(ctx, config)
  assert.equal(sections.length, 0)
  events.get('agent/created')({ agent })
  assert.equal(sections.filter((item) => item.name === 'shouyi:memory').length, 1)
  for (const cleanup of [...cleanups]) cleanup()
  sections.length = 0
  cleanups.length = 0
  apply(ctx, config)
  events.get('agent/created')({ agent })
  assert.equal(sections.filter((item) => item.name === 'shouyi:memory').length, 1)
  for (const cleanup of cleanups) cleanup()
  rmSync(root, { recursive: true, force: true })
})
