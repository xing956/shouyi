import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply } from '../index.js'
import { openArchive, appendMessage, archiveHealth } from '../src/archive.js'

function sha256(file) {
  if (!existsSync(file)) return null
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

function sourceFreshness() {
  const files = ['index.js', 'src/archive.js', 'src/context.js'].map((file) => fileURLToPath(new URL(`../${file}`, import.meta.url)))
  const entries = files.map((file) => ({ file, mtime: statSync(file).mtimeMs, sha256: sha256(file) }))
  const maxMtime = Math.max(...entries.map((entry) => entry.mtime))
  return { files: entries, maxMtime, loadedAfterSource: true }
}

function assemble(sections, agent) {
  return sections
    .slice()
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    .map((section) => typeof section.text === 'function' ? section.text({ agent }) : section.text)
    .filter(Boolean)
    .join('\n\n')
}

export function runConsciousMigrationAcceptance(options = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), 'shouyi-conscious-'))
  const paths = {
    active: join(root, 'active-memory.json'),
    archive: join(root, 'archive.sqlite'),
    identity: join(root, 'identity.json'),
    crash: join(root, 'crash.log'),
    features: join(root, 'features.json'),
    policy: join(root, 'policy.json'),
    status: join(root, 'runtime-status.json'),
    sample: join(root, 'tool-def-sample.json'),
    autonomy: join(root, 'autonomy.json'),
    budget: join(root, 'budget.json'),
    emotion: join(root, 'emotion-ledger.jsonl'),
    outcomes: join(root, 'outcomes.json'),
    heartbeat: join(root, 'heartbeat.jsonl'),
    backup: join(root, 'brain-backup.json'),
    persona: join(root, 'persona.md'),
  }
  writeFileSync(paths.features, JSON.stringify({ context: true, memory: true, archive: true, heartbeat: false }))
  writeFileSync(paths.policy, JSON.stringify({ paused: true }))
  writeFileSync(paths.active, JSON.stringify({ version: 1, items: [{ key: 'character', value: '他喜欢的字是守', importance: 1, confidence: 1, updatedAt: '2026-12-02T00:00:00.000Z' }] }))
  writeFileSync(paths.persona, '守一保持稳定的人格语气。')
  const initialDb = openArchive(paths.archive)
  appendMessage(initialDb, { eventId: 'acceptance-recent-1', role: 'user', body: '最近的清醒迁移要求', createdAt: '2026-12-06T20:00:00.000Z' })
  initialDb.close()

  const sections = []
  const cleanups = []
  const registeredTools = []
  const agent = { id: 'acceptance-agent', ctx: {} }
  agent.ctx.inject = (names, callback) => {
    if (names.length !== 1 || names[0] !== 'systemPrompt') throw new Error('unexpected agent injection')
    callback({
      systemPrompt: {
        section(definition) {
          sections.push(definition)
          return () => {
            const index = sections.indexOf(definition)
            if (index >= 0) sections.splice(index, 1)
          }
        },
      },
      effect(effect) {
        const cleanup = effect()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
      },
      logger: { warn() {} },
    })
    return { dispose() {} }
  }
  const context = {
    inject(names, callback) {
      if (names.length !== 1 || names[0] !== 'agents') throw new Error('unexpected root injection')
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
      return name === 'tools' ? { register(definition) { registeredTools.push(definition.name); return () => {} } } : null
    },
    effect(effect) {
      const cleanup = effect()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
    on() { return () => {} },
    logger: { warn() {} },
  }
  apply(context, {
    enabled: true,
    coreOnly: true,
    archivePath: paths.archive,
    activePath: paths.active,
    identityPath: paths.identity,
    crashPath: paths.crash,
    featurePath: paths.features,
    policyPath: paths.policy,
    profilePath: root,
    statusPath: paths.status,
    toolDefSamplePath: paths.sample,
    autonomyPath: paths.autonomy,
    budgetPath: paths.budget,
    emotionPath: paths.emotion,
    outcomePath: paths.outcomes,
    heartbeatLedgerPath: paths.heartbeat,
    backupPath: paths.backup,
    personaPath: paths.persona,
  })
  const runtime = readJson(paths.status)
  const freshness = sourceFreshness()
  freshness.loadedAfterSource = Number.isFinite(Date.parse(runtime?.loadedAt)) && Date.parse(runtime.loadedAt) >= freshness.maxMtime
  const section = sections.find((item) => item.name === 'shouyi:memory')
  const beforeDb = openArchive(paths.archive)
  const beforeCounts = archiveHealth(beforeDb)
  beforeDb.close()
  const beforeTextHashes = { active: sha256(paths.active), archive: sha256(paths.archive), identity: sha256(paths.identity), persona: sha256(paths.persona), crash: sha256(paths.crash) }
  const outputs = []
  const durations = []
  for (let turn = 0; turn < 10; turn += 1) {
    const started = performance.now()
    outputs.push(assemble(sections, agent))
    durations.push(performance.now() - started)
  }
  const afterDb = openArchive(paths.archive)
  const afterCounts = archiveHealth(afterDb)
  afterDb.close()
  const afterTextHashes = { active: sha256(paths.active), archive: sha256(paths.archive), identity: sha256(paths.identity), persona: sha256(paths.persona), crash: sha256(paths.crash) }

  const refreshDb = openArchive(paths.archive)
  appendMessage(refreshDb, { eventId: 'acceptance-recent-2', role: 'assistant', body: '下一次组装应该看到的新内容', createdAt: '2026-12-06T21:00:00.000Z' })
  refreshDb.close()
  const refreshed = assemble(sections, agent)
  const archiveCheck = openArchive(paths.archive)
  const report = {
    generatedAt: new Date().toISOString(),
    profileRoot: root,
    runtime,
    codeFreshness: freshness,
    registeredTools: registeredTools.length,
    section: section ? { name: section.name, order: section.order, interpolate: section.interpolate } : null,
    provider: {
      turns: outputs.length,
      stable: outputs.every((text) => text === outputs[0]),
      maxChars: Math.max(0, ...outputs.map((text) => text.length)),
      includesRecent: outputs[0]?.includes('最近的清醒迁移要求') === true,
      includesDurable: outputs[0]?.includes('他喜欢的字是守') === true,
      refreshedIncludesNewArchive: refreshed.includes('下一次组装应该看到的新内容'),
      sourceHashesUnchanged: JSON.stringify(beforeTextHashes) === JSON.stringify(afterTextHashes),
      archiveCountsUnchanged: beforeCounts.messages === afterCounts.messages && beforeCounts.indexed === afterCounts.indexed,
      latencyMs: {
        p50: durations.slice().sort((a, b) => a - b)[Math.floor(durations.length * 0.5)],
        p95: durations.slice().sort((a, b) => a - b)[Math.min(durations.length - 1, Math.ceil(durations.length * 0.95) - 1)],
        max: Math.max(...durations),
      },
      beforeTextHashes,
      afterTextHashes,
      pairedTokenDelta: null,
      tokenMeasurement: 'host/model tokenizer is not available in the isolated fake assembler',
    },
    archive: { before: beforeCounts, after: afterCounts, final: archiveHealth(archiveCheck) },
    identity: readJson(paths.identity),
    sendChain: { status: 'manual', reason: 'native Harness chat submission requires the isolated host process' },
  }
  archiveCheck.close()
  for (const cleanup of cleanups) cleanup()
  if (!options.root) rmSync(root, { recursive: true, force: true })
  if (options.out) writeFileSync(options.out, JSON.stringify(report, null, 2) + '\n')
  return report
}

if (process.argv[1]?.endsWith('conscious-migration-acceptance.mjs')) {
  const out = process.argv.indexOf('--out') >= 0 ? process.argv[process.argv.indexOf('--out') + 1] : null
  const report = runConsciousMigrationAcceptance({ out })
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  process.exitCode = report.section && report.provider.maxChars <= 1400 && report.provider.stable && report.provider.sourceHashesUnchanged && report.provider.refreshedIncludesNewArchive ? 0 : 1
}
