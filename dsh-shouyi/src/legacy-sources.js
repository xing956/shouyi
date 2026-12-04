import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function discoverLegacySources(workspaceRoot) {
  const candidates = [
    { file: join(homedir(), '.dsh', 'feiyu-diary', 'persona.md'), kind: 'state' },
    { file: join(homedir(), '.dsh', 'plugins-data', 'aurabot', 'diary.json'), kind: 'experience' },
    { file: join(homedir(), '.dsh', 'plugins-data', 'aurabot', 'memories.json'), kind: 'fact' },
    { file: join(homedir(), '.dsh', 'qq-memory', 'memories.json'), kind: 'fact' },
    { file: join(homedir(), '.dsh', 'plugins-data', 'aurabot', 'personas', 'dafeiyu.md'), kind: 'state' },
    { file: join(workspaceRoot, '..', 'notebook', 'memory', 'cards.jsonl'), kind: 'fact' },
    { file: join(homedir(), '.dsh', 'feiyu-diary', '日记.md'), kind: 'experience' },
    { file: join(homedir(), '.dsh', 'feiyu-diary', '手记.md'), kind: 'state' },
    { file: join(homedir(), '.dsh', 'feiyu-diary', 'diary', '2026-11.jsonl'), kind: 'experience' },
    { file: join(workspaceRoot, 'backups', '2026-11-25-phase0', 'state', 'soul-md-global.md'), kind: 'fact' },
    { file: join(workspaceRoot, 'backups', '2026-11-25-phase0', 'state', 'feiyu-diary', 'persona.md'), kind: 'state' },
  ]
  const found = candidates.filter((x) => existsSync(x.file)); return { found, unresolved: found.some((x) => x.file.endsWith('qq-memory\\memories.json')) ? [] : ['qq-memory'] }
}
