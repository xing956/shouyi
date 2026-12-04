import test from 'node:test'
import assert from 'node:assert/strict'
import { startConsole } from '../src/console.js'

test('console binds loopback and serves health', async () => {
  const server = await startConsole({ port: 0, health: () => ({ ok: true }) })
  const address = server.address()
  assert.equal(address.address, "127.0.0.1")
  const response = await fetch(`http://127.0.0.1:${address.port}/health`)
  assert.equal((await response.json()).ok, true)
  await new Promise((resolve) => server.close(resolve))
})

test('console accepts local JSON config updates through POST', async () => {
  let received = null
  const server = await startConsole({ port: 0, config: () => ({ vision: true }), updateConfig: async (value) => { received = value; return { ok: true, value } } })
  const address = server.address()
  const response = await fetch(`http://127.0.0.1:${address.port}/config`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ vision: false }) })
  assert.equal((await response.json()).ok, true)
  assert.equal(received.vision, false)
  await new Promise((resolve) => server.close(resolve))
})
