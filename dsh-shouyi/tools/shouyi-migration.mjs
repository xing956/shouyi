import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { homedir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const DEFAULT_DSH_HOME = join(homedir(), '.dsh')
const PRIMARY_SOURCE_IDS = [
  'active-memory', 'archive.sqlite', 'archive.sqlite-wal', 'archive.sqlite-shm', 'memory-import-report',
  'feiyu-diary.diary', 'feiyu-diary.persona', 'feiyu-diary.relationship', 'feiyu-diary.lexicon',
  'feiyu-diary.loops', 'feiyu-diary.handnote', 'feiyu-diary.manifest', 'soul-md.memory.global',
]
const ARCHAEOLOGY_SOURCE_IDS = [
  'aurabot.diary', 'aurabot.memories', 'heartbeat.seeds', 'heartbeat.ledger', 'heartbeat.notepad',
  'heartbeat.preference', 'heartbeat.profile-rhythm', 'heartbeat.browse', 'heartbeat.interests',
  'heartbeat.weekly', 'heartbeat.logs',
]
const EXCLUDE_RULES = [
  { pattern: 'node_modules', reason: 'plugin dependencies and source code' },
  { pattern: '.venv', reason: 'Python environment' },
  { pattern: 'uv-cache', reason: 'package cache' },
  { pattern: '__pycache__', reason: 'Python cache' },
  { pattern: 'dsh-runtimes', reason: 'runtime files' },
  { pattern: 'tools\\git', reason: 'embedded Git distribution' },
  { pattern: 'chrome-profile', reason: 'browser profile' },
  { pattern: 'EBWebView', reason: 'browser runtime data' },
  { pattern: 'session_projcache', reason: 'rebuildable session projection cache' },
  { pattern: '*.bak*', reason: 'backup file outside the explicit allowlist' },
  { pattern: '*.pyc', reason: 'compiled Python file' },
  { pattern: '*.dll', reason: 'binary dependency' },
  { pattern: '*.h', reason: 'runtime header' },
]

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
function iso(stat) { return stat.mtime.toISOString() }
function safeId(value) { return value.replace(/[^a-zA-Z0-9._-]+/g, '_') }
function parseJson(file) { return JSON.parse(readFileSync(file, 'utf8')) }
function countJsonLines(file) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean)
  let valid = 0
  let invalid = 0
  for (const line of lines) { try { JSON.parse(line); valid += 1 } catch { invalid += 1 } }
  return { recordCount: valid, invalidCount: invalid }
}
function sourceRoot(options = {}) { return options.dshHome ?? DEFAULT_DSH_HOME }
function add(defs, id, root, rel, category, extra = {}) {
  defs.push({ id, path: join(root, rel), relativePath: rel, category, ...extra })
}
function sourceDefinitions(options = {}) {
  const root = sourceRoot(options)
  const defs = []
  add(defs, 'active-memory', root, 'shouyi/active-memory.json', 'primary', { parser: 'active-json' })
  add(defs, 'archive.sqlite', root, 'shouyi/archive.sqlite', 'primary', { parser: 'archive-sqlite' })
  add(defs, 'archive.sqlite-wal', root, 'shouyi/archive.sqlite-wal', 'primary', { parser: 'binary' })
  add(defs, 'archive.sqlite-shm', root, 'shouyi/archive.sqlite-shm', 'primary', { parser: 'binary' })
  add(defs, 'memory-import-report', root, 'shouyi/memory-import-report.json', 'primary', { parser: 'json' })
  const diaryRoot = join(root, 'feiyu-diary')
  for (const [id, rel, parser] of [
    ['feiyu-diary.persona', 'feiyu-diary/persona.md', 'text'],
    ['feiyu-diary.relationship', 'feiyu-diary/relationship.json', 'json'],
    ['feiyu-diary.lexicon', 'feiyu-diary/lexicon.json', 'json'],
    ['feiyu-diary.loops', 'feiyu-diary/loops.json', 'json'],
    ['feiyu-diary.handnote', 'feiyu-diary/手记.md', 'text'],
    ['feiyu-diary.manifest', 'feiyu-diary/manifest.json', 'json'],
    ['feiyu-diary.diary-view', 'feiyu-diary/日记.md', 'text'],
  ]) add(defs, id, root, rel, 'primary', { parser })
  const diaryDir = join(diaryRoot, 'diary')
  if (existsSync(diaryDir)) {
    for (const name of readdirSync(diaryDir).sort()) if (/\.jsonl$/i.test(name)) add(defs, `feiyu-diary.diary.${name}`, root, `feiyu-diary/diary/${name}`, 'primary', { parser: 'jsonl' })
  }
  add(defs, 'soul-md.memory.global', root, 'soul-md/memory/global.md', 'primary', { parser: 'text' })
  add(defs, 'aurabot.diary', root, 'plugins-data/aurabot/diary.json', 'archaeology', { parser: 'json' })
  add(defs, 'aurabot.memories', root, 'plugins-data/aurabot/memories.json', 'archaeology', { parser: 'memory-json' })
  for (const [id, rel, parser] of [
    ['heartbeat.seeds', 'heartbeat-data/seeds.jsonl', 'jsonl'],
    ['heartbeat.ledger', 'heartbeat-data/ledger.md', 'text'],
    ['heartbeat.notepad', 'heartbeat-data/notepad.json', 'json'],
    ['heartbeat.preference', 'heartbeat-data/preference.json', 'json'],
    ['heartbeat.profile-rhythm', 'heartbeat-data/profile_rhythm.json', 'json'],
    ['heartbeat.browse', 'heartbeat-data/browse.json', 'json'],
    ['heartbeat.interests', 'heartbeat-data/settings/interests.json', 'json'],
    ['heartbeat.logs', 'heartbeat-data/logs/heartbeat.jsonl', 'jsonl'],
  ]) add(defs, id, root, rel, 'archaeology', { parser, archiveOnly: id === 'heartbeat.logs' })
  const weekly = join(root, 'heartbeat-data', 'weekly')
  if (existsSync(weekly)) for (const name of readdirSync(weekly).sort()) if (/^report-.*\.json$/i.test(name)) add(defs, `heartbeat.weekly.${name}`, root, `heartbeat-data/weekly/${name}`, 'archaeology', { parser: 'json' })
  return defs
}

function metadata(def) {
  if (!existsSync(def.path)) return { ...def, status: 'missing', size: null, mtime: null, sha256: null, recordCount: null, parseStatus: 'missing' }
  const stat = statSync(def.path)
  const result = { ...def, status: 'ok', size: stat.size, mtime: iso(stat), sha256: sha256(def.path), recordCount: null, parseStatus: 'ok' }
  try {
    if (def.parser === 'active-json') {
      const value = parseJson(def.path)
      result.recordCount = Array.isArray(value.items) ? value.items.length : 0
    } else if (def.parser === 'jsonl') {
      const counted = countJsonLines(def.path)
      result.recordCount = counted.recordCount
      if (counted.invalidCount) { result.invalidCount = counted.invalidCount; result.parseStatus = 'partial' }
    } else if (def.parser === 'archive-sqlite') {
      const db = new DatabaseSync(def.path, { readOnly: true })
      result.recordCount = db.prepare('SELECT count(*) AS n FROM messages').get().n
      result.ftsCount = db.prepare('SELECT count(*) AS n FROM messages_fts').get().n
      result.range = db.prepare('SELECT min(created_at) AS min, max(created_at) AS max FROM messages').get()
      db.close()
    } else if (def.parser === 'json' || def.parser === 'memory-json') {
      const value = parseJson(def.path)
      result.recordCount = Array.isArray(value) ? value.length : (Array.isArray(value.items) ? value.items.length : 1)
    }
  } catch (error) {
    result.parseStatus = 'error'
    result.parseError = String(error.message ?? error)
  }
  return result
}

function sameMetadata(a, b) {
  return a.status === b.status && a.size === b.size && a.mtime === b.mtime && a.sha256 === b.sha256
}
function collect(options = {}) { return sourceDefinitions(options).map(metadata) }

export function inventorySources(options = {}) {
  const first = collect(options)
  if (typeof options.afterFirstSnapshot === 'function') options.afterFirstSnapshot(first)
  const second = options.doubleSnapshot === false ? first : collect(options)
  const volatile = first.filter((source) => source.category === 'primary' || (source.category === 'archaeology' && source.id !== 'heartbeat.logs' && !source.id.startsWith('heartbeat.weekly.')))
  const secondById = new Map(second.map((source) => [source.id, source]))
  const changed = volatile.filter((source) => !sameMetadata(source, secondById.get(source.id) ?? { status: 'missing' })).map((source) => source.id)
  if (changed.length) throw new Error(`feiyu-diary changed between snapshots: ${changed.join(', ')}`)
  return {
    generatedAt: new Date().toISOString(),
    snapshotConsistency: { stable: changed.length === 0, changed },
    sources: second,
    unreadable: second.filter((source) => source.parseStatus === 'error' || source.parseStatus === 'partial'),
    excluded: EXCLUDE_RULES,
    sourceIds: { primary: PRIMARY_SOURCE_IDS, archaeology: ARCHAEOLOGY_SOURCE_IDS },
  }
}

function loadItems(file) {
  if (!file || !existsSync(file)) return []
  const value = parseJson(file)
  return Array.isArray(value) ? value : (Array.isArray(value.items) ? value.items : [])
}
function archiveRows(file) {
  if (!file || !existsSync(file)) return []
  const db = new DatabaseSync(file, { readOnly: true })
  const rows = db.prepare('SELECT event_id AS eventId, body, created_at AS createdAt, source FROM messages ORDER BY id').all()
  db.close()
  return rows
}
function itemKey(item) { return String(item?.key ?? item?.id ?? '').trim() }
function itemValue(item) { return String(item?.value ?? item?.text ?? '').trim() }
function bodyKey(row) { return `${row.body}\u0000${row.createdAt ?? ''}` }

export function dryRunMigration(options = {}) {
  const inventory = inventorySources(options)
  const sourceActive = inventory.sources.find((source) => source.id === 'active-memory')
  const activeItems = sourceActive?.status === 'ok' ? loadItems(sourceActive.path) : []
  const aurabotItems = loadItems(inventory.sources.find((source) => source.id === 'aurabot.memories')?.path)
  const targetItems = loadItems(options.targetActive)
  const targetByKey = new Map(targetItems.map((item) => [itemKey(item), item]))
  const newItems = []
  const duplicates = []
  const conflicts = []
  const skipped = []
  const archaeologyCandidates = []
  const classify = (item, source, importable) => {
    const key = itemKey(item)
    const value = itemValue(item)
    if (!key || !value) {
      const record = { item, source, status: 'skipped', reason: 'missing-key-or-value' }
      if (importable) skipped.push(record)
      else archaeologyCandidates.push(record)
      return
    }
    const existing = targetByKey.get(key)
    if (!existing) {
      const record = { ...item, key, value, source }
      if (importable) newItems.push(record)
      else archaeologyCandidates.push({ ...record, status: 'new' })
      return
    }
    if (itemValue(existing) === value) {
      const record = { key, value, source, status: 'duplicate' }
      if (importable) duplicates.push(record)
      else archaeologyCandidates.push(record)
    } else {
      const record = { key, existing: itemValue(existing), incoming: value, source, status: 'conflict' }
      if (importable) conflicts.push(record)
      else archaeologyCandidates.push(record)
    }
  }
  for (const item of activeItems) classify(item, 'active', true)
  for (const item of aurabotItems) classify(item, 'aurabot', false)
  const sourceArchive = inventory.sources.find((source) => source.id === 'archive.sqlite')
  const targetArchiveRows = archiveRows(options.targetArchive)
  const targetBodies = new Set(targetArchiveRows.map(bodyKey))
  const archiveItems = sourceArchive?.status === 'ok' ? archiveRows(sourceArchive.path) : []
  const archiveNew = archiveItems.filter((row) => !targetBodies.has(bodyKey(row)))
  const archiveDuplicates = archiveItems.filter((row) => targetBodies.has(bodyKey(row)))
  return {
    sources: inventory.sources,
    excluded: inventory.excluded,
    newItems,
    archaeologyCandidates,
    duplicates: [...duplicates, ...archiveDuplicates.map((row) => ({ kind: 'archive', ...row }))],
    conflicts,
    skipped,
    unreadable: inventory.unreadable ?? inventory.sources.filter((source) => source.parseStatus === 'error' || source.parseStatus === 'partial'),
    beforeCounts: {
      active: activeItems.length,
      archive: archiveItems.length,
      archiveFts: sourceArchive?.ftsCount ?? null,
    },
    expectedCounts: {
      active: targetItems.length + newItems.length,
      archive: targetArchiveRows.length + archiveNew.length,
    },
    sourceHashes: Object.fromEntries(inventory.sources.filter((source) => source.sha256).map((source) => [source.id, source.sha256])),
  }
}

function markdownReport(report) {
  const lines = [
    '# Shouyi migration report',
    '',
    `Generated at ${report.generatedAt ?? new Date().toISOString()}`,
    '',
    `- Sources: ${report.sources?.length ?? 0}`,
    `- New items: ${report.newItems?.length ?? 0}`,
    `- Archaeology candidates: ${report.archaeologyCandidates?.length ?? 0}`,
    `- Duplicates: ${report.duplicates?.length ?? 0}`,
    `- Conflicts: ${report.conflicts?.length ?? 0}`,
    `- Unreadable: ${report.unreadable?.length ?? 0}`,
    '',
    '## Sources',
    '',
    '| ID | Status | Size | Records | SHA-256 |',
    '| --- | --- | ---: | ---: | --- |',
  ]
  for (const source of report.sources ?? []) lines.push(`| ${source.id} | ${source.status} | ${source.size ?? ''} | ${source.recordCount ?? ''} | ${source.sha256 ?? ''} |`)
  lines.push('', '## Archaeology candidates', '', '```json', JSON.stringify(report.archaeologyCandidates ?? [], null, 2), '```', '', '## Conflicts', '', '```json', JSON.stringify(report.conflicts ?? [], null, 2), '```', '')
  return lines.join('\n')
}
export function writeReports(report, outputDir, prefix = 'shouyi-migration') {
  mkdirSync(outputDir, { recursive: true })
  const jsonPath = join(outputDir, `${prefix}.json`)
  const markdownPath = join(outputDir, `${prefix}.md`)
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
  writeFileSync(markdownPath, markdownReport(report), 'utf8')
  return { jsonPath, markdownPath }
}

export function createSqliteAnalysisCopy(source, outputDir) {
  mkdirSync(outputDir, { recursive: true })
  const path = join(outputDir, 'archive-analysis.sqlite')
  if (existsSync(path)) rmSync(path, { force: true })
  let db
  try {
    db = new DatabaseSync(source, { readOnly: true })
    const escaped = path.replaceAll("'", "''")
    db.exec(`VACUUM INTO '${escaped}'`)
    db.close()
    return { source, path, strategy: 'vacuum-into' }
  } catch {
    try { db?.close() } catch {}
    copyFileSync(source, path)
    for (const suffix of ['-wal', '-shm']) if (existsSync(source + suffix)) copyFileSync(source + suffix, path + suffix)
    return { source, path, strategy: 'raw-file-set' }
  }
}

export function backupSources(options = {}) {
  const inventory = inventorySources(options)
  const timestamp = options.timestamp ?? new Date().toISOString().replace(/[.:]/g, '-')
  const backupDir = join(options.backupRoot ?? join(sourceRoot(options), 'shouyi', 'migration-backups'), timestamp)
  const filesDir = join(backupDir, 'files')
  mkdirSync(filesDir, { recursive: true })
  const entries = []
  for (const source of inventory.sources) {
    if (source.status !== 'ok') continue
    const beforeCopyHash = sha256(source.path)
    if (beforeCopyHash !== source.sha256) throw new Error(`source changed before backup: ${source.id}`)
    const destination = join(filesDir, source.relativePath)
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(source.path, destination)
    const afterCopyHash = sha256(source.path)
    if (afterCopyHash !== source.sha256) throw new Error(`source changed during backup: ${source.id}`)
    entries.push({ id: source.id, source: source.path, destination, sourceSha256: source.sha256, backupSha256: sha256(destination), size: source.size })
  }
  const manifest = { version: 1, createdAt: inventory.generatedAt, backupDir, snapshotConsistency: inventory.snapshotConsistency, entries }
  const manifestPath = join(backupDir, 'manifest.json')
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  return { ok: entries.every((entry) => entry.sourceSha256 === entry.backupSha256), backupDir, manifestPath, manifest }
}

export function verifyBackup(manifestPath) {
  const manifest = parseJson(manifestPath)
  const entries = manifest.entries ?? []
  const mismatches = []
  for (const entry of entries) {
    const backupHash = existsSync(entry.destination) ? sha256(entry.destination) : null
    const sourceHash = existsSync(entry.source) ? sha256(entry.source) : null
    if (backupHash !== entry.backupSha256) mismatches.push({ id: entry.id, kind: 'backup', expected: entry.backupSha256, actual: backupHash })
    if (sourceHash !== entry.sourceSha256) mismatches.push({ id: entry.id, kind: 'source-changed', expected: entry.sourceSha256, actual: sourceHash })
  }
  return { ok: mismatches.length === 0, mismatches, checked: entries.length }
}

function cliArgs(argv) {
  const result = { command: argv[2] ?? 'inventory' }
  for (let i = 3; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2).replaceAll('-', '_')
    result[key] = argv[i + 1]?.startsWith('--') ? true : argv[++i]
  }
  return result
}
async function main(argv) {
  const args = cliArgs(argv)
  const options = { dshHome: args.dsh_home, backupRoot: args.backup_root, targetActive: args.target_active, targetArchive: args.target_archive }
  if (args.command === 'inventory') return writeReports(inventorySources(options), args.out_dir ?? join(sourceRoot(options), 'shouyi', 'migration-reports'), 'inventory')
  if (args.command === 'dry-run') return writeReports(dryRunMigration(options), args.out_dir ?? join(sourceRoot(options), 'shouyi', 'migration-reports'), 'dry-run')
  if (args.command === 'backup') return backupSources(options)
  if (args.command === 'verify') return verifyBackup(args.manifest)
  throw new Error(`unsupported migration command: ${args.command}`)
}

const invoked = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (invoked) main(process.argv).then((result) => { process.stdout.write(JSON.stringify(result, null, 2) + '\n') }).catch((error) => { console.error(error.message); process.exitCode = 1 })

export { ARCHAEOLOGY_SOURCE_IDS, EXCLUDE_RULES, PRIMARY_SOURCE_IDS, sourceDefinitions }
