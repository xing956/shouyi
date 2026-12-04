export async function executeBrowserTask(plan, runner) {
  if (!plan || typeof plan !== 'object' || !plan.type) throw new Error('browser plan is required')
  if (!['snapshot', 'open', 'reload'].includes(plan.type)) throw new Error(`unsupported browser plan: ${plan.type}`)
  if (plan.type === 'open') { try { const url = new URL(String(plan.url)); if (!['http:', 'https:'].includes(url.protocol)) throw new Error('browser open URL must use http or https') } catch (error) { throw new Error(error.message.includes('http or https') ? error.message : 'browser open URL must use http or https') } }
  if (typeof runner !== 'function') throw new Error('browser runner is required')
  const result = await runner(plan)
  const evidence = result?.evidence && typeof result.evidence === 'object' ? result.evidence : null
  return { ok: result?.ok === true, verified: result?.ok === true && evidence !== null, evidence, text: String(result?.text ?? '').slice(0, 4000) }
}

export function createCdpBrowserRunner(options = {}) {
  const endpoint = options.endpoint ?? 'http://127.0.0.1:9334'
  const playwright = options.playwright
  return async (plan) => {
    if (!playwright?.chromium) throw new Error('playwright-core is required for CDP browser runner')
    const browser = await playwright.chromium.connectOverCDP(endpoint)
    try {
      const context = browser.contexts()[0]
      if (!context) throw new Error('CDP browser has no context')
      const page = context.pages()[0] ?? await context.newPage()
      if (plan.type === 'open') await page.goto(String(plan.url), { waitUntil: 'domcontentloaded', timeout: Number(plan.timeoutMs) || 30000 })
      if (plan.type === 'reload') await page.reload({ waitUntil: 'domcontentloaded', timeout: Number(plan.timeoutMs) || 30000 })
      if (!['snapshot', 'open', 'reload'].includes(plan.type)) throw new Error(`unsupported browser plan: ${plan.type}`)
      const text = await page.locator('body').evaluate((element) => String(element.innerText ?? '').slice(0, 4000)).catch(() => '')
      return { ok: true, evidence: { url: page.url(), title: await page.title(), cdp: endpoint }, text }
    } finally { if (typeof browser.disconnect === 'function') browser.disconnect() }
  }
}
