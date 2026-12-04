import test from 'node:test'
import assert from 'node:assert/strict'
import { executeAction } from '../src/computer-executor.js'

test('desktop executor requires permission and returns execution evidence', async () => {
  const denied = await executeAction({ type: 'click' }, { allowDesktop: false }, async () => ({ ok: true }))
  assert.equal(denied.verified, false)
  const allowed = await executeAction({ type: 'click', x: 1, y: 2 }, { allowDesktop: true }, async (action) => ({ ok: true, evidence: { action } }))
  assert.equal(allowed.verified, true)
  assert.equal(allowed.evidence.action.x, 1)
})

test('desktop executor fails closed when the local runner throws', async () => {
  const result = await executeAction({ type: 'click' }, { allowDesktop: true }, async () => { throw new Error('runner unavailable') })
  assert.equal(result.verified, false)
  assert.equal(result.evidence.error, 'runner unavailable')
})
