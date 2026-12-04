export function createContextAdapter(ctx, buildPack) {
  const service = typeof ctx?.get === 'function' ? ctx.get('context') : null
  if (!service) return { available: false, reason: 'DSH context service unavailable' }
  if (typeof service.registerProvider === 'function') {
    const dispose = service.registerProvider(() => buildPack())
    return { available: true, dispose: typeof dispose === 'function' ? dispose : () => {} }
  }
  return { available: false, reason: 'context service has no registerProvider API' }
}
