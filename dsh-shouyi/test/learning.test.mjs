import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadLife, saveLife, recordLearning } from '../src/learning.js'

test('persists life state and learning records across reload', () => {
  const dir = mkdtempSync(join(tmpdir(), "shouyi-learn-"))
  const file = join(dir, "life.json")
  const state = loadLife(file)
  state.interests = ["music"]
  recordLearning(state, { lesson: "tempo", source: "activity-1" })
  saveLife(file, state)
  const reloaded = loadLife(file)
  assert.deepEqual(reloaded.interests, ["music"])
  assert.equal(reloaded.learning[0].lesson, "tempo")
  rmSync(dir, { recursive: true, force: true })
})
