import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

function historyDir(file, options = {}) { return options.historyDir ?? `${file}.history` }
function stamp(value) {
  const date = value instanceof Date ? value : new Date(value ?? Date.now())
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}
function historyName(at) { return stamp(at).replace(/[:.]/g, '-') + '.md' }
function lines(value) { return String(value ?? '').split(/\r?\n/) }

export function readPersona(file) {
  try { return readFileSync(file, 'utf8') } catch { return '' }
}

export function savePersona(file, content, options = {}) {
  const text = String(content ?? '')
  const current = readPersona(file)
  const dir = historyDir(file, options)
  let previous = null
  if (existsSync(file) && current !== text) {
    mkdirSync(dir, { recursive: true })
    previous = join(dir, historyName(options.at))
    let suffix = 1
    while (existsSync(previous)) previous = join(dir, `${historyName(options.at).replace(/\.md$/, '')}-${suffix++}.md`)
    writeFileSync(previous, current, 'utf8')
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text, 'utf8')
  return { file, written: true, history: previous }
}

export function listPersonaHistory(file, options = {}) {
  const dir = historyDir(file, options)
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((name) => name.endsWith('.md')).sort().reverse().map((name) => ({ path: join(dir, name), name, content: readFileSync(join(dir, name), 'utf8') }))
}

export function diffPersona(file, historical) {
  const current = readPersona(file)
  const other = existsSync(String(historical)) ? readFileSync(String(historical), 'utf8') : String(historical ?? '')
  const before = lines(other)
  const after = lines(current)
  const added = after.filter((line) => !before.includes(line))
  const removed = before.filter((line) => !after.includes(line))
  return { changed: current !== other, added, removed, before, after, text: [...removed.map((line) => `- ${line}`), ...added.map((line) => `+ ${line}`)].join('\n') }
}

export function restorePersona(file, historical, options = {}) {
  const source = existsSync(String(historical)) ? readFileSync(String(historical), 'utf8') : String(historical ?? '')
  if (options.dryRun) return { dryRun: true, restored: false, writes: [file], content: source }
  const current = readPersona(file)
  let snapshot = null
  if (existsSync(file)) {
    snapshot = `${file}.snapshot-${Date.now()}`
    writeFileSync(snapshot, current, 'utf8')
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, source, 'utf8')
  return { dryRun: false, restored: true, file, snapshot }
}

export const writePersona = savePersona
export const personaHistory = listPersonaHistory
export const personaDiff = diffPersona
export const restorePersonaVersion = restorePersona
