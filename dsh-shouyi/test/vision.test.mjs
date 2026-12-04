import test from 'node:test'
import assert from 'node:assert/strict'
import { observeVideo } from '../src/vision.js'

test('video observation returns frame and audio evidence through local runner', async () => {
  const result = await observeVideo({ file: "demo.mp4", timestamps: [1, 2] }, async (args) => ({ frames: args.timestamps.map((t) => ({ timestamp: t, path: `frame-${t}.jpg` })), audio: { duration: 3 }, source: args.file }))
  assert.equal(result.frames.length, 2)
  assert.equal(result.audio.duration, 3)
  assert.equal(result.evidenceVerified, true)
})
