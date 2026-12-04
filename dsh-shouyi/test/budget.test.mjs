import test from 'node:test'
import assert from 'node:assert/strict'
import { createBudget, reserveBudget, settleBudget, levelConfig, saveBudget, loadBudget, recordReimbursement, budgetSummary, costForTokens } from '../src/budget.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('budget keeps unknown pricing explicit and converts configured token prices', () => {
  const unknown = createBudget({ monthlyCents: 10000 }); assert.equal(costForTokens(unknown, 1000).amount, 'unknown')
  const priced = createBudget({ monthlyCents: 10000, price: { inputCentsPerMillion: 100, outputCentsPerMillion: 200, source: 'test' } })
  assert.equal(costForTokens(priced, 1000000, 500000).amount, 2)
})

test('reserves and settles concurrent budget by energy level', () => {
  const b = createBudget({ monthlyTokens: 100, level: "low" })
  assert.equal(levelConfig("low").maxOutputTokens < levelConfig("extreme").maxOutputTokens, true)
  const a = reserveBudget(b, { tokens: 60 })
  assert.equal(a.ok, true)
  assert.equal(reserveBudget(b, { tokens: 50 }).ok, false)
  settleBudget(b, a, { tokens: 40 })
  assert.equal(b.used, 40)
  assert.equal(settleBudget(b, a, { tokens: 40 }).ok, false)
  assert.equal(b.used, 40)
})

test('reports a hard budget overrun when actual usage exceeds the reservation', () => {
  const b = createBudget({ monthlyTokens: 100 })
  const reservation = reserveBudget(b, { tokens: 20 })
  const result = settleBudget(b, reservation, { tokens: 120 })
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'budget-overrun')
  assert.equal(result.overrun, 20)
})

test('persists settled budget usage without carrying in-flight reservations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shouyi-budget-persist-'))
  const file = join(dir, 'budget.json')
  const budget = createBudget({ monthlyTokens: 100, level: 'high' })
  const reservation = reserveBudget(budget, { tokens: 20 })
  settleBudget(budget, reservation, { tokens: 15 })
  saveBudget(file, budget)
  const restored = loadBudget(file, { monthlyTokens: 100 })
  assert.equal(restored.used, 15)
  assert.equal(restored.reserved, 0)
  assert.equal(restored.level, 'high')
  rmSync(dir, { recursive: true, force: true })
})

test('separates living and work spending inside one shared quota', () => {
  const b = createBudget({ monthlyTokens: 100 })
  const living = reserveBudget(b, { tokens: 20, category: 'living' })
  const work = reserveBudget(b, { tokens: 30, category: 'work' })
  settleBudget(b, living, { tokens: 18 })
  settleBudget(b, work, { tokens: 25 })
  recordReimbursement(b, { category: 'living', tokens: 18, note: 'user repayment' })
  const summary = budgetSummary(b)
  assert.equal(summary.total.used, 43)
  assert.equal(summary.categories.living.spent, 18)
  assert.equal(summary.categories.living.reimbursed, 18)
  assert.equal(summary.categories.living.net, 0)
  assert.equal(summary.categories.work.spent, 25)
  assert.equal(summary.total.remaining, 57)
})
