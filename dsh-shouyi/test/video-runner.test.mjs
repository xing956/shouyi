import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFrameArgs, createLocalVideoRunner } from '../src/video-runner.js'

test('local video runner invokes ffmpeg for requested frames and audio', async () => {
  const calls = []
  const runner = createLocalVideoRunner({
    exec: async (file, args) => { calls.push({ file, args }); return { code: 0, stderr: '' } },
    tempDir: 'C:/tmp/shouyi-video-test'
  })
  const result = await runner({ file: 'sample.mp4', timestamps: [0, 2] })
  assert.equal(calls.length, 3)
  assert.equal(result.frames.length, 2)
  assert.ok(result.audio.path.endsWith('.wav'))
  assert.deepEqual(calls[0].args.slice(0, 4), ['-hide_banner', '-loglevel', 'error', '-ss'])
})

test('local video runner bounds and normalizes timestamps', async () => {
  const calls = []
  const runner = createLocalVideoRunner({ exec: async (file, args) => { calls.push(args); return { code: 0, stderr: '' } }, tempDir: 'C:/tmp/shouyi-video-limit-test', maxFrames: 2 })
  await runner({ file: 'sample.mp4', timestamps: [-1, 1, 1, 2, 3] })
  assert.equal(calls.length, 3)
})
