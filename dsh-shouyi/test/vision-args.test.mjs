import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFrameArgs } from '../src/vision.js'

test('builds bounded ffmpeg frame arguments', () => {
  const args = buildFrameArgs("clip.mp4", 12.5, "frame.jpg")
  assert.deepEqual(args, ["-hide_banner", "-loglevel", "error", "-ss", "12.5", "-i", "clip.mp4", "-frames:v", "1", "-q:v", "2", "frame.jpg"])
})
