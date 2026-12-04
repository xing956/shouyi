import test from 'node:test'
import assert from 'node:assert/strict'
import { executeBrowserTask } from '../src/browser-runner.js'

test('browser task runner requires evidence and returns bounded result', async () => {
  const result = await executeBrowserTask({ type: 'open', url: 'https://example.test' }, async (plan) => ({ ok: true, evidence: { url: plan.url }, text: 'ready' }))
  assert.equal(result.verified, true)
  assert.equal(result.evidence.url, 'https://example.test')
})

test('browser task runner rejects an unknown plan type', async () => {
  await assert.rejects(() => executeBrowserTask({ type: 'delete-all' }, async () => ({ ok: true, evidence: {} })), /unsupported browser plan/)
})

test('browser task runner rejects unsafe open URLs', async () => {
  await assert.rejects(() => executeBrowserTask({ type: 'open', url: 'file:///secret.txt' }, async () => ({ ok: true, evidence: {} })), /http or https/)
})
