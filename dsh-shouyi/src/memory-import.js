import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { loadActive, putActive } from './active.js'

function stableKey(file, key) { return `import:${createHash('sha256').update(`${resolve(file)}\0${key}`).digest('hex').slice(0, 24)}` }
function parseFile(file) {
  const text = readFileSync(file, 'utf8')
  if (file.toLowerCase().endsWith('.jsonl')) return text.split(/\r?\n/).filter(Boolean).map((line, i) => ({ ...JSON.parse(line), _key: JSON.parse(line).key ?? i }))
  if (file.toLowerCase().endsWith('.json')) { const value = JSON.parse(text); return (Array.isArray(value) ? value : value.items ?? Object.entries(value).map(([key, value]) => ({ key, value }))).map((x, i) => ({ ...x, _key: x.key ?? i })) }
  return text.split(/\r?\n\s*\r?\n/).map((value, i) => value.trim()).filter((value) => value && !/^<!--.*-->$/.test(value) && !/^#{1,6}\s+[^\n]+$/.test(value)).map((value, i) => ({ value, _key: i }))
}
export function importMemorySources(activeFile, sources, reportFile) {
  const data = loadActive(activeFile); const seen = new Set(data.items.map((x) => x.importKey).filter(Boolean)); const seenValues = new Set(data.items.map((x) => x.value.trim())); const report = { startedAt: new Date().toISOString(), sources: [], imported: 0, skipped: 0, errors: [] }
  for (const source of sources ?? []) {
    const entry = { file: source.file, imported: 0, skipped: 0, errors: [] }; report.sources.push(entry)
    if (!existsSync(source.file)) { entry.skipped++; entry.reason = 'missing'; report.skipped++; continue }
    let rows; try { rows = parseFile(source.file) } catch (error) { entry.errors.push(error.message); report.errors.push({ file: source.file, error: error.message }); continue }
    for (const row of rows) {
      const originalKey = String(row._key ?? '').trim(); const importKey = stableKey(source.file, originalKey)
      const value = String(row.value ?? '').trim(); if (!value || /^---+$/.test(value) || /^#{1,6}\s/.test(value) || /（测试）|\(测试\)/.test(value) || /^(怎么用|照着这个例子)/.test(value) || seen.has(importKey) || seenValues.has(value)) { entry.skipped++; report.skipped++; continue }
      try { putActive(activeFile, { key: importKey, value, kind: source.kind ?? 'experience', confidence: 0.6, source: `${source.file}#${originalKey}`, importedAt: row.createdAt ?? 'unknown', importKey }); seen.add(importKey); seenValues.add(value); entry.imported++; report.imported++ } catch (error) { entry.errors.push(error.message); report.errors.push({ file: source.file, key: originalKey, error: error.message }) }
    }
  }
  report.finishedAt = new Date().toISOString(); if (reportFile) { mkdirSync(dirname(reportFile), { recursive: true }); writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n', 'utf8') }
  return report
}
