import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { searchWorkspace, reconWorkspace } from '../src/workspace-context.js'

test('workspace search stays under root and returns bounded previews', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-workspace-'))
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src', 'entry.js'), 'export function entry() { return "night shift" }\n')
  const hits = searchWorkspace({ root, query: 'night shift', maxResults: 2, maxPreviewChars: 40 })
  assert.equal(hits.length, 1)
  assert.equal(hits[0].path, 'src/entry.js')
  assert.ok(hits[0].preview.length <= 40)
  assert.equal(hits[0].path.includes('..'), false)
  rmSync(root, { recursive: true, force: true })
})

test('workspace search tolerates a blank query without indexing undefined', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-workspace-blank-'))
  writeFileSync(join(root, 'entry.js'), 'export const entry = true\n')
  assert.doesNotThrow(() => searchWorkspace({ root, query: '   ' }))
  rmSync(root, { recursive: true, force: true })
})

test('codebase recon caches by file fingerprint', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-recon-'))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { x: '1' }}))
  writeFileSync(join(root, 'index.js'), 'console.log(1)')
  const cache = join(root, '.cache', 'recon.json')
  const first = reconWorkspace({ root, cachePath: cache })
  const second = reconWorkspace({ root, cachePath: cache })
  assert.equal(first.cacheHit, false)
  assert.equal(second.cacheHit, true)
  assert.ok(second.entrypoints.includes('index.js'))
  rmSync(root, { recursive: true, force: true })
})

test('codebase recon includes git activity when history is available', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-git-recon-'))
  execFileSync('git', ['init', root], { stdio: 'ignore' })
  execFileSync('git', ['-C', root, 'config', 'user.name', 'Recon Test'], { stdio: 'ignore' })
  execFileSync('git', ['-C', root, 'config', 'user.email', 'recon@test'], { stdio: 'ignore' })
  writeFileSync(join(root, 'hot.js'), 'export const hot = true')
  execFileSync('git', ['-C', root, 'add', 'hot.js'], { stdio: 'ignore' })
  execFileSync('git', ['-C', root, 'commit', '-m', 'add hot file'], { stdio: 'ignore' })
  const result = reconWorkspace({ root, cachePath: join(root, 'recon.json') })
  assert.equal(result.git.isRepo, true)
  assert.equal(result.git.commits.length, 1)
  assert.ok(result.git.recentFiles.includes('hot.js'))
  rmSync(root, { recursive: true, force: true })
})
