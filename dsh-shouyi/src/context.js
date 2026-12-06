const HAN = /\p{Script=Han}/u

const POLICIES = Object.freeze({
  low: Object.freeze({ name: 'aggressive', defaultTokenBudget: 512, maxItems: 8, maxItemTokens: 96, lossy: true, maxModelCalls: 5, validation: 'none', cache: 'required' }),
  medium: Object.freeze({ name: 'balanced', defaultTokenBudget: 1536, maxItems: 16, maxItemTokens: 256, lossy: true, maxModelCalls: 7, validation: 'basic', cache: 'preferred' }),
  high: Object.freeze({ name: 'quality', defaultTokenBudget: 4096, maxItems: 64, maxItemTokens: Infinity, lossy: false, maxModelCalls: 9, validation: 'full', cache: 'optional' }),
  extreme: Object.freeze({ name: 'exhaustive', defaultTokenBudget: 8192, maxItems: 128, maxItemTokens: Infinity, lossy: false, maxModelCalls: 10, validation: 'full-plus', cache: 'bypass' })
})

export function contextPolicy(level = 'medium') { return POLICIES[level] ?? POLICIES.medium }

export function estimateTokens(value) {
  const text = String(value ?? '')
  if (!text) return 0
  let han = 0
  for (const char of text) if (HAN.test(char)) han += 1
  const latin = text.length - han
  return han + Math.ceil(latin / 4)
}

function terms(query) { return String(query ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [] }
function relevance(text, queryTerms) { return queryTerms.reduce((score, term) => score + (text.toLowerCase().includes(term) ? 1 : 0), 0) }
function normalize(value) { return String(value ?? '').replace(/\s+/g, ' ').trim() }

function clipText(value, maxChars) {
  const text = normalize(value)
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text
}

function dateLabel(value) {
  const time = Date.parse(value ?? '')
  return Number.isFinite(time) ? new Date(time).toISOString().slice(5, 10) : ''
}

function durableScore(item) {
  return [Number(item.importance ?? 0), Number(item.salience ?? 0), Number(item.confidence ?? 0.5)]
}

function compareDurable(a, b) {
  const aScore = durableScore(a); const bScore = durableScore(b)
  for (let index = 0; index < aScore.length; index += 1) {
    if (bScore[index] !== aScore[index]) return bScore[index] - aScore[index]
  }
  return (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0) || String(a.key ?? '').localeCompare(String(b.key ?? ''))
}

function renderPromptBlock(title, lines, budget) {
  if (!lines.length || budget <= title.length) return { text: '', skipped: lines.length }
  let block = title
  let skipped = 0
  for (const line of lines) {
    const prefix = `${block}\n- `
    const remaining = budget - prefix.length
    if (remaining <= 0) { skipped += 1; continue }
    if (line.length > remaining) { skipped += 1; continue }
    block = prefix + line
  }
  if (skipped > 0) {
    const footer = `\n- （另有 ${skipped} 条更早对话因预算跳过）`
    if (block.length + footer.length <= budget) block += footer
  }
  return { text: block, skipped }
}

export function formatMemoryForPrompt(input = {}, options = {}) {
  const maxChars = Math.min(1400, Math.max(0, Math.floor(Number(options.maxChars ?? 1400))))
  const recentMaxChars = Math.min(1200, Math.max(0, Math.floor(Number(options.recentMaxChars ?? 1200))))
  const durableMaxChars = Math.min(200, Math.max(0, Math.floor(Number(options.durableMaxChars ?? 200))))
  const durableItemMaxChars = Math.min(60, Math.max(1, Math.floor(Number(options.durableItemMaxChars ?? 60))))
  if (maxChars <= 0) return ''
  const recentRounds = Array.isArray(input.recentRounds)
    ? input.recentRounds
    : (Array.isArray(input.recent) ? [...input.recent].sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0) || String(a.eventId ?? '').localeCompare(String(b.eventId ?? ''))).map((item) => ({ user: item, assistant: [] })) : [])
  const recent = recentRounds.map((round) => {
    const user = round?.user
    const userText = normalize(user?.body ?? user?.text)
    if (!userText) return ''
    const userLine = `${dateLabel(user.createdAt)} 用户：${userText}`.trim()
    const assistantLines = (Array.isArray(round.assistant) ? round.assistant : [])
      .map((item) => normalize(item?.body ?? item?.text))
      .filter(Boolean)
      .map((text) => `守一：${text}`)
    return [userLine, ...assistantLines].join('\n- ')
  }).filter(Boolean)
  const durable = Array.isArray(input.durable) ? [...input.durable]
    .map((item) => ({ ...item, value: normalize(item?.value) }))
    .filter((item) => item.value)
    .sort(compareDurable)
    .map((item) => clipText(item.value, durableItemMaxChars))
    : []
  const marker = options.marker === false ? '' : '【shouyi 记忆·'
  const sections = []
  if (recent.length) sections.push({ title: marker ? `${marker}最近】` : '最近', lines: recent })
  if (durable.length) sections.push({ title: marker ? `${marker}沉淀】` : '沉淀', lines: durable })
  if (!sections.length) return ''
  const separatorChars = Math.max(0, (sections.length - 1) * 2)
  const budgets = sections.length === 1
    ? [sections[0].title.includes('最近') ? Math.min(recentMaxChars, maxChars) : Math.min(durableMaxChars, maxChars)]
    : [Math.min(recentMaxChars, maxChars - separatorChars), Math.min(durableMaxChars, Math.max(0, maxChars - separatorChars - Math.min(recentMaxChars, maxChars - separatorChars)))]
  const blocks = sections.map((section, index) => renderPromptBlock(section.title, section.lines, budgets[index]).text).filter(Boolean)
  return blocks.join('\n\n').slice(0, maxChars)
}

export function buildContextPack(input = {}) {
  const policy = contextPolicy(input.energyLevel)
  const requestedBudget = Number(input.tokenBudget)
  const tokenBudget = Math.max(0, Math.floor(Number.isFinite(requestedBudget) && requestedBudget > 0 ? requestedBudget : policy.defaultTokenBudget))
  const requestedItems = Number(input.maxItems)
  const maxItems = Math.max(0, Math.floor(Number.isFinite(requestedItems) && requestedItems > 0 ? requestedItems : policy.maxItems))
  const queryTerms = terms(input.query)
  const candidates = []
  for (const memory of Array.isArray(input.memories) ? input.memories : []) {
    const text = normalize(`${memory.key ?? ''}: ${memory.value ?? ''}`)
    if (!text) continue
    const hit = relevance(text, queryTerms)
    candidates.push({ kind: 'memory', id: String(memory.key ?? memory.source ?? text), text: policy.maxItemTokens === Infinity ? text : text.slice(0, policy.maxItemTokens * 4), source: memory.source ?? memory.key ?? 'active-memory', score: hit * 100 + Number(memory.importance ?? 0) * 10 + Number(memory.confidence ?? 0.5) })
  }
  for (const message of Array.isArray(input.messages) ? input.messages : []) {
    const text = normalize(message.body ?? message.text ?? message.content)
    if (!text) continue
    const hit = relevance(text, queryTerms)
    const recency = message.createdAt ? Date.parse(message.createdAt) / 1e13 : 0
    candidates.push({ kind: 'message', id: String(message.eventId ?? message.id ?? text), text: policy.maxItemTokens === Infinity ? text : text.slice(0, policy.maxItemTokens * 4), source: message.source ?? message.eventId ?? 'recent-message', score: hit * 100 + recency })
  }
  candidates.sort((a, b) => b.score - a.score || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
  const seen = new Set(); const items = []; let estimatedTokens = 0; let omitted = 0
  for (const candidate of candidates) {
    const key = candidate.text.toLowerCase()
    if (seen.has(key) || items.length >= maxItems) { omitted += 1; continue }
    const itemTokens = estimateTokens(candidate.text)
    if (estimatedTokens + itemTokens > tokenBudget) { omitted += 1; continue }
    seen.add(key); estimatedTokens += itemTokens
    items.push({ ...candidate, estimatedTokens: itemTokens })
  }
  return { version: 1, query: String(input.query ?? ''), energyLevel: input.energyLevel ?? 'medium', strategy: policy.name, lossy: policy.lossy, tokenBudget, estimatedTokens, items, omitted, sources: items.map((item) => item.source) }
}

export function buildMemoryInjection(memories = [], query = '', tokenBudget = 500) {
  const pack = buildContextPack({ memories, query, energyLevel: 'low', tokenBudget: Math.min(500, Math.max(1, Number(tokenBudget) || 500)), maxItems: 20 })
  return { ...pack, injection: true, audit: { reason: query ? 'query relevance plus confidence' : 'confidence and recency', tokenLimit: pack.tokenBudget, selected: pack.items.map((item) => ({ id: item.id, source: item.source, estimatedTokens: item.estimatedTokens })) } }
}
