import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandAction } from '../src/brain/hand-action.js'

test('hand action dispatches one atomic desktop action and records its outcome', async () => {
  const calls = []
  const outcomes = []
  const hand = createHandAction({
    desktopRunner: async (action) => { calls.push(action); return { ok: true, evidence: { state: 'clicked' } } },
    policy: { allowDesktop: true },
    recordOutcome: (entry) => outcomes.push(entry),
  })

  const result = await hand({ kind: 'desktop_click', payload: { ref: 'button-1' } })

  assert.equal(result.ok, true)
  assert.equal(result.kind, 'desktop_click')
  assert.deepEqual(calls, [{ type: 'click', ref: 'button-1' }])
  assert.equal(outcomes.length, 1)
  assert.equal(outcomes[0].outcome, 'success')
})

test('hand action rejects composite or unknown actions before touching a runner', async () => {
  let calls = 0
  const hand = createHandAction({ desktopRunner: async () => { calls += 1; return { ok: true, evidence: {} } }, policy: { allowDesktop: true } })

  await assert.rejects(() => hand({ kind: 'workflow', payload: { steps: [] } }), /unsupported hand action/)
  await assert.rejects(() => hand({ kind: 'desktop_click', payload: { steps: [{ ref: 'a' }] } }), /atomic action payload/)
  assert.equal(calls, 0)
})

test('hand action returns a denied receipt for high-impact message actions', async () => {
  let calls = 0
  const hand = createHandAction({ desktopRunner: async () => { calls += 1; return { ok: true, evidence: {} } }, policy: { allowMessages: false } })

  const result = await hand({ kind: 'desktop_type', payload: { type: 'message', ref: 'composer', text: 'hello' } })

  assert.equal(result.ok, false)
  assert.match(result.error, /denied|permitted|high-impact/i)
  assert.equal(calls, 0)
})

test('hand action returns failure evidence when a runner throws', async () => {
  const outcomes = []
  const hand = createHandAction({
    desktopRunner: async () => { throw new Error('runner offline') },
    policy: { allowDesktop: true },
    recordOutcome: (entry) => outcomes.push(entry),
  })
  const result = await hand({ kind: 'desktop_snapshot', payload: {} })
  assert.equal(result.ok, false)
  assert.match(result.error, /runner offline/)
  assert.equal(outcomes[0].outcome, 'failure')
})
