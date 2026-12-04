import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importMemorySources } from '../src/memory-import.js'
import { listActive } from '../src/active.js'

test('legacy memory import is sourced, reported, and idempotent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-import-'))
  const source = join(dir, 'cards.jsonl'); const active = join(dir, 'active.json'); const report = join(dir, 'report.json')
  writeFileSync(source, '{"key":"person.name","value":"守一","createdAt":"2026-12-01T00:00:00Z"}\n{"key":"person.name","value":"守一"}\n')
  const spec = [{ file: source, kind: 'fact' }]
  const first = importMemorySources(active, spec, report); const second = importMemorySources(active, spec, report)
  assert.equal(first.imported, 1); assert.equal(second.imported, 0); assert.equal(listActive(active).length, 1)
  const item = listActive(active)[0]; assert.match(item.source, /cards\.jsonl#person\.name/); assert.equal(item.importedAt, '2026-12-01T00:00:00Z')
  assert.equal(JSON.parse(readFileSync(report, 'utf8')).finishedAt !== undefined, true)
  rmSync(dir, { recursive: true, force: true })
})
