import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseActivity, startActivity, finishActivity, setEnergyLevel } from '../src/life.js'

test('chooses bounded activity and pauses safely', () => {
  const state = { paused: false, energy: "low", interests: ["music"], recent: [] }
  const activity = chooseActivity(state)
  assert.equal(activity.status, "planned")
  assert.equal(activity.energy, "low")
  const running = startActivity(state, activity)
  assert.equal(running.status, "executing")
  state.paused = true
  assert.equal(startActivity(state, activity).status, "paused")
  assert.equal(finishActivity(state, activity, { ok: true }).status, "completed")
  assert.equal(setEnergyLevel(state, "high").energy, "high")
})


test('rests instead of repeating the same topic too often', () => {
  const state = { paused: false, energy: 'medium', interests: ['music'], recent: [{ topic: 'music', status: 'completed' }, { topic: 'music', status: 'completed' }] }
  assert.equal(chooseActivity(state).type, 'rest')
})
