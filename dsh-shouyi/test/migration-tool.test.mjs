import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openArchive, appendMessage } from '../src/archive.js'
import {
  PRIMARY_SOURCE_IDS,
  inventorySources,
  dryRunMigration,
  backupSources,
  verifyBackup,
  writeReports,
  createSqliteAnalysisCopy,
} from '../tools/shouyi-migration.mjs'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-migration-'))
  const dshHome = join(root, '.dsh')
  mkdirSync(join(dshHome, 'shouyi'), { recursive: true })
  mkdirSync(join(dshHome, 'feiyu-diary', 'diary'), { recursive: true })
  mkdirSync(join(dshHome, 'soul-md', 'memory'), { recursive: true })
  mkdirSync(join(dshHome, 'plugins-data', 'aurabot'), { recursive: true })
  mkdirSync(join(dshHome, 'heartbeat-data', 'weekly'), { recursive: true })
  const active = join(dshHome, 'shouyi', 'active-memory.json')
  writeFileSync(active, JSON.stringify({ version: 1, items: [{ key: 'same', value: 'same' }, { key: 'conflict', value: 'source' }], history: [] }))
  const archive = join(dshHome, 'shouyi', 'archive.sqlite')
  const db = openArchive(archive)
  appendMessage(db, { eventId: 'a1', role: 'user', body: '原始内容' })
  db.close()
  writeFileSync(join(dshHome, 'feiyu-diary', '日记.md'), '# 日记')
  writeFileSync(join(dshHome, 'feiyu-diary', 'diary', '2026-12.jsonl'), '{"text":"一条"}\n')
  writeFileSync(join(dshHome, 'feiyu-diary', 'persona.md'), '# persona')
  writeFileSync(join(dshHome, 'feiyu-diary', 'relationship.json'), '{}')
  writeFileSync(join(dshHome, 'feiyu-diary', 'lexicon.json'), '{}')
  writeFileSync(join(dshHome, 'feiyu-diary', 'loops.json'), '[]')
  writeFileSync(join(dshHome, 'feiyu-diary', '手记.md'), '# note')
  writeFileSync(join(dshHome, 'feiyu-diary', 'manifest.json'), '{}')
  writeFileSync(join(dshHome, 'plugins-data', 'aurabot', 'memories.json'), JSON.stringify([{ key: 'same', value: 'same' }, { key: 'new', value: 'from aurabot' }]))
  writeFileSync(join(dshHome, 'plugins-data', 'aurabot', 'diary.json'), JSON.stringify([{ text: '历史' }]))
  writeFileSync(join(dshHome, 'heartbeat-data', 'seeds.jsonl'), '{"seed":"x"}\n')
  writeFileSync(join(dshHome, 'heartbeat-data', 'ledger.md'), '# ledger')
  return { root, dshHome, active, archive }
}

test('inventory uses exact sources and reports metadata without recursive venv scanning', () => {
  const f = fixture()
  const report = inventorySources({ dshHome: f.dshHome, doubleSnapshot: false })
  assert.equal(report.sources.some((source) => source.id === 'active-memory'), true)
  assert.equal(report.sources.some((source) => source.id === 'feiyu-diary.diary.2026-12.jsonl'), true)
  assert.equal(report.sources.some((source) => source.id === 'aurabot.memories'), true)
  assert.equal(report.sources.some((source) => source.path.includes('node_modules')), false)
  assert.ok(report.excluded.some((entry) => entry.pattern === 'node_modules'))
  assert.equal(report.sources.find((source) => source.id === 'active-memory').recordCount, 2)
  rmSync(f.root, { recursive: true, force: true })
})

test('inventory stops when feiyu-diary changes between snapshots', () => {
  const f = fixture()
  assert.throws(() => inventorySources({
    dshHome: f.dshHome,
    afterFirstSnapshot: () => writeFileSync(join(f.dshHome, 'feiyu-diary', '日记.md'), '# changed'),
  }), /changed|consistent/i)
  rmSync(f.root, { recursive: true, force: true })
})

test('inventory stops when active memory changes between snapshots', () => {
  const f = fixture()
  assert.throws(() => inventorySources({
    dshHome: f.dshHome,
    afterFirstSnapshot: () => writeFileSync(f.active, JSON.stringify({ version: 1, items: [{ key: 'changed', value: 'changed' }], history: [] })),
  }), /changed|consistent/i)
  rmSync(f.root, { recursive: true, force: true })
})

test('inventory exposes unreadable sources for the report', () => {
  const f = fixture()
  writeFileSync(join(f.dshHome, 'heartbeat-data', 'notepad.json'), 'KHBV2\u0001bad')
  const report = inventorySources({ dshHome: f.dshHome, doubleSnapshot: false })
  assert.ok(report.unreadable.some((source) => source.id === 'heartbeat.notepad'))
  rmSync(f.root, { recursive: true, force: true })
})

test('dry-run reports same values as duplicates and different values as conflicts', () => {
  const f = fixture()
  const target = join(f.root, 'target-active.json')
  writeFileSync(target, JSON.stringify({ version: 1, items: [{ key: 'same', value: 'same' }, { key: 'conflict', value: 'target' }], history: [] }))
  const report = dryRunMigration({ dshHome: f.dshHome, targetActive: target, doubleSnapshot: false })
  assert.ok(report.duplicates.some((item) => item.key === 'same'))
  assert.ok(report.conflicts.some((item) => item.key === 'conflict'))
  assert.equal(report.newItems.some((item) => item.key === 'new'), false)
  assert.ok(report.archaeologyCandidates.some((item) => item.key === 'new' && item.status === 'new'))
  assert.deepEqual(Object.keys(report).sort(), ['archaeologyCandidates', 'beforeCounts', 'conflicts', 'duplicates', 'excluded', 'expectedCounts', 'newItems', 'skipped', 'sourceHashes', 'sources', 'unreadable'])
  rmSync(f.root, { recursive: true, force: true })
})

test('backup and verify preserve source hashes without changing source files', () => {
  const f = fixture()
  const before = readFileSync(f.active, 'utf8')
  const backup = backupSources({ dshHome: f.dshHome, backupRoot: join(f.root, 'backups'), doubleSnapshot: false })
  assert.equal(backup.ok, true)
  assert.equal(existsSync(backup.manifestPath), true)
  assert.equal(verifyBackup(backup.manifestPath).ok, true)
  assert.equal(readFileSync(f.active, 'utf8'), before)
  rmSync(f.root, { recursive: true, force: true })
})

test('reports can be written as JSON and Markdown', () => {
  const f = fixture()
  const report = dryRunMigration({ dshHome: f.dshHome, doubleSnapshot: false })
  const files = writeReports(report, join(f.root, 'reports'), 'dry-run')
  assert.equal(existsSync(files.jsonPath), true)
  assert.equal(existsSync(files.markdownPath), true)
  assert.match(readFileSync(files.markdownPath, 'utf8'), /sources|来源/i)
  rmSync(f.root, { recursive: true, force: true })
})

test('creates a separate SQLite analysis copy', () => {
  const f = fixture()
  const copy = createSqliteAnalysisCopy(f.archive, join(f.root, 'analysis'))
  assert.equal(existsSync(copy.path), true)
  assert.equal(copy.source, f.archive)
  assert.equal(copy.ok, true)
  assert.equal(copy.strategy, 'vacuum-into')
  rmSync(f.root, { recursive: true, force: true })
})

test('reports an unavailable SQLite analysis copy instead of an unsafe raw fallback', () => {
  const f = fixture()
  const missing = join(f.root, 'missing.sqlite')
  const copy = createSqliteAnalysisCopy(missing, join(f.root, 'analysis-missing'))
  assert.equal(copy.ok, false)
  assert.equal(copy.strategy, 'unavailable')
  assert.equal(copy.path, null)
  rmSync(f.root, { recursive: true, force: true })
})

assert.ok(PRIMARY_SOURCE_IDS.includes('active-memory'))
