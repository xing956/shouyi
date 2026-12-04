const HIGH = new Set(["publish", "message", "delete", "payment", "account-settings"])
export function checkAction(action, policy = {}) {
  const type = String(action?.type ?? "").toLowerCase()
  if (policy.paused === true) return { allowed: false, reason: "autonomous actions paused" }
  if (HIGH.has(type)) {
    const key = type === "publish" ? "allowPublishing" : type === "message" ? "allowMessages" : "allowHighImpact"
    return { allowed: policy[key] === true, reason: policy[key] === true ? "permitted" : "high-impact action denied" }
  }
  return { allowed: policy.allowDesktop !== false, reason: policy.allowDesktop === false ? "desktop actions disabled" : "permitted" }
}
export function verifyAction(result) {
  return { verified: Boolean(result?.ok && result?.evidence), evidence: result?.evidence ?? null }
}
