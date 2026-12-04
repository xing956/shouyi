const LEVELS = new Set(["low", "medium", "high", "extreme"])
export function setEnergyLevel(state, level) { state.energy = LEVELS.has(level) ? level : "medium"; return state }
export function chooseActivity(state) {
  if (state.paused) return { status: "paused", reason: "global pause" }
  const topic = state.interests?.[0] ?? "reflection"
  const repeats = (state.recent ?? []).filter((item) => item.topic === topic && item.status === "completed").length
  if (repeats >= 2) return { id: `rest-${Date.now()}`, type: "rest", topic, energy: state.energy, status: "planned", stopCondition: "rest interval elapsed" }
  return { id: `activity-${Date.now()}`, type: topic === "reflection" ? "reflect" : "explore", topic, energy: LEVELS.has(state.energy) ? state.energy : "medium", status: "planned", stopCondition: "one meaningful result" }
}
export function startActivity(state, activity) {
  if (state.paused) return { ...activity, status: "paused", reason: "global pause" }
  const started = { ...activity, status: "executing", startedAt: new Date().toISOString() }
  state.autonomy = { ...(state.autonomy ?? {}), status: 'executing', activity: started }
  return started
}
export function finishActivity(state, activity, result) {
  const done = { ...activity, status: result?.ok ? "completed" : "failed", result, finishedAt: new Date().toISOString() }
  state.recent = [done, ...(state.recent ?? [])].slice(0, 20)
  state.autonomy = { ...(state.autonomy ?? {}), status: 'idle', activity: done }
  return done
}


