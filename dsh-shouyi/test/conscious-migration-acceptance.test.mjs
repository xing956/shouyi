import test from 'node:test'
import assert from 'node:assert/strict'
import { runConsciousMigrationAcceptance } from '../tools/conscious-migration-acceptance.mjs'

test('isolated conscious migration acceptance keeps both memory layers read-only and refreshable', () => {
  const report = runConsciousMigrationAcceptance()
  assert.equal(report.registeredTools, 11)
  assert.equal(report.codeFreshness.loadedAfterSource, true)
  assert.deepEqual(report.section, { name: 'shouyi:memory', order: 100, interpolate: false })
  assert.equal(report.provider.turns, 10)
  assert.equal(report.provider.stable, true)
  assert.ok(report.provider.maxChars <= 1400)
  assert.equal(report.provider.includesRecent, true)
  assert.equal(report.provider.includesDurable, true)
  assert.equal(report.provider.refreshedIncludesNewArchive, true)
  assert.equal(report.provider.sourceHashesUnchanged, true)
  assert.equal(report.provider.archiveCountsUnchanged, true)
  assert.ok(report.provider.latencyMs.p50 >= 0)
  assert.ok(report.provider.latencyMs.p95 >= report.provider.latencyMs.p50)
  assert.equal(report.sendChain.status, 'manual')
})
