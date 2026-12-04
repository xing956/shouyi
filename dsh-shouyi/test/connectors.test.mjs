import test from 'node:test'
import assert from 'node:assert/strict'
import { CONNECTOR_CONTRACT, createConnector, createConnectors, registerConnector, setConnectorEnabled, canSend } from '../src/connectors.js'

test('connectors stay disabled and permission-gated by default', () => {
  const c = createConnectors()
  registerConnector(c, { id: "qq", capabilities: ["receive", "send"] })
  assert.equal(c.qq.enabled, false)
  assert.equal(canSend(c, "qq"), false)
  setConnectorEnabled(c, "qq", true)
  assert.equal(canSend(c, "qq"), false)
  c.policy.allowMessages = true
  c.qq.connected = true
  assert.equal(canSend(c, "qq"), false)
})

test('connector enable state is independently controllable', () => {
  const c = createConnectors()
  registerConnector(c, { id: 'wechat' })
  assert.equal(setConnectorEnabled(c, 'wechat', true).enabled, true)
})

test('connector contract reports missing capabilities and rejects unimplemented send', async () => {
  const connector = createConnector({ id: 'qq' })
  assert.deepEqual(connector.describe().missing, ['send', 'health'])
  assert.equal(connector.canSend, false)
  await assert.rejects(() => connector.send({ text: 'blocked' }), /send capability not implemented/)
  assert.deepEqual(connector.describe().contract, CONNECTOR_CONTRACT)
})

test('connector with injected send and health returns a delivery receipt', async () => {
  const connector = createConnector({
    id: 'douyin',
    capabilities: ['send', 'health'],
    send: async () => ({ delivered: true, messageId: 'm-1', at: new Date().toISOString() }),
  })
  assert.equal(connector.canSend, true)
  assert.deepEqual(connector.describe().missing, [])
  const receipt = await connector.send({ text: 'ok' })
  assert.equal(receipt.delivered, true)
  assert.equal(receipt.messageId, 'm-1')
  assert.match(receipt.at, /^\d{4}-\d{2}-\d{2}T/)
})
