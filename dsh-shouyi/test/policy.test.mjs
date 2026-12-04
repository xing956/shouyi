import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readPolicy } from '../src/policy.js'

test('policy reader normalizes malformed boolean values', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-policy-'))
  const file = join(root, 'policy.json')
  writeFileSync(file, JSON.stringify({ paused: 'false', allowDesktop: 0, allowPublishing: 'yes' }))
  const policy = readPolicy(file)
  assert.equal(policy.paused, false)
  assert.equal(policy.allowDesktop, false)
  assert.equal(policy.allowPublishing, false)
  rmSync(root, { recursive: true, force: true })
})
