import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { recordOutcome, deriveStates, expression } from '../src/outcomes.js'

test('outcome-derived expression becomes plain when ledger is empty', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-outcomes-')); const file = join(dir, 'outcomes.json')
  assert.equal(expression(file).tone, 'plain')
  recordOutcome(file, { outcome: 'success', gap: 0.1, wantAgain: true, evidence: 'done' })
  recordOutcome(file, { outcome: 'success', gap: 0.1, wantAgain: true, evidence: 'done' })
  assert.equal(expression(file).tone, 'open')
  const state = deriveStates(file); assert.equal(state.sampleSize, 2); assert.equal(state.streak, 2)
  rmSync(dir, { recursive: true, force: true })
})
