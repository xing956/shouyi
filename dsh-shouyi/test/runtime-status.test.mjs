import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { apply } from '../index.js'

test('runtime status is valid JSON after plugin registration', () => {
  const root = mkdtempSync(join(tmpdir(), 'shouyi-status-'))
  const statusPath = join(root, 'runtime-status.json')
  writeFileSync(join(root, 'features.json'), JSON.stringify({ memory: true, archive: true, context: true }))
  const names = []
  const ctx = {
    get(key) {
      if (key === 'tools') return { register(definition) { names.push(definition.name); return () => {} } }
      return null
    },
    effect() {},
    on() {},
    logger: { warn() {} },
  }
  apply(ctx, { enabled: true, statusPath, coreOnly: true, archivePath: join(root, 'archive.sqlite'), activePath: join(root, 'active.json'), featurePath: join(root, 'features.json'), profilePath: root })
  const status = JSON.parse(readFileSync(statusPath, 'utf8'))
  assert.equal(status.phase, 'registered')
  assert.equal(status.registeredTools, 11)
  assert.equal(names.length, 11)
})
