import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const shouyiRoot = fileURLToPath(new URL('../../', import.meta.url))
const status = JSON.parse(readFileSync(join(homedir(), '.dsh', 'shouyi', 'runtime-status.json'), 'utf8'))
const rows = Array.from({ length: 7 }, (_, index) => ({
  simulatedDay: index + 1,
  phase: status.phase,
  enabled: status.enabled,
  registeredTools: status.registeredTools,
  stable: status.phase === 'registered' && status.registeredTools === 8,
}))
const output = { simulated: true, generatedAt: new Date().toISOString(), rows, allStable: rows.every((row) => row.stable) }
writeFileSync(join(shouyiRoot, 'accelerated-observation-20261203.json'), JSON.stringify(output, null, 2) + '\n')
console.log(JSON.stringify(output, null, 2))
