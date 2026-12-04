import { chooseActivity } from './life.js'

export function autonomyTick(state, now = Date.now(), options = {}) {
  state.autonomy ??= { status: 'idle', lastTickAt: 0 }
  if (state.paused) { state.autonomy.status = 'paused'; return { status: 'paused', reason: 'global pause' } }
  const intervalMs = Math.max(1000, Number(options.intervalMs) || 300000)
  if (state.autonomy.status !== 'idle') return { status: 'waiting', reason: 'activity already active' }
  if (now - Number(state.autonomy.lastTickAt || 0) < intervalMs) return { status: 'waiting', reason: 'interval not reached' }
  const day = new Date(now).toISOString().slice(0, 10)
  const calls = state.autonomy.modelCalls?.day === day ? state.autonomy.modelCalls.count : 0
  const maxModelCalls = Math.max(0, Number(options.maxModelCallsPerDay) || 10)
  const activity = chooseActivity(state)
  const meaningful = activity.type !== 'rest' && activity.topic !== 'reflection'
  state.autonomy = { status: activity.status === 'planned' ? 'planned' : activity.status, lastTickAt: now, activity }
  state.autonomy.modelCalls = { day, count: calls }
  if (!meaningful) return { status: 'silent', reason: 'no meaningful local trigger', local: true, modelCall: false, activity }
  if (calls >= maxModelCalls) return { status: 'waiting', reason: 'daily model-call limit reached', local: true, modelCall: false, activity }
  return { ...activity, local: true, modelCall: true, modelReason: `meaningful activity: ${activity.topic}`, modelCallsRemaining: maxModelCalls - calls }
}

export function recordModelCall(state, now = Date.now(), maxModelCallsPerDay = 10) {
  state.autonomy ??= { status: 'idle', lastTickAt: 0 }
  const day = new Date(now).toISOString().slice(0, 10)
  const count = state.autonomy.modelCalls?.day === day ? state.autonomy.modelCalls.count : 0
  if (count >= maxModelCallsPerDay) return { allowed: false, reason: 'daily model-call limit reached', day, count }
  state.autonomy.modelCalls = { day, count: count + 1 }
  return { allowed: true, day, count: count + 1 }
}

export function executePlannedActivity(state, activity, readLocal = () => ({ kind: 'local', value: null })) {
  if (!activity || activity.status !== 'planned') return { status: 'rejected', reason: 'activity is not planned' }
  const started = { ...activity, status: 'executing', startedAt: new Date().toISOString() }; state.autonomy = { ...(state.autonomy ?? {}), status: 'executing', activity: started }
  try { const evidence = readLocal(activity); const finished = { ...started, status: 'completed', evidence, finishedAt: new Date().toISOString() }; state.recent = [finished, ...(state.recent ?? [])].slice(0, 20); state.autonomy = { ...state.autonomy, status: 'idle', activity: finished }; return finished } catch (error) { const failed = { ...started, status: 'failed', error: error.message, finishedAt: new Date().toISOString() }; state.autonomy = { ...state.autonomy, status: 'idle', activity: failed }; return failed }
}
