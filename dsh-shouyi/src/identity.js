import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
export function loadIdentity(file) {
  try {
    const value = JSON.parse(readFileSync(file, "utf8"))
    const normalized = { subjectId: typeof value.subjectId === 'string' && value.subjectId ? value.subjectId : randomUUID(), identityVersion: Number(value.identityVersion) || 1, sessions: Array.isArray(value.sessions) ? value.sessions.filter((x) => typeof x === 'string').slice(-2000) : [], state: value.state && typeof value.state === 'object' && !Array.isArray(value.state) ? value.state : {} }
    if (!value.subjectId || !Array.isArray(value.sessions) || !value.state || !Number(value.identityVersion)) updateIdentity(file, normalized)
    return normalized
  } catch { const identity = { subjectId: randomUUID(), identityVersion: 1, sessions: [], state: {} }; updateIdentity(file, identity); return identity }
}
export function bindSession(identity, sessionId) {
  if (sessionId && !identity.sessions.includes(sessionId)) identity.sessions.push(sessionId)
  if (identity.sessions.length > 2000) identity.sessions = identity.sessions.slice(-2000)
  return identity
}
export function updateIdentity(file, identity) {
  mkdirSync(dirname(file), { recursive: true }); const tmp = `${file}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify(identity, null, 2) + "\n", "utf8"); renameSync(tmp, file); return identity
}
