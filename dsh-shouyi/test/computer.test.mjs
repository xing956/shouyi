import test from 'node:test'
import assert from 'node:assert/strict'
import { checkAction, verifyAction } from '../src/computer.js'

test('denies high-impact computer action without policy permission', () => {
  assert.equal(checkAction({ type: "publish", target: "douyin" }, { allowPublishing: false }).allowed, false)
  assert.equal(checkAction({ type: "click", target: "calculator" }, { allowDesktop: true }).allowed, true)
  assert.equal(verifyAction({ ok: true, evidence: "window title" }).verified, true)
  assert.equal(verifyAction({ ok: true }).verified, false)
  assert.equal(checkAction({ type: 'click' }, { allowDesktop: true, paused: true }).allowed, false)
  assert.equal(checkAction({ type: 'PUBLISH' }, { allowPublishing: false }).allowed, false)
})
