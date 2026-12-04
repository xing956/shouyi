import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'shouyi-memory-proof-'))
const file = join(root, 'active.json').replaceAll('\\', '/')
const moduleUrl = new URL('../src/active.js', import.meta.url).href
const writeCode = `import { putActive } from '${moduleUrl}'; putActive('${file}', { key: 'acceptance.cross_restart', value: 'persisted-proof', source: 'acceptance' })`
const readCode = `import { recallMemory } from '${moduleUrl}'; const rows = recallMemory('${file}', 'cross restart'); if (rows[0]?.value !== 'persisted-proof') process.exit(2); console.log(JSON.stringify({ key: rows[0].key, value: rows[0].value }))`
spawnSync(process.execPath, ['--input-type=module', '-e', writeCode], { stdio: 'inherit' })
const check = spawnSync(process.execPath, ['--input-type=module', '-e', readCode], { encoding: 'utf8' })
if (check.status !== 0) process.exit(check.status ?? 1)
writeFileSync(fileURLToPath(new URL('../../memory-persistence-proof.json', import.meta.url)), JSON.stringify({ passed: true, output: check.stdout.trim(), createdAt: new Date().toISOString() }, null, 2) + '\n')
rmSync(root, { recursive: true, force: true })
