import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
const empty = () => ({ interests: [], goals: [], recent: [], learning: [], schedule: {} })
function normalizeLife(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return { interests: Array.isArray(source.interests) ? source.interests.filter((x) => typeof x === 'string').slice(0, 200) : [], goals: Array.isArray(source.goals) ? source.goals.filter((x) => typeof x === 'string').slice(0, 200) : [], recent: Array.isArray(source.recent) ? source.recent.slice(-200) : [], learning: Array.isArray(source.learning) ? source.learning.slice(0, 1000) : [], schedule: source.schedule && typeof source.schedule === 'object' && !Array.isArray(source.schedule) ? source.schedule : {} }
}
export function loadLife(file) { try { return normalizeLife(JSON.parse(readFileSync(file, 'utf8'))) } catch { return empty() } }
export function saveLife(file, state) { mkdirSync(dirname(file), { recursive: true }); const tmp = file + '.tmp-' + process.pid; writeFileSync(tmp, JSON.stringify(state, null, 2) + String.fromCharCode(10), 'utf8'); renameSync(tmp, file); return state }
export function recordLearning(state, lesson) { state.learning = [{ ...lesson, learnedAt: new Date().toISOString() }, ...(Array.isArray(state.learning) ? state.learning : [])].slice(0, 1000); return state.learning[0] }
