import { mkdtempSync, rmSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bufferMemory, listPending } from '../src/memory-buffer.js'

const log = process.argv[2] ?? join(process.cwd(), 'pending-observation.jsonl')
const dir = mkdtempSync(join(tmpdir(), 'shouyi-pending-observation-'))
const startedAt = new Date()
bufferMemory(dir, { key: 'observation.pending', value: 'temporary acceptance record' }, startedAt)
appendFileSync(log, JSON.stringify({ at: startedAt.toISOString(), phase: 'created', pending: listPending(dir).length }) + '\n')
await new Promise((resolve) => setTimeout(resolve, 8 * 60 * 60 * 1000 + 1000))
const remaining = listPending(dir)
appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), phase: 'after-eight-hours', pending: remaining.length }) + '\n')
rmSync(dir, { recursive: true, force: true })
