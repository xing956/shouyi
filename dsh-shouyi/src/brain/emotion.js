import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

function asDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value ?? Date.now())
  return Number.isNaN(date.getTime()) ? new Date() : date
}
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)) }
function parseLedger(file) {
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).flatMap((line) => {
    try {
      const value = JSON.parse(line)
      return value && typeof value === 'object' ? [value] : []
    } catch { return [] }
  })
}

export function readEmotionLedger(file) { return parseLedger(file) }
export function reconcileEmotionLedger(emotionFile, outcomesFile) {
  const ledger = parseLedger(emotionFile)
  const activeLedger = ledger.filter((entry) => entry?.type !== 'reset' && entry?.outcome !== 'reset' && entry?.id)
  let outcomes = []
  if (existsSync(outcomesFile)) {
    try {
      const parsed = JSON.parse(readFileSync(outcomesFile, 'utf8'))
      outcomes = Array.isArray(parsed?.outcomes) ? parsed.outcomes.filter((entry) => entry?.id) : []
    } catch {}
  }
  const ledgerById = new Map(activeLedger.map((entry) => [String(entry.id), entry]))
  const outcomesById = new Map(outcomes.map((entry) => [String(entry.id), entry]))
  const missingInEmotion = outcomes.filter((entry) => !ledgerById.has(String(entry.id))).map((entry) => String(entry.id))
  const missingInOutcomes = activeLedger.filter((entry) => !outcomesById.has(String(entry.id))).map((entry) => String(entry.id))
  const mismatched = []
  for (const outcome of outcomes) {
    const ledgerEntry = ledgerById.get(String(outcome.id))
    if (!ledgerEntry) continue
    const fields = []
    if (String(ledgerEntry.outcome ?? '') !== String(outcome.outcome ?? '')) fields.push('outcome')
    if (Number(ledgerEntry.gap ?? 0) !== Number(outcome.gap ?? 0)) fields.push('gap')
    if (Boolean(ledgerEntry.wantAgain) !== Boolean(outcome.wantAgain)) fields.push('wantAgain')
    if (String(ledgerEntry.evidence ?? '') !== String(outcome.evidence ?? '')) fields.push('evidence')
    const ledgerAt = String(ledgerEntry.at ?? '')
    const outcomeAt = String(outcome.createdAt ?? outcome.at ?? '')
    if (ledgerAt !== outcomeAt) fields.push('time')
    if (fields.length) mismatched.push({ id: String(outcome.id), fields })
  }
  return {
    consistent: missingInEmotion.length === 0 && missingInOutcomes.length === 0 && mismatched.length === 0,
    ledgerCount: activeLedger.length,
    outcomeCount: outcomes.length,
    ignoredLedgerEntries: ledger.length - activeLedger.length,
    missingInEmotion,
    missingInOutcomes,
    mismatched,
  }
}


export function appendEmotion(file, entry = {}, at = Date.now()) {
  const date = asDate(entry.at ?? entry.createdAt ?? at)
  const outcome = String(entry.outcome ?? 'unknown')
  const normalized = {
    id: entry.id ?? randomUUID(),
    at: date.toISOString(),
    outcome,
    gap: clamp(Number.isFinite(Number(entry.gap)) ? Number(entry.gap) : 0, 0, 1),
    wantAgain: Boolean(entry.wantAgain),
    evidence: entry.evidence ?? null,
  }
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, JSON.stringify({ ...entry, ...normalized }) + '\n', 'utf8')
  return normalized
}

function score(entry) {
  const outcome = entry.outcome === 'success' ? 1 : entry.outcome === 'partial' ? 0.25 : entry.outcome === 'failure' ? -1 : entry.outcome === 'aborted' ? -0.5 : 0
  return clamp(outcome - Number(entry.gap || 0) * 0.25 + (entry.wantAgain ? 0.1 : 0), -1, 1)
}

export function deriveEmotionState(file, options = {}) {
  const entries = parseLedger(file)
  const resetIndex = entries.reduce((index, entry, current) => entry?.type === 'reset' || entry?.outcome === 'reset' ? current : index, -1)
  const currentEpoch = resetIndex >= 0 ? entries.slice(resetIndex + 1) : entries
  const selected = options.since ? currentEpoch.filter((entry) => Date.parse(entry.at) >= Date.parse(options.since)) : currentEpoch
  if (!selected.length) return { tone: 'plain', valence: 0, arousal: 0, count: 0 }
  const values = selected.map(score)
  const valence = values.reduce((sum, value) => sum + value, 0) / values.length
  const arousal = values.reduce((sum, value) => sum + Math.abs(value), 0) / values.length
  const tone = valence > 0.2 ? 'positive' : valence < -0.2 ? 'negative' : 'plain'
  return { tone, valence, arousal, count: selected.length }
}

export function resetEmotionState(file, at = Date.now()) {
  return appendEmotion(file, { type: 'reset', outcome: 'reset', gap: 0, wantAgain: false }, at)
}

export const emotionState = deriveEmotionState
export const emotionLedger = readEmotionLedger
