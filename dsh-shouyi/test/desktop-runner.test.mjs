import test from 'node:test'
import assert from 'node:assert/strict'
import { actionArgs, createAgentDesktopRunner } from '../src/desktop-runner.js'

test('agent desktop runner maps semantic actions to CLI commands', async () => {
  const calls = []
  const run = createAgentDesktopRunner({ executable: 'agent-desktop', exec: async (file, args) => { calls.push({ file, args }); return { code: 0, stdout: '{"ok":true}', stderr: '' } } })
  const result = await run({ type: 'press', key: 'return', app: 'DeepSeek Harness.exe' })
  assert.equal(result.ok, true)
  assert.deepEqual(calls[0].args, ['press', 'return', '--app', 'DeepSeek Harness.exe'])
})

test('desktop runner uses ref positional arguments without duplicate flags', () => {
  assert.deepEqual(actionArgs({ type: 'click', ref: '@s:e1', app: 'DeepSeek Harness.exe' }), ['click', '@s:e1'])
  assert.deepEqual(actionArgs({ type: 'type', ref: '@s:e2', value: 'hello' }), ['type', '@s:e2', 'hello'])
  assert.deepEqual(actionArgs({ type: 'click', x: 10, y: 20 }), ['--headed', 'mouse-click', '--xy', '10,20'])
})

test('desktop runner bounds oversized command output', async () => {
  const result = await createAgentDesktopRunner({ executable: 'agent-desktop', maxOutputChars: 32, exec: async () => ({ code: 0, stdout: 'x'.repeat(100), stderr: '' }) })({ type: 'snapshot' })
  assert.equal(result.ok, true)
  assert.equal(result.evidence.truncated, true)
  assert.ok(result.evidence.output.length <= 32)
})
