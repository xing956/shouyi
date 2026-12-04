import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { estimateTokens } from './context.js'

function terms(query) { return String(query ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [] }
export function selectSkills({ query = '', skills = [], maxSkills = 4 } = {}) {
  const queryTerms = terms(query)
  return (Array.isArray(skills) ? skills : []).map((skill) => {
    const nameTerms = terms(String(skill.name ?? '').replaceAll('-', ' '))
    const text = `${skill.name ?? ''} ${skill.description ?? ''} ${(skill.tags ?? []).join(' ')}`.toLowerCase()
    const score = queryTerms.reduce((n, term) => n + (nameTerms.includes(term) ? 3 : 0) + (text.includes(term) ? 1 : 0), 0)
    return { name: String(skill.name ?? ''), description: String(skill.description ?? '').slice(0, 400), score, reason: score ? 'query-match' : 'fallback' }
  }).filter((skill) => skill.name).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, Math.max(0, Number(maxSkills) || 4))
}

export function discoverSkills(roots = []) {
  const found = []
  const visit = (dir) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) { visit(path); continue }
      if (entry.name !== 'SKILL.md') continue
      let body = ''
      try { body = readFileSync(path, 'utf8').slice(0, 12000) } catch { continue }
      const name = body.match(/^name:\s*(.+)$/m)?.[1]?.trim() ?? path.split(/[\\/]/).at(-2)
      const description = body.match(/^description:\s*["']?(.+?)["']?\s*$/m)?.[1]?.trim() ?? ''
      found.push({ name, description, source: path })
    }
  }
  for (const root of Array.isArray(roots) ? roots : []) visit(String(root))
  return found.sort((a, b) => a.name.localeCompare(b.name))
}

export function optimizeContext(pack = {}, policy = {}) {
  const tokenBudget = Math.max(0, Math.floor(Number(policy.tokenBudget ?? pack.tokenBudget) || 0))
  const seen = new Set(); const items = []; let estimatedTokens = 0
  const source = Array.isArray(pack.items) ? [...pack.items].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)) : []
  for (const item of source) {
    const text = String(item.text ?? '').trim(); const key = text.toLowerCase(); if (!text || seen.has(key)) continue
    const itemTokens = estimateTokens(text); if (estimatedTokens + itemTokens > tokenBudget) continue
    seen.add(key); estimatedTokens += itemTokens; items.push({ ...item, estimatedTokens: itemTokens })
  }
  return { ...pack, tokenBudget, estimatedTokens, items, omitted: Math.max(0, source.length - items.length) }
}
