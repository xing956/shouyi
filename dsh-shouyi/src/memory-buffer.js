import { mkdirSync, readdirSync, readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { putActive } from './active.js'

const MAX = 20; const TTL = 8 * 60 * 60 * 1000
function files(dir) { mkdirSync(dir, { recursive: true }); return readdirSync(dir).filter((x) => x.endsWith('.json')).sort().map((x) => join(dir, x)) }
function load(file) { return JSON.parse(readFileSync(file, 'utf8')) }
function reap(dir, now = Date.now()) {
  const list = files(dir).map((file) => ({ file, item: load(file) }))
  let dropped = 0
  for (const entry of list) {
    if (now - Date.parse(entry.item.createdAt) > TTL) { unlinkSync(entry.file); dropped++ }
  }
  const remain = files(dir).map((file) => ({ file, item: load(file) })).sort((a, b) => Date.parse(a.item.createdAt) - Date.parse(b.item.createdAt))
  while (remain.length > MAX) { unlinkSync(remain.shift().file); dropped++ }
  return dropped
}
export function bufferMemory(dir, input, now = new Date()) { mkdirSync(dir, { recursive: true }); const item = { ...input, id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, createdAt: now.toISOString() }; writeFileSync(join(dir, `${item.id}.json`), JSON.stringify(item, null, 2) + '\n'); reap(dir, now.getTime()); return { status: 'pending', id: item.id } }
export function listPending(dir, now = Date.now()) { reap(dir, now); return files(dir).map(load) }
export function reviewMemory(dir, activeFile, id, action, patch = {}) { const file = join(dir, `${id}.json`); if (!existsSync(file)) throw new Error('pending memory not found'); const item = load(file); if (action === 'discard') { unlinkSync(file); return { status: 'discarded', id } } if (action === 'edit') Object.assign(item, patch); if (action !== 'confirm' && action !== 'edit') throw new Error('action must be confirm, edit, or discard'); const saved = putActive(activeFile, item); unlinkSync(file); return { status: 'confirmed', item: saved } }
