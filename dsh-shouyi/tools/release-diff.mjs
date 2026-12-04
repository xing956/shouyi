import { createHash } from 'node:crypto'
import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const [source, live] = process.argv.slice(2)
if (!source || !live) throw new Error('usage: node tools/release-diff.mjs <source> <live>')
function walk(root, dir = root, out = new Map()) { for (const name of readdirSync(dir)) { const file = join(dir, name); if (statSync(file).isDirectory()) walk(root, file, out); else out.set(relative(root, file), createHash('sha256').update(readFileSync(file)).digest('hex')) } return out }
const a = walk(source); const b = walk(live); const names = new Set([...a.keys(), ...b.keys()]); const diff = [...names].sort().filter((name) => a.get(name) !== b.get(name)).map((file) => ({ file, source: a.get(file) ?? 'MISSING', live: b.get(file) ?? 'MISSING' }))
console.log(JSON.stringify({ source, live, diffCount: diff.length, diff }, null, 2))
