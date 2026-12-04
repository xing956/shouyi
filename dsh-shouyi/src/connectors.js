export const CONNECTOR_CONTRACT = Object.freeze({
  requiredCapabilities: ['send', 'health'],
  receiptShape: {
    delivered: 'boolean',
    messageId: 'string|null',
    at: 'ISO8601',
  },
})

export function createConnector({ id, capabilities = [], send = null } = {}) {
  if (!id) throw new Error('connector id is required')
  const declared = [...new Set(capabilities)]
  const contractReady = typeof send === 'function' && CONNECTOR_CONTRACT.requiredCapabilities.every((capability) => declared.includes(capability))
  return {
    id,
    capabilities: declared,
    enabled: false,
    connected: false,
    canSend: contractReady,
    async send(payload) {
      if (!contractReady) throw new Error(`connector ${id}: send capability not implemented (by design)`)
      return send(payload)
    },
    describe() {
      const missing = CONNECTOR_CONTRACT.requiredCapabilities.filter((capability) => !declared.includes(capability))
      return { id, canSend: contractReady, missing, contract: CONNECTOR_CONTRACT }
    },
  }
}

export function createConnectors() {
  return { policy: { allowMessages: false }, connectors: {} }
}

export function registerConnector(state, definition) {
  const connector = createConnector(definition)
  state[connector.id] = connector
  state.connectors[connector.id] = connector
  return connector
}

export function setConnectorEnabled(state, id, enabled) {
  const connector = state[id] ?? state.connectors?.[id]
  if (!connector) throw new Error('unknown connector')
  connector.enabled = Boolean(enabled)
  return connector
}

export function canSend(state, id) {
  const connector = state[id] ?? state.connectors?.[id]
  return Boolean(connector?.canSend && connector.enabled && connector.connected && state.policy.allowMessages)
}
