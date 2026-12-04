import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'

const LEVELS = {
  low: { maxOutputTokens: 512, multiplier: 0.5 },
  medium: { maxOutputTokens: 1536, multiplier: 1 },
  high: { maxOutputTokens: 4096, multiplier: 2 },
  extreme: { maxOutputTokens: 8192, multiplier: 4 },
}
const CATEGORIES = new Set(['living', 'work'])
function categoryOf(value) { return CATEGORIES.has(String(value)) ? String(value) : 'work' }
function categoryTotals(value) { const source = value && typeof value === 'object' ? value : {}; return { living: Math.max(0, Math.floor(Number(source.living) || 0)), work: Math.max(0, Math.floor(Number(source.work) || 0)) } }
export function levelConfig(level) { return LEVELS[level] ?? LEVELS.medium }
export function setBudgetLevel(budget, level) { budget.level = LEVELS[level] ? level : "medium"; return budget.level }
export function createBudget({ monthlyTokens = 100000, monthlyCents = null, price = null, level = "medium", spentByCategory, reimbursedByCategory, ledger } = {}) { return { monthlyTokens: Math.max(0, Math.floor(Number(monthlyTokens) || 0)), monthlyCents: Number.isFinite(Number(monthlyCents)) ? Math.max(0, Math.floor(Number(monthlyCents))) : null, price: price && Number.isFinite(Number(price.inputCentsPerMillion)) && Number.isFinite(Number(price.outputCentsPerMillion)) ? { inputCentsPerMillion: Number(price.inputCentsPerMillion), outputCentsPerMillion: Number(price.outputCentsPerMillion), source: String(price.source ?? 'unknown') } : null, level: LEVELS[level] ? level : "medium", used: 0, reserved: 0, spentByCategory: categoryTotals(spentByCategory), reimbursedByCategory: categoryTotals(reimbursedByCategory), ledger: Array.isArray(ledger) ? ledger.slice(-1000) : [], nextId: 1, reservations: new Map() } }
export function loadBudget(file, defaults = {}) { try { const saved = JSON.parse(readFileSync(file, 'utf8')); const budget = createBudget({ monthlyTokens: saved.monthlyTokens ?? defaults.monthlyTokens, monthlyCents: saved.monthlyCents ?? defaults.monthlyCents, price: saved.price ?? defaults.price, level: saved.level ?? defaults.level, spentByCategory: saved.spentByCategory, reimbursedByCategory: saved.reimbursedByCategory, ledger: saved.ledger }); budget.used = Math.max(0, Math.floor(Number(saved.used) || 0)); return budget } catch { return createBudget(defaults) } }
export function reserveBudget(budget, { tokens = 0, category } = {}) {
  const n = Math.max(0, Math.ceil(Number(tokens) || 0))
  if (budget.used + budget.reserved + n > budget.monthlyTokens) return { ok: false, reason: "budget-exhausted" }
  const id = budget.nextId++
  const normalizedCategory = categoryOf(category)
  budget.reserved += n; budget.reservations.set(id, { tokens: n, category: normalizedCategory })
  return { ok: true, id, reserved: n, category: normalizedCategory }
}
export function settleBudget(budget, reservation, { tokens = 0 } = {}) {
  const id = reservation?.id
  if (!budget.reservations.has(id)) return { ok: false, reason: "unknown-reservation", used: budget.used, remaining: Math.max(0, budget.monthlyTokens - budget.used - budget.reserved) }
  const stored = budget.reservations.get(id)
  const held = typeof stored === 'number' ? { tokens: stored, category: categoryOf(reservation?.category) } : stored
  budget.reservations.delete(reservation?.id); budget.reserved -= held.tokens
  const actual = Math.max(0, Math.ceil(Number(tokens) || 0))
  budget.used += actual
  budget.spentByCategory[held.category] = (budget.spentByCategory[held.category] ?? 0) + actual
  budget.ledger.push({ kind: 'spend', category: held.category, tokens: actual, at: new Date().toISOString() }); budget.ledger = budget.ledger.slice(-1000)
  const overrun = Math.max(0, budget.used - budget.monthlyTokens)
  return { ok: overrun === 0, reason: overrun ? "budget-overrun" : undefined, used: budget.used, overrun, remaining: Math.max(0, budget.monthlyTokens - budget.used - budget.reserved) }
}
export function recordReimbursement(budget, { category = 'living', tokens = 0, note = '' } = {}) { const kind = categoryOf(category); const amount = Math.max(0, Math.ceil(Number(tokens) || 0)); budget.reimbursedByCategory[kind] = (budget.reimbursedByCategory[kind] ?? 0) + amount; budget.ledger.push({ kind: 'reimbursement', category: kind, tokens: amount, note: String(note).slice(0, 500), at: new Date().toISOString() }); budget.ledger = budget.ledger.slice(-1000); return { category: kind, reimbursed: budget.reimbursedByCategory[kind], net: Math.max(0, (budget.spentByCategory[kind] ?? 0) - budget.reimbursedByCategory[kind]) } }
export function saveBudget(file, budget) { mkdirSync(dirname(file), { recursive: true }); const tmp = `${file}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify({ monthlyTokens: budget.monthlyTokens, monthlyCents: budget.monthlyCents, price: budget.price, level: budget.level, used: budget.used, spentByCategory: budget.spentByCategory, reimbursedByCategory: budget.reimbursedByCategory, ledger: budget.ledger.slice(-1000) }, null, 2) + '\n', 'utf8'); renameSync(tmp, file); return budget }
export function costForTokens(budget, inputTokens, outputTokens = 0) { if (!budget.price) return { currency: 'CNY', amountCents: null, amount: 'unknown', source: 'unknown' }; const cents = (Math.max(0, Number(inputTokens) || 0) * budget.price.inputCentsPerMillion + Math.max(0, Number(outputTokens) || 0) * budget.price.outputCentsPerMillion) / 1000000; return { currency: 'CNY', amountCents: cents, amount: cents / 100, source: budget.price.source } }
export function budgetSummary(budget) { const categories = {}; for (const category of CATEGORIES) { const spent = budget.spentByCategory?.[category] ?? 0; const reimbursed = budget.reimbursedByCategory?.[category] ?? 0; const reserved = [...budget.reservations.values()].reduce((sum, item) => sum + (typeof item === 'number' ? 0 : item.category === category ? item.tokens : 0), 0); categories[category] = { spent, reimbursed, net: Math.max(0, spent - reimbursed), reserved } } return { total: { monthlyTokens: budget.monthlyTokens, monthlyCents: budget.monthlyCents, used: budget.used, reserved: budget.reserved, remaining: Math.max(0, budget.monthlyTokens - budget.used - budget.reserved), pricing: budget.price ? { ...budget.price } : 'unknown' }, categories } }
