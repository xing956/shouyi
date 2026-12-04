import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
const defaults = { paused: false, readOnly: true, allowDesktop: true, allowHighImpact: false, allowLikes: false, allowComments: false, allowMessages: false, allowPublishing: false, updatedAt: null }
const BOOLEAN_KEYS = ['paused', 'readOnly', 'allowDesktop', 'allowHighImpact', 'allowLikes', 'allowComments', 'allowMessages', 'allowPublishing']
function normalize(value) { const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}; const next = { ...defaults, ...source }; for (const key of BOOLEAN_KEYS) next[key] = source[key] === true; if (!Object.hasOwn(source, 'allowDesktop')) next.allowDesktop = defaults.allowDesktop; if (!Object.hasOwn(source, 'readOnly')) next.readOnly = defaults.readOnly; return next }
export function readPolicy(file) { try { return normalize(JSON.parse(readFileSync(file, 'utf8'))) } catch { return { ...defaults } } }
export function writePolicy(file, patch) { const next = { ...readPolicy(file), ...patch, updatedAt: new Date().toISOString() }; mkdirSync(dirname(file), { recursive: true }); const tmp = `${file}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8'); renameSync(tmp, file); return next }
