const DEFAULT_HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000
const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434/api/generate'
const DEFAULT_MODEL = 'qwen2.5-7b'
const DEFAULT_TIMEOUT_MS = 10 * 1000
const DEFAULT_COOLDOWN_MS = 30 * 60 * 1000
const DEFAULT_MAX_POSITIVE_PER_DAY = 3

function asDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value ?? Date.now())
  return Number.isNaN(date.getTime()) ? new Date() : date
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function parseBoolean(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    if (value.trim().toLowerCase() === 'true') return true
    if (value.trim().toLowerCase() === 'false') return false
  }
  return null
}

function parseDecision(body) {
  let candidate = body
  let text = ''
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    candidate = body.response ?? body.message?.content ?? body.message ?? body
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      const direct = candidate.shouldSpeak ?? candidate.should_speak ?? candidate.speak ?? candidate.notify
      const shouldSpeak = parseBoolean(direct)
      if (shouldSpeak !== null) {
        return { shouldSpeak, reason: cleanText(candidate.reason) || (shouldSpeak ? 'positive-decision' : 'silent') }
      }
    }
    text = cleanText(candidate)
  } else {
    text = cleanText(body)
  }
  if (!text) return null
  const unfenced = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  const candidates = [unfenced]
  const start = unfenced.indexOf('{')
  const end = unfenced.lastIndexOf('}')
  if (start >= 0 && end > start) candidates.push(unfenced.slice(start, end + 1))
  for (const item of candidates) {
    try {
      const parsed = JSON.parse(item)
      const shouldSpeak = parseBoolean(parsed?.shouldSpeak ?? parsed?.should_speak ?? parsed?.speak ?? parsed?.notify)
      if (shouldSpeak === null) continue
      return { shouldSpeak, reason: cleanText(parsed.reason) || (shouldSpeak ? 'positive-decision' : 'silent') }
    } catch {}
  }
  return null
}

function buildPrompt(signals, at) {
  const snapshot = signals && typeof signals === 'object' ? signals : {}
  return [
    '你是一个安静的本地心跳判断器。只判断现在是否值得叫醒大脑。',
    '没有紧急、重要或到期事项时必须保持沉默。不要执行任何工具或动作。',
    '只返回 JSON，不要 Markdown：{"shouldSpeak":true或false,"reason":"五个字以内"}。',
    `当前时间：${at.toISOString()}`,
    `环境信号：${JSON.stringify(snapshot)}`,
  ].join('\n')
}

function normalizeOutput(value) {
  return value === undefined || value === null ? '' : value
}

function localDateKey(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return year + '-' + month + '-' + day
}

function clockMinutes(value) {
  if (typeof value !== 'string') return null
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60 ? hours * 60 + minutes : null
}

function inQuietHours(date, quietHours) {
  if (!quietHours) return false
  const start = clockMinutes(Array.isArray(quietHours) ? quietHours[0] : quietHours.start)
  const end = clockMinutes(Array.isArray(quietHours) ? quietHours[1] : quietHours.end)
  if (start === null || end === null || start === end) return false
  const current = date.getHours() * 60 + date.getMinutes()
  return start < end ? current >= start && current < end : current >= start || current < end
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]))
}

function signalKey(signals) {
  try { return JSON.stringify(stableValue(signals ?? {})) } catch { return '' }
}

function timeoutError() {
  const error = new Error('heartbeat request timed out')
  error.code = 'HEARTBEAT_TIMEOUT'
  return error
}

async function withTimeout(task, timeoutMs, controller, onSettled) {
  let timer
  let timedOut = false
  const taskPromise = Promise.resolve().then(task)
  if (typeof onSettled === 'function') taskPromise.then(onSettled, onSettled)
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      try { controller?.abort() } catch {}
      reject(timeoutError())
    }, timeoutMs)
  })
  try {
    return await Promise.race([taskPromise, timeout])
  } catch (error) {
    if (timedOut) throw timeoutError()
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Create a local, fail-closed heartbeat gate.
 *
 * The heartbeat only asks Ollama for a speak/silent decision. The optional wake
 * callback hands that decision to the host brain. It never receives or calls
 * hand/tool APIs itself.
 */
export function createHeartbeat(options = {}) {
  const intervalMs = Number.isFinite(Number(options.intervalMs)) && Number(options.intervalMs) > 0
    ? Number(options.intervalMs)
    : DEFAULT_HEARTBEAT_INTERVAL_MS
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS
  const cooldownMs = Number.isFinite(Number(options.cooldownMs)) && Number(options.cooldownMs) >= 0 ? Number(options.cooldownMs) : DEFAULT_COOLDOWN_MS
  const maxPositivePerDay = Number.isFinite(Number(options.maxPositivePerDay)) && Number(options.maxPositivePerDay) >= 0 ? Number(options.maxPositivePerDay) : DEFAULT_MAX_POSITIVE_PER_DAY
  const quietHours = options.quietHours ?? null
  const model = cleanText(options.model) || DEFAULT_MODEL
  const ollamaUrl = cleanText(options.ollamaUrl) || DEFAULT_OLLAMA_URL
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const now = typeof options.now === 'function' ? options.now : () => new Date()
  const setIntervalImpl = options.setInterval ?? globalThis.setInterval
  const clearIntervalImpl = options.clearInterval ?? globalThis.clearInterval
  const collectSignals = typeof options.collectSignals === 'function' ? options.collectSignals : null
  const recordLedger = options.recordLedger ?? options.onLedger
  const wake = options.wake ?? options.onWake
  const state = {
    enabled: Boolean(options.enabled),
    paused: options.paused === undefined ? !Boolean(options.enabled) : Boolean(options.paused),
    running: false,
    inFlight: false,
    timer: null,
    lastTickAt: null,
    lastDecision: null,
    daily: new Map(),
    positiveSignals: new Map(),
    pendingRequests: 0,
  }

  const currentDate = () => asDate(now())
  const clearTimer = () => {
    if (state.timer === null) return
    try { clearIntervalImpl(state.timer) } catch {}
    state.timer = null
    state.running = false
  }
  const schedule = () => {
    if (!state.enabled || state.paused || state.running || typeof setIntervalImpl !== 'function') return
    state.timer = setIntervalImpl(() => {
      if (state.enabled && !state.paused) void tick()
    }, intervalMs)
    if (state.timer && typeof state.timer.unref === 'function') state.timer.unref()
    state.running = true
  }
  const dailyStats = (date) => {
    const key = localDateKey(date)
    if (!state.daily.has(key)) state.daily.set(key, { date: key, ticks: 0, speaks: 0, silent: 0, costCents: 0 })
    return state.daily.get(key)
  }
  const saveLedger = async (entry) => {
    if (typeof recordLedger !== 'function') return
    try { await recordLedger(entry) } catch {}
  }

  async function tick(inputSignals) {
    if (state.inFlight) return { status: 'in-flight', reason: 'already-running', output: '' }
    state.inFlight = true
    const startedAt = currentDate()
    const startedMs = startedAt.getTime()
    const daily = dailyStats(startedAt)
    daily.ticks += 1
    let result
    let decision = 'silent'
    let reason = 'invalid-decision'
    let output = ''
    let signals = inputSignals
    try {
      if (signals === undefined && collectSignals) {
        try {
          signals = await collectSignals(startedAt)
        } catch {
          reason = 'signal-collection-failed'
          result = { status: 'silent', reason, output }
        }
      }
      const resolvedKey = signalKey(signals)
      if (!result && inQuietHours(startedAt, quietHours)) {
        reason = 'quiet-hours'
        result = { status: 'silent', reason, output }
      }
      if (!result && daily.speaks >= maxPositivePerDay) {
        reason = 'daily-limit'
        result = { status: 'silent', reason, output }
      }
      const previousPositiveAt = state.positiveSignals.get(resolvedKey)
      if (!result && cooldownMs > 0 && previousPositiveAt !== undefined && startedMs - previousPositiveAt < cooldownMs) {
        reason = 'cooldown'
        result = { status: 'silent', reason, output }
      }
      if (!result) {
        const prompt = buildPrompt(signals, startedAt)
        if (typeof fetchImpl !== 'function') {
          reason = 'ollama-unavailable'
          result = { status: 'silent', reason, output }
        } else {
          const controller = typeof AbortController === 'function' ? new AbortController() : null
          let response
          try {
            state.pendingRequests += 1
            response = await withTimeout(() => fetchImpl(ollamaUrl, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ model, prompt, stream: false }),
              ...(controller ? { signal: controller.signal } : {}),
            }), timeoutMs, controller, () => {
              state.pendingRequests = Math.max(0, state.pendingRequests - 1)
              if (!state.pendingRequests) state.inFlight = false
            })
          } catch (error) {
            reason = error?.code === 'HEARTBEAT_TIMEOUT' ? 'ollama-timeout' : 'ollama-unavailable'
            result = { status: 'silent', reason, output }
          }
          if (!result && (!response || response.ok !== true)) {
            reason = 'ollama-unavailable'
            result = { status: 'silent', reason, output }
          }
          if (!result) {
            let body
            try {
              state.pendingRequests += 1
              body = await withTimeout(() => response.json(), timeoutMs, controller, () => {
                state.pendingRequests = Math.max(0, state.pendingRequests - 1)
                if (!state.pendingRequests) state.inFlight = false
              })
            } catch (error) {
              reason = error?.code === 'HEARTBEAT_TIMEOUT' ? 'ollama-timeout' : 'invalid-decision'
              result = { status: 'silent', reason, output }
            }
            if (!result) {
              const parsed = parseDecision(body)
              if (!parsed) {
                reason = 'invalid-decision'
                result = { status: 'silent', reason, output }
              } else if (!parsed.shouldSpeak) {
                reason = parsed.reason
                result = { status: 'silent', reason, output }
              } else if (typeof wake !== 'function') {
                reason = 'wake-unconfigured'
                result = { status: 'silent', reason, output }
              } else {
                decision = 'speak'
                reason = parsed.reason
                try {
                  output = normalizeOutput(await wake({ reason, signals: signals ?? {}, at: startedAt.toISOString(), decision: parsed }))
                  result = { status: 'woken', reason, output }
                  state.positiveSignals.set(resolvedKey, startedMs)
                } catch {
                  decision = 'silent'
                  reason = 'wake-failed'
                  output = ''
                  result = { status: 'silent', reason, output }
                }
              }
            }
          }
        }
      }
    } catch {
      decision = 'silent'
      reason = 'heartbeat-failed'
      output = ''
      result = { status: 'silent', reason, output }
    }
    state.lastTickAt = startedAt.toISOString()
    state.lastDecision = decision
    if (decision === 'speak') daily.speaks += 1
    else daily.silent += 1
    await saveLedger({
      at: startedAt.toISOString(),
      model,
      cost: 0,
      costCents: daily.costCents,
      decision,
      reason,
      output,
      signals: signals ?? {},
      durationMs: Math.max(0, currentDate().getTime() - startedMs),
      daily: { ...daily },
    })
    if (!state.pendingRequests) state.inFlight = false
    return result ?? { status: 'silent', reason, output }
  }

  const controller = {
    start() {
      state.enabled = true
      state.paused = false
      schedule()
      return controller.status()
    },
    stop() {
      clearTimer()
      return controller.status()
    },
    pause() {
      state.paused = true
      clearTimer()
      return controller.status()
    },
    resume() {
      state.enabled = true
      state.paused = false
      schedule()
      return controller.status()
    },
    enable() {
      state.enabled = true
      schedule()
      return controller.status()
    },
    disable() {
      state.enabled = false
      state.paused = true
      clearTimer()
      return controller.status()
    },
    tick,
    manualTick: tick,
    status() {
      return {
        enabled: state.enabled,
        paused: state.paused,
        running: state.running,
        inFlight: state.inFlight,
        intervalMs,
        model,
        timeoutMs,
        cooldownMs,
        maxPositivePerDay,
        quietHours,
        lastTickAt: state.lastTickAt,
        lastDecision: state.lastDecision,
        daily: { ...dailyStats(currentDate()) },
      }
    },
  }

  return controller
}

export { DEFAULT_HEARTBEAT_INTERVAL_MS, DEFAULT_MODEL, DEFAULT_OLLAMA_URL, DEFAULT_TIMEOUT_MS, DEFAULT_COOLDOWN_MS, DEFAULT_MAX_POSITIVE_PER_DAY, buildPrompt, parseDecision, inQuietHours }
