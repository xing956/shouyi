import test from 'node:test'
import assert from 'node:assert/strict'
import { createContextAdapter } from '../src/context-adapter.js'

test('context adapter fails closed without a host injection API', () => {
  assert.equal(createContextAdapter({ get: () => null }, () => ({})).available, false)
  let called = 0
  const adapter = createContextAdapter({ get: (name) => name === 'context' ? { registerProvider: () => () => { called++ } } : null }, () => ({}))
  assert.equal(adapter.available, true); adapter.dispose(); assert.equal(called, 1)
})
