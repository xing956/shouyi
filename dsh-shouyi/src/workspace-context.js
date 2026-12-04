import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, relative, resolve, extname } from 'node:path'
import { createHash } from 'node:crypto'

const IGNORED = new Set(['.git', '.dsh', '.vexor', 'node_modules', 'dist', 'build', 'coverage', '.cache'])
const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.md', '.yml', '.yaml', '.py', '.java', '.go', '.rs', '.css', '.html', '.txt'])

function safeRoot(root) { const value = resolve(String(root ?? '.')); if (!existsSync(value) || !statSync(value).isDirectory()) throw new Error('workspace root does not exist'); return value }
function filesUnder(root) {
  const out = []
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') && IGNORED.has(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) { if (!IGNORED.has(entry.name)) visit(full); continue }
      if (TEXT_EXTENSIONS.has(extname(entry.name).toLowerCase())) out.push(full)
    }
  }
  visit(root); return out
}
function relativePath(root, file) { return relative(root, file).replaceAll('\\', '/') }
function gitOutput(root, args) { try { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' } }
function gitRecon(root) {
  const isRepo = gitOutput(root, ['rev-parse', '--is-inside-work-tree']) === 'true'
  if (!isRepo) return { isRepo: false, commits: [], contributors: [], recentFiles: [], hotspots: [] }
  const commits = gitOutput(root, ['log', '-n', '20', '--pretty=format:%H%x09%an%x09%ad%x09%s', '--date=short']).split('\n').filter(Boolean).map((line) => { const [hash, author, date, subject] = line.split('\t'); return { hash, author, date, subject } })
  const contributors = gitOutput(root, ['shortlog', '-sne', '-n', '-20']).split('\n').filter(Boolean).map((line) => line.trim())
  const recentFiles = [...new Set(gitOutput(root, ['log', '-n', '20', '--name-only', '--pretty=format:']).split('\n').map((line) => line.trim().replaceAll('\\', '/')).filter(Boolean))].slice(0, 40)
  const counts = new Map()
  for (const file of gitOutput(root, ['log', '-n', '100', '--name-only', '--pretty=format:']).split('\n').map((line) => line.trim()).filter(Boolean)) counts.set(file, (counts.get(file) ?? 0) + 1)
  const hotspots = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20).map(([path, changes]) => ({ path, changes }))
  return { isRepo: true, commits, contributors, recentFiles, hotspots }
}

export function searchWorkspace(input = {}) {
  const root = safeRoot(input.root)
  const query = String(input.query ?? '').trim().toLowerCase()
  const maxResults = Math.max(1, Math.min(50, Number(input.maxResults) || 8))
  const maxPreviewChars = Math.max(40, Math.min(2000, Number(input.maxPreviewChars) || 400))
  const results = []
  for (const file of filesUnder(root)) {
    const rel = relativePath(root, file)
    let body = ''
    try { body = readFileSync(file, 'utf8').slice(0, 131072) } catch { continue }
    const haystack = `${rel}\n${body}`.toLowerCase()
    const score = query ? query.split(/\s+/).filter(Boolean).reduce((n, term) => n + (haystack.includes(term) ? 1 : 0), 0) : 0
    if (query && score === 0) continue
    const firstTerm = query.split(/\s+/).find(Boolean) ?? ''
    const index = firstTerm ? Math.max(0, body.toLowerCase().indexOf(firstTerm)) : 0
    const startLine = body.slice(0, index).split('\n').length
    const preview = body.slice(Math.max(0, index - 80), Math.max(0, index - 80) + maxPreviewChars).replace(/\s+/g, ' ').trim()
    results.push({ path: rel, score, startLine, endLine: startLine + preview.split('\n').length - 1, preview })
  }
  return results.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, maxResults)
}

export function reconWorkspace(input = {}) {
  const root = safeRoot(input.root)
  const cachePath = input.cachePath ? resolve(input.cachePath) : join(root, '.dsh', 'context-recon.json')
  const fileList = filesUnder(root).map((file) => { const stat = statSync(file); return { path: relativePath(root, file), size: stat.size, mtimeMs: stat.mtimeMs } }).sort((a, b) => a.path.localeCompare(b.path))
  const fingerprint = createHash('sha256').update(JSON.stringify(fileList)).digest('hex')
  if (!input.force && existsSync(cachePath)) {
    try { const cached = JSON.parse(readFileSync(cachePath, 'utf8')); if (cached.fingerprint === fingerprint) return { ...cached.result, cacheHit: true, fingerprint } } catch {}
  }
  const entrypoints = fileList.filter((file) => /(^|\/)(index|main|app)\.(js|mjs|ts|py)$/.test(file.path) || file.path === 'package.json').map((file) => file.path)
  const tests = fileList.filter((file) => /(^|\/)(test|tests|__tests__)(\/|$)|\.(test|spec)\./.test(file.path)).map((file) => file.path)
  let dependencies = {}
  const packageFile = join(root, 'package.json')
  if (existsSync(packageFile)) { try { dependencies = JSON.parse(readFileSync(packageFile, 'utf8')).dependencies ?? {} } catch {} }
  const result = { root, fingerprint, files: fileList, entrypoints, tests, dependencies, git: gitRecon(root), cacheHit: false }
  mkdirSync(dirname(cachePath), { recursive: true }); const tmp = `${cachePath}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify({ fingerprint, result }, null, 2) + '\n', 'utf8'); renameSync(tmp, cachePath)
  return result
}
