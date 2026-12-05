import { randomUUID } from 'node:crypto'
import { checkAction } from '../computer.js'

const DESKTOP_KINDS = new Map([
  ['desktop_snapshot', 'snapshot'],
  ['desktop_click', 'click'],
  ['desktop_type', 'type'],
  ['desktop_press', 'press'],
  ['clipboard_set', 'clipboard-set'],
])
const BROWSER_KINDS = new Set(['browser_snapshot', 'browser_open', 'browser_reload'])
const VIDEO_KINDS = new Set(['video_frame', 'video_audio'])

function assertAtomicPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Array.isArray(payload.steps)) {
    throw new Error('atomic action payload is required')
  }
}

function desktopAction(kind, payload) {
  return { type: DESKTOP_KINDS.get(kind), ...payload }
}

function policyAction(action, payload) {
  if (typeof payload.type === 'string' && payload.type === 'message') return { type: 'message' }
  return action
}

function recordOutcomeSafely(recordOutcome, entry) {
  if (typeof recordOutcome !== 'function') return
  try { recordOutcome(entry) } catch {}
}

export function createHandAction(options = {}) {
  const policy = options.policy ?? {}
  return async function handAction(input = {}) {
    const kind = String(input.kind ?? '')
    if (!DESKTOP_KINDS.has(kind) && !BROWSER_KINDS.has(kind) && !VIDEO_KINDS.has(kind)) {
      throw new Error(`unsupported hand action: ${kind}`)
    }
    const payload = input.payload ?? {}
    assertAtomicPayload(payload)
    const actionId = randomUUID()
    let result

    try {
      if (DESKTOP_KINDS.has(kind)) {
        const action = desktopAction(kind, payload)
        const currentPolicy = typeof options.getPolicy === 'function' ? options.getPolicy() : policy
        const permission = checkAction(policyAction(action, payload), currentPolicy)
        if (!permission.allowed) {
          const receipt = { ok: false, actionId, kind, evidence: null, error: permission.reason }
          recordOutcomeSafely(options.recordOutcome, { actionId, outcome: 'aborted', gap: 1, wantAgain: false, evidence: permission.reason })
          return receipt
        }
        if (typeof options.desktopRunner !== 'function') throw new Error('desktop runner is required')
        result = await options.desktopRunner(action)
      } else if (BROWSER_KINDS.has(kind)) {
        if (typeof options.browserRunner !== 'function') throw new Error('browser runner is required')
        result = await options.browserRunner({ type: kind.replace('browser_', ''), ...payload })
      } else if (VIDEO_KINDS.has(kind)) {
        if (typeof options.videoRunner !== 'function') throw new Error('video runner is required')
        result = await options.videoRunner(payload)
      }
    } catch (error) {
      result = { ok: false, error: String(error?.message ?? error) }
    }

    const ok = result?.ok !== false && (result?.verified ?? true)
    const receipt = { ok, actionId, kind, evidence: result?.evidence ?? result ?? null, state: result?.state ?? null, error: ok ? null : String(result?.error ?? 'hand action failed') }
    recordOutcomeSafely(options.recordOutcome, { actionId, outcome: ok ? 'success' : 'failure', gap: ok ? 0 : 1, wantAgain: ok, evidence: receipt.error ?? receipt.evidence })
    return receipt
  }
}
