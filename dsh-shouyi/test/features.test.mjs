import test from 'node:test'
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { readFeatures, setFeature } from '../src/features.js'

test('feature switches persist independently', () => {
  const file = 'C:/tmp/shouyi-features-test.json'
  rmSync(file, { force: true })
  const initial = readFeatures(file)
  assert.equal(initial.vision, false)
  assert.equal(initial.life, false)
  assert.equal(initial.connectors, false)
  assert.equal(initial.context, false)
  const changed = setFeature(file, 'vision', false)
  assert.equal(changed.vision, false)
  assert.equal(readFeatures(file).memory, true)
  rmSync(file, { force: true })
})
