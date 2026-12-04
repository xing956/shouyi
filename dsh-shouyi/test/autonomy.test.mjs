import test from 'node:test'
import assert from 'node:assert/strict'
import { autonomyTick } from '../src/autonomy.js'
import { finishActivity, startActivity } from '../src/life.js'

test('autonomy tick chooses bounded work only when idle and due', () => {
  const state = { paused: false, energy: 'low', interests: ['字'], recent: [], autonomy: { status: 'idle', lastTickAt: 0 } }
  const first = autonomyTick(state, 60_000, { intervalMs: 10_000 })
  assert.equal(first.status, 'planned')
  assert.equal(state.autonomy.status, 'planned')
  const second = autonomyTick(state, 61_000, { intervalMs: 10_000 })
  assert.equal(second.status, 'waiting')
  state.autonomy.status = 'idle'
  const paused = autonomyTick({ ...state, paused: true }, 80_000, { intervalMs: 10_000 })
  assert.equal(paused.status, 'paused')
})

test('finishing an activity returns autonomy to idle', () => {
  const state = { paused: false, energy: 'low', interests: ['字'], recent: [], autonomy: { status: 'planned' } }
  const activity = startActivity(state, { id: 'a', status: 'planned' })
  assert.equal(state.autonomy.status, 'executing')
  finishActivity(state, activity, { ok: true })
  assert.equal(state.autonomy.status, 'idle')
})
