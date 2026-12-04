import { readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'

export const FEATURE_DEFAULTS = Object.freeze({ memory: true, archive: true, life: false, learning: false, computer: false, browser: false, vision: false, connectors: false, console: false, budget: false, context: false })   // 2026-12-05: 默认关掉 systemPrompt 注入，先排除它是不是导致发不出消息的原因
export function readFeatures(file) { try { return { ...FEATURE_DEFAULTS, ...JSON.parse(readFileSync(file, 'utf8')) } } catch { return { ...FEATURE_DEFAULTS } } }
export function setFeature(file, name, enabled) {
  if (!Object.prototype.hasOwnProperty.call(FEATURE_DEFAULTS, name)) throw new Error(`unknown feature: ${name}`)
  const next = { ...readFeatures(file), [name]: Boolean(enabled) }
  mkdirSync(dirname(file), { recursive: true }); const tmp = `${file}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8'); renameSync(tmp, file); return next
}
