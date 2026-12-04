import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectSkills, optimizeContext, discoverSkills } from '../src/skill-router.js'

test('skill router selects descriptions progressively and keeps stable order', () => {
  const result = selectSkills({ query: 'search the codebase and inspect files', maxSkills: 2, skills: [
    { name: 'filesystem-context', description: 'discover files and keep context in the filesystem', tags: ['files'] },
    { name: 'painting', description: 'create images', tags: ['art'] },
    { name: 'codebase-recon', description: 'map codebase entrypoints and tests', tags: ['code'] }
  ] })
  assert.deepEqual(result.map((x) => x.name), ['codebase-recon', 'filesystem-context'])
  assert.equal(Object.hasOwn(result[0], 'body'), false)
})

test('context optimizer removes duplicate text and enforces budget', () => {
  const result = optimizeContext({ tokenBudget: 8, items: [{ text: 'same', score: 2 }, { text: 'same', score: 1 }, { text: 'other context', score: 1 }] })
  assert.equal(new Set(result.items.map((x) => x.text)).size, result.items.length)
  assert.ok(result.estimatedTokens <= 8)
})

test('skill discovery reads frontmatter only', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-skills-'))
  mkdirSync(join(root, 'demo'))
  writeFileSync(join(root, 'demo', 'SKILL.md'), '---\nname: demo-skill\ndescription: inspect a project\n---\n' + 'x'.repeat(10000))
  const found = discoverSkills([root])
  assert.deepEqual(found.map((x) => x.name), ['demo-skill'])
  rmSync(root, { recursive: true, force: true })
})
