import test from 'node:test'
import assert from 'node:assert/strict'
import { createHeartbeat, DEFAULT_HEARTBEAT_INTERVAL_MS } from '../src/brain/heartbeat.js'

function fakeTimer() {
  const calls = []
  return {
    calls,
    setInterval(fn, ms) {
      const handle = { fn, ms, unref() {} }
      calls.push(handle)
      return handle
    },
    clearInterval(handle) {
      const index = calls.indexOf(handle)
      if (index >= 0) calls.splice(index, 1)
    },
  }
}

test('heartbeat starts disabled and paused by default', () => {
  const timer = fakeTimer()
  const heartbeat = createHeartbeat({ setInterval: timer.setInterval, clearInterval: timer.clearInterval, now: () => new Date('2026-12-05T00:00:00.000Z') })

  assert.deepEqual(heartbeat.status(), {
    enabled: false,
    paused: true,
    running: false,
    inFlight: false,
    intervalMs: DEFAULT_HEARTBEAT_INTERVAL_MS,
    model: 'qwen2.5-7b',
    timeoutMs: 10000,
    cooldownMs: 30 * 60 * 1000,
    maxPositivePerDay: 3,
    quietHours: null,
    lastTickAt: null,
    lastDecision: null,
    daily: { date: '2026-12-05', ticks: 0, speaks: 0, silent: 0, costCents: 0 },
  })
  assert.equal(timer.calls.length, 0)
})

test('resume schedules one five-minute timer and pause removes it', () => {
  const timer = fakeTimer()
  const heartbeat = createHeartbeat({ setInterval: timer.setInterval, clearInterval: timer.clearInterval })

  heartbeat.resume()
  heartbeat.resume()
  assert.equal(timer.calls.length, 1)
  assert.equal(timer.calls[0].ms, DEFAULT_HEARTBEAT_INTERVAL_MS)
  assert.equal(heartbeat.status().running, true)

  heartbeat.pause()
  assert.equal(timer.calls.length, 0)
  assert.equal(heartbeat.status().paused, true)
  assert.equal(heartbeat.status().running, false)
})

test('manual tick sends a direct qwen heartbeat request and wakes only on a positive decision', async () => {
  const requests = []
  const ledger = []
  const wakes = []
  const heartbeat = createHeartbeat({
    fetchImpl: async (url, init) => {
      requests.push({ url, init })
      return { ok: true, async json() { return { response: '{"shouldSpeak":true,"reason":"待办到期"}' } } }
    },
    recordLedger: (entry) => ledger.push(entry),
    wake: (entry) => { wakes.push(entry); return 'wake-request' },
    now: () => new Date('2026-12-05T00:00:00.000Z'),
  })

  const result = await heartbeat.tick({ todos: ['待办到期'] })

  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, 'http://127.0.0.1:11434/api/generate')
  assert.equal(JSON.parse(requests[0].init.body).model, 'qwen2.5-7b')
  assert.equal(JSON.parse(requests[0].init.body).stream, false)
  assert.deepEqual(result, { status: 'woken', reason: '待办到期', output: 'wake-request' })
  assert.equal(wakes.length, 1)
  assert.equal(ledger.length, 1)
  assert.equal(ledger[0].cost, 0)
  assert.equal(ledger[0].decision, 'speak')
  assert.equal(ledger[0].output, 'wake-request')
})

test('malformed or failed local decisions fail closed with silent output and still ledger the tick', async () => {
  const ledger = []
  let calls = 0
  const heartbeat = createHeartbeat({
    fetchImpl: async () => {
      calls += 1
      if (calls === 1) return { ok: true, async json() { return { response: 'not json' } } }
      throw new Error('ollama unavailable')
    },
    recordLedger: (entry) => ledger.push(entry),
  })

  const malformed = await heartbeat.tick({ message: 'ordinary update' })
  const failed = await heartbeat.tick({ message: 'ordinary update' })

  assert.deepEqual(malformed, { status: 'silent', reason: 'invalid-decision', output: '' })
  assert.deepEqual(failed, { status: 'silent', reason: 'ollama-unavailable', output: '' })
  assert.equal(ledger.length, 2)
  assert.equal(ledger[0].decision, 'silent')
  assert.equal(ledger[1].decision, 'silent')
  assert.equal(ledger[1].cost, 0)
})

test('a second tick does not overlap an in-flight request', async () => {
  let release
  let calls = 0
  const pending = new Promise((resolve) => { release = resolve })
  const heartbeat = createHeartbeat({
    fetchImpl: async () => {
      calls += 1
      await pending
      return { ok: true, async json() { return { response: '{"shouldSpeak":false,"reason":"无事"}' } } }
    },
  })

  const first = heartbeat.tick({ value: 1 })
  const second = await heartbeat.tick({ value: 2 })
  assert.deepEqual(second, { status: 'in-flight', reason: 'already-running', output: '' })
  assert.equal(calls, 1)

  release()
  assert.deepEqual(await first, { status: 'silent', reason: '无事', output: '' })
})
test('positive decisions stay silent when no host wake adapter is configured', async () => {
  const heartbeat = createHeartbeat({
    fetchImpl: async () => ({ ok: true, async json() { return { response: '{"shouldSpeak":true,"reason":"待办到期"}' } } }),
    now: () => new Date('2026-12-05T00:00:00.000Z'),
  })
  assert.deepEqual(await heartbeat.tick({ todos: ['待办到期'] }), { status: 'silent', reason: 'wake-unconfigured', output: '' })
})


test('heartbeat times out a slow Ollama request and stays silent', async () => {
  const ledger = []
  const heartbeat = createHeartbeat({
    timeoutMs: 10,
    fetchImpl: async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }),
    recordLedger: (entry) => ledger.push(entry),
  })
  const result = await heartbeat.tick({ value: 'slow' })
  assert.deepEqual(result, { status: 'silent', reason: 'ollama-timeout', output: '' })
  assert.equal(ledger[0].reason, 'ollama-timeout')
})

test('heartbeat suppresses a repeated positive signal during cooldown', async () => {
  let now = new Date('2026-12-05T10:00:00.000Z')
  let wakes = 0
  const heartbeat = createHeartbeat({
    cooldownMs: 30 * 60 * 1000,
    fetchImpl: async () => ({ ok: true, async json() { return { response: '{"shouldSpeak":true,"reason":"提醒"}' } } }),
    wake: () => { wakes += 1; return 'wake' },
    now: () => now,
  })
  assert.equal((await heartbeat.tick({ key: 'same' })).status, 'woken')
  now = new Date('2026-12-05T10:10:00.000Z')
  assert.deepEqual(await heartbeat.tick({ key: 'same' }), { status: 'silent', reason: 'cooldown', output: '' })
  assert.equal(wakes, 1)
})

test('heartbeat enforces a daily positive decision limit', async () => {
  let now = new Date('2026-12-05T10:00:00.000Z')
  let wakes = 0
  const heartbeat = createHeartbeat({
    maxPositivePerDay: 1,
    fetchImpl: async () => ({ ok: true, async json() { return { response: '{"shouldSpeak":true,"reason":"提醒"}' } } }),
    wake: () => { wakes += 1; return 'wake' },
    now: () => now,
  })
  assert.equal((await heartbeat.tick({ key: 'one' })).status, 'woken')
  now = new Date('2026-12-05T10:01:00.000Z')
  assert.deepEqual(await heartbeat.tick({ key: 'two' }), { status: 'silent', reason: 'daily-limit', output: '' })
  assert.equal(wakes, 1)
  assert.equal(heartbeat.status().daily.speaks, 1)
})

test('heartbeat suppresses ticks during configured quiet hours', async () => {
  let calls = 0
  const heartbeat = createHeartbeat({
    quietHours: { start: '22:00', end: '07:00' },
    fetchImpl: async () => { calls += 1; return { ok: true, async json() { return { response: '{"shouldSpeak":true,"reason":"提醒"}' } } } },
    now: () => new Date(2026, 11, 5, 23, 0, 0),
    wake: () => 'wake',
  })
  assert.deepEqual(await heartbeat.tick({ key: 'quiet' }), { status: 'silent', reason: 'quiet-hours', output: '' })
  assert.equal(calls, 0)
})


test('heartbeat keeps the single-flight lock until a timed-out request settles', async () => {
  let release
  const pending = new Promise((resolve) => { release = resolve })
  const heartbeat = createHeartbeat({
    timeoutMs: 5,
    fetchImpl: async () => pending,
  })
  const first = await heartbeat.tick({ value: 'slow' })
  assert.deepEqual(first, { status: 'silent', reason: 'ollama-timeout', output: '' })
  assert.equal(heartbeat.status().inFlight, true)
  assert.deepEqual(await heartbeat.tick({ value: 'next' }), { status: 'in-flight', reason: 'already-running', output: '' })
  release({ ok: true, async json() { return { response: '{"shouldSpeak":false,"reason":"settled"}' } } })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(heartbeat.status().inFlight, false)
})
