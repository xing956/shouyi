import { join } from 'node:path'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, appendFileSync, statSync } from 'node:fs'
import { openArchive, appendMessage, searchMessages, listRecentRounds, archiveHealth } from './src/archive.js'
import { putActive, listActive, activeHealth, recallMemory, decayMemory, loadActive } from './src/active.js'
import { inspectModules } from './src/modules.js'
import { readPolicy, writePolicy } from './src/policy.js'
import { chooseActivity, startActivity, finishActivity, setEnergyLevel } from './src/life.js'
import { createBudget, reserveBudget, settleBudget, levelConfig, setBudgetLevel, loadBudget, saveBudget, recordReimbursement, budgetSummary } from './src/budget.js'
import { loadIdentity, bindSession, updateIdentity } from './src/identity.js'
import { createConnectors, registerConnector, setConnectorEnabled, canSend } from './src/connectors.js'
import { checkAction, verifyAction } from './src/computer.js'
import { loadLife, saveLife, recordLearning } from './src/learning.js'
import { observeVideo } from './src/vision.js'
import { createLocalVideoRunner } from './src/video-runner.js'
import { executeAction } from './src/computer-executor.js'
import { startConsole } from './src/console.js'
import { createAgentDesktopRunner } from './src/desktop-runner.js'
import { autonomyTick, executePlannedActivity } from './src/autonomy.js'
import { readFeatures, setFeature } from './src/features.js'
import { executeBrowserTask, createCdpBrowserRunner } from './src/browser-runner.js'
import { buildContextPack, buildMemoryInjection, formatMemoryForPrompt, contextPolicy } from './src/context.js'
import { searchWorkspace, reconWorkspace } from './src/workspace-context.js'
import { selectSkills, optimizeContext, discoverSkills } from './src/skill-router.js'
import { importMemorySources } from './src/memory-import.js'
import { bufferMemory, listPending, reviewMemory } from './src/memory-buffer.js'
import { recordOutcome, expression } from './src/outcomes.js'
import { discoverLegacySources } from './src/legacy-sources.js'
import { createBrainMemory } from './src/brain/brain-memory.js'
import { createHandAction } from './src/brain/hand-action.js'
import { createHeartbeat } from './src/brain/heartbeat.js'
import { appendEmotion } from './src/brain/emotion.js'

export const name = 'dsh-shouyi'
export const inject = ['tools']
const lifeState = { paused: false, energy: 'medium', interests: [], recent: [] }
const budgetState = createBudget({ monthlyTokens: 100000, level: 'medium' })
const defaultIdentityPath = join(homedir(), '.dsh', 'shouyi', 'identity.json')
const lifePath = join(homedir(), '.dsh', 'shouyi', 'life.json')
const persistentLife = loadLife(lifePath)
const connectors = createConnectors(); registerConnector(connectors, { id: 'qq', capabilities: ['receive', 'send'] }); registerConnector(connectors, { id: 'wechat', capabilities: ['receive', 'send'] })
const defaults = { enabled: false, archivePath: join(homedir(), '.dsh', 'shouyi', 'archive.sqlite'), activePath: join(homedir(), '.dsh', 'shouyi', 'active-memory.json'), archive: true, activeMemory: true, profilePath: join(homedir(), '.dsh', 'profiles', 'desktop'), policyPath: join(homedir(), '.dsh', 'shouyi', 'policy.json'), featurePath: join(homedir(), '.dsh', 'shouyi', 'features.json'), budgetPath: join(homedir(), '.dsh', 'shouyi', 'budget.json'), integrationPath: 'C:/Users/29377/Documents/deepseek-harness/default-workspace/shouyi/dsh-shouyi/integration.json', videoBinary: 'ffmpeg', desktopBinary: 'C:\\Users\\29377\\tools\\agent-desktop\\agent-desktop.exe', browserCdpUrl: 'http://127.0.0.1:9334', consolePort: 0 }
// 2026-12-05：output.schema.type 必须是 JSON Schema 标准类型
// （object/array/string/number/integer/boolean/null），'json' 会被
// assertSupportedJsonSchema 直接拒掉，报 unsupported JSON schema。
// 2026-12-05 修正：output 必须保留调用方声明的 schema 类型。
// 之前写死成 { type:'object' }，导致声明为 array 的工具（archive_search /
// memory_recall / memory_list / workspace_search / skill_select / modules /
// memory_pending / memory_pending）返回数组时校验失败：
//   tool "shouyi_memory_recall" returned invalid output: "value" must be an object
// DSH 允许的 type 白名单：object/array/string/number/integer/boolean/null
const output = (schema) => ({
  schema: schema && typeof schema === 'object' && schema.type ? schema : { type: 'object' },
  render(_args, value) { return [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
})

// 2026-12-04：DSH 的 defineTool 期望 parameters 是「字段名 → 字段定义」的扁平映射，
// 不是 JSON Schema 的 { type:'object', properties:{...} }。
// 传标准 JSON Schema 会让宿主把键名 type 当成字段名、把值 'object' 当成字段定义，
// 再对 'object'.type（undefined）取 .indexOf，直接抛错。
// 这里把标准 JSON Schema 转成 DSH 要的扁平结构，并递归补齐值 schema。
function normalizeDshValueSpec(spec, key) {
  const entry = spec && typeof spec === 'object' && !Array.isArray(spec) ? { ...spec } : {}
  if (typeof entry.type !== 'string' || entry.type === '') entry.type = 'json'
  if (typeof entry.description !== 'string' || entry.description === '') {
    entry.description = `${key}（${entry.type}）`
  }
  if (entry.type === 'object') {
    if (entry.properties && typeof entry.properties === 'object' && !Array.isArray(entry.properties)) {
      const nestedRequired = Array.isArray(entry.required) ? entry.required : []
      entry.properties = toDshParameters({ type: 'object', properties: entry.properties, required: nestedRequired })
      if (Array.isArray(entry.required)) delete entry.required
    }
    if (entry.additionalProperties === undefined) entry.additionalProperties = true
  }
  if (entry.type === 'array' && entry.items) {
    entry.items = normalizeDshValueSpec(entry.items, `${key}[]`)
  }
  return entry
}

export function toDshParameters(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return {}
  const isObjectSchema = schema.type === 'object' && schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
  const source = isObjectSchema ? schema.properties : schema
  const required = new Set(isObjectSchema && Array.isArray(schema.required) ? schema.required : [])
  const flat = {}
  for (const [key, spec] of Object.entries(source)) {
    const entry = normalizeDshValueSpec(spec, key)
    if (required.has(key)) entry.required = true
    flat[key] = entry
  }
  return flat
}

export function apply(ctx, rawConfig = {}) {
  // 2026-12-03 诊断：把真实堆栈写到文件，别再靠猜。
  const crashPath = rawConfig.crashPath ?? join(homedir(), '.dsh', 'shouyi', 'crash.log')
  const dumpCrash = (where, error) => {
    try {
      mkdirSync(join(crashPath, '..'), { recursive: true })
      const text = [
        `===== ${new Date().toISOString()} @ ${where} =====`,
        `message: ${error && error.message}`,
        `stack:\n${error && error.stack}`,
        '',
      ].join('\n')
      writeFileSync(crashPath, text, { flag: 'a' })
    } catch {}
  }
  try {
    return applyInner(ctx, rawConfig, dumpCrash)
  } catch (error) {
    dumpCrash('apply', error)
    throw error
  }
}

function applyInner(ctx, rawConfig, dumpCrash) {
  const config = { ...defaults, ...rawConfig }
  const statusPath = config.statusPath
  const writeStatus = (value) => { if (!statusPath) return; try { mkdirSync(join(statusPath, '..'), { recursive: true }); const tmp = statusPath + '.tmp-' + process.pid; writeFileSync(tmp, JSON.stringify({ name, loadedAt: new Date().toISOString(), enabled: Boolean(config.enabled), ...value }, null, 2) + '\n'); renameSync(tmp, statusPath) } catch {} }
  writeStatus({ phase: 'apply-start', registeredTools: 0 })
  const autonomyPath = config.autonomyPath ?? join(homedir(), '.dsh', 'shouyi', 'autonomy.json')
  try { Object.assign(lifeState, JSON.parse(readFileSync(autonomyPath, 'utf8'))) } catch {}
  const persistAutonomy = () => { mkdirSync(join(autonomyPath, '..'), { recursive: true }); const tmp = `${autonomyPath}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify({ paused: lifeState.paused, energy: lifeState.energy, recent: lifeState.recent.slice(0, 20), autonomy: lifeState.autonomy }, null, 2) + '\n'); renameSync(tmp, autonomyPath) }
  if (!config.enabled) return
  const db = openArchive(config.archivePath)
  const identityPath = config.identityPath ?? defaultIdentityPath
  const identity = loadIdentity(identityPath)
  if (!existsSync(identityPath)) updateIdentity(identityPath, identity)
  const videoRunner = createLocalVideoRunner({ binary: config.videoBinary })
  const desktopRunner = config.desktopRunner ?? createAgentDesktopRunner({ executable: config.desktopBinary })
  const features = readFeatures(config.featurePath)
  Object.assign(budgetState, loadBudget(config.budgetPath, { monthlyTokens: 100000, level: 'medium' }))
  const persistBudget = () => saveBudget(config.budgetPath, budgetState)
  let browserRunner = config.browserRunner
  if (!browserRunner) { try { const req = createRequire(join(config.profilePath, 'package.json')); browserRunner = createCdpBrowserRunner({ endpoint: config.browserCdpUrl, playwright: req('playwright-core') }) } catch (error) { ctx.logger?.warn?.(`[dsh-shouyi] browser adapter unavailable: ${error.message}`) } }
  const featureGuard = (name) => { if (features[name] === false) throw new Error(`feature disabled: ${name}`) }
  const consoleServers = []
  const contextStats = { builds: 0, estimatedTokens: 0, lastBuildAt: null }
  const emotionPath = config.emotionPath ?? join(homedir(), '.dsh', 'shouyi', 'emotion-ledger.jsonl')
  const brainMemory = createBrainMemory({
    activePath: config.activePath,
    archivePath: config.archivePath,
    backupPath: config.backupPath ?? join(homedir(), '.dsh', 'shouyi', 'brain-backup.json'),
    personaPath: config.personaPath ?? join(homedir(), '.dsh', 'soul-md', 'persona.md'),
    emotionPath,
  })
  const outcomePath = config.outcomePath ?? join(homedir(), '.dsh', 'shouyi', 'outcomes.json')
  const handAction = createHandAction({
    desktopRunner,
    browserRunner,
    videoRunner,
    getPolicy: () => readPolicy(config.policyPath),
    recordOutcome: (entry) => {
      const timestamp = entry.createdAt ?? entry.at ?? new Date().toISOString()
      const normalized = { ...entry, id: entry.id ?? entry.actionId, at: timestamp, createdAt: timestamp }
      recordOutcome(outcomePath, normalized)
      appendEmotion(emotionPath, normalized)
    },
  })
  const heartbeatLedgerPath = config.heartbeatLedgerPath ?? join(homedir(), '.dsh', 'shouyi', 'heartbeat.jsonl')
  const recordHeartbeat = (entry) => {
    mkdirSync(join(heartbeatLedgerPath, '..'), { recursive: true })
    appendFileSync(heartbeatLedgerPath, JSON.stringify(entry) + '\n', 'utf8')
  }
  const heartbeat = createHeartbeat({
    enabled: config.heartbeatEnabled === true,
    paused: config.heartbeatEnabled !== true,
    intervalMs: config.heartbeatIntervalMs,
    timeoutMs: config.heartbeatTimeoutMs,
    cooldownMs: config.heartbeatCooldownMs,
    maxPositivePerDay: config.heartbeatMaxPositivePerDay,
    quietHours: config.heartbeatQuietHours,
    model: config.heartbeatModel,
    recordLedger: recordHeartbeat,
    collectSignals: config.heartbeatSignals,
    wake: config.wakeBrain,
  })
  let durableCache = { signature: null, items: [] }
  let sparseArchiveWarning = false
  const readDurableMemory = () => {
    let signature = 'missing'
    try {
      const stat = statSync(config.activePath)
      signature = `${stat.mtimeMs}:${stat.size}`
    } catch {}
    if (durableCache.signature === signature) return durableCache.items
    const items = loadActive(config.activePath).items
    durableCache = { signature, items }
    return items
  }
  const recentQueryOptions = {
    limitRounds: 20,
    maxUserChars: 200,
    maxAssistantChars: 200,
    onSparse: ({ requested, returned }) => {
      if (sparseArchiveWarning) return
      sparseArchiveWarning = true
      ctx.logger?.warn?.(`[dsh-shouyi] recent archive memory sparse: requested=${requested}, returned=${returned}`)
    },
  }
  const promptFibers = new Map()
  const disposePrompt = (agent) => {
    const fiber = promptFibers.get(agent)
    promptFibers.delete(agent)
    try { fiber?.dispose?.() } catch (error) { dumpCrash('prompt.dispose', error) }
  }
  const installPrompt = (agent) => {
    if (!agent || promptFibers.has(agent) || typeof agent.ctx?.inject !== 'function') return
    let fiber
    try {
      fiber = agent.ctx.inject(['systemPrompt'], (scope) => {
        const systemPrompt = scope.systemPrompt
        if (!systemPrompt || typeof systemPrompt.section !== 'function') {
          scope.logger?.warn?.('[dsh-shouyi] systemPrompt 服务不可用，记忆段未注入。')
          return
        }
        const register = () => systemPrompt.section({
          name: 'shouyi:memory',
          order: 100,
          interpolate: false,
          text: () => {
            try {
              if (features.context === false) return ''
              const recent = config.archive !== false && features.archive !== false
                ? listRecentRounds(db, recentQueryOptions)
                : []
              const durable = config.activeMemory !== false && features.memory !== false
                ? readDurableMemory()
                : []
              return formatMemoryForPrompt({ recentRounds: recent, durable }, { recentMaxChars: 1200, durableMaxChars: 200, durableItemMaxChars: 60, maxChars: 1400 })
            } catch (error) {
              dumpCrash('systemPrompt.text', error)
              return ''
            }
          },
        })
        if (typeof scope.effect === 'function') scope.effect(register, 'dsh-shouyi: memory section')
        else register()
      })
    } catch (error) {
      dumpCrash('prompt.inject', error)
      ctx.logger?.warn?.(`[dsh-shouyi] prompt injection unavailable: ${error.message}`)
      return
    }
    promptFibers.set(agent, fiber)
  }
  const installPrompts = () => {
    const archiveAvailable = config.archive !== false && features.archive !== false
    const durableAvailable = config.activeMemory !== false && features.memory !== false
    if (features.context === false || (!archiveAvailable && !durableAvailable)) return
    if (typeof ctx.inject !== 'function') {
      ctx.logger?.warn?.('[dsh-shouyi] agents service unavailable, memory section not injected')
      return
    }
    try {
      ctx.inject(['agents'], (scope) => {
        const agents = scope.agents
        if (!agents || typeof agents.list !== 'function') {
          scope.logger?.warn?.('[dsh-shouyi] agents service unavailable, memory section not injected')
          return
        }
        for (const agent of agents.list()) installPrompt(agent)
        const created = typeof ctx.on === 'function' ? ctx.on('agent/created', ({ agent }) => installPrompt(agent)) : null
        const disposed = typeof ctx.on === 'function' ? ctx.on('agent/disposed', ({ agent }) => disposePrompt(agent)) : null
        if (typeof scope.effect === 'function') scope.effect(() => () => {
          try { created?.() } catch (error) { dumpCrash('prompt.created-dispose', error) }
          try { disposed?.() } catch (error) { dumpCrash('prompt.disposed-dispose', error) }
          for (const agent of promptFibers.keys()) disposePrompt(agent)
        }, 'dsh-shouyi: memory prompt lifecycle')
      })
    } catch (error) {
      dumpCrash('prompt.agents-inject', error)
      ctx.logger?.warn?.(`[dsh-shouyi] agent prompt injection unavailable: ${error.message}`)
    }
  }
  installPrompts()
  let closed = false
  const close = () => { if (closed) return; closed = true; db.close() }
  if (typeof ctx.effect === 'function') ctx.effect(() => close)
  if (typeof ctx.on === 'function') {
    ctx.on('session/event', (session, event) => {
      bindSession(identity, session?.id ?? session?.header?.id ?? 'live'); updateIdentity(identityPath, identity)
      const type = String(event?.type ?? '')
      if (!/^(user|assistant|tool)\/(message|result)$/.test(type)) return
      const data = event?.data ?? {}
      const message = data.message ?? data
      const content = message.content ?? message.text ?? message.body
      const body = content
      if (!config.archive || body == null || body === '' || (Array.isArray(body) && body.length === 0) || features.archive === false) return
      try { const rawTime = event?.time; const timeMs = typeof rawTime === 'number' ? rawTime : (typeof rawTime === 'string' ? Date.parse(rawTime) : NaN); appendMessage(db, { eventId: `${session?.id ?? 'live'}:${event?.seq ?? event?.time ?? Date.now()}`, sessionId: session?.id ?? session?.header?.id ?? 'live', role: type.split('/')[0], body, createdAt: Number.isFinite(timeMs) ? new Date(timeMs).toISOString() : undefined }) } catch (error) { ctx.logger?.warn?.(`[dsh-shouyi] archive event failed: ${error.message}`) }
    }, { global: true })
  }
  if (typeof ctx.on === 'function') {
    const autonomous = () => { try { lifeState.paused = readPolicy(config.policyPath).paused; if (features.life !== false) autonomyTick(lifeState) } catch (error) { ctx.logger?.warn?.(`[dsh-shouyi] autonomy tick failed: ${error.message}`) } }
    ctx.on('heartbeat', autonomous, { global: true }); ctx.on('session/idle', autonomous, { global: true })
  }
  // inject 已声明 tools，服务直接挂在 ctx.tools 上；ctx.get('tools') 仅作兜底。
  // 2026-12-03：原来只走 ctx.get('tools')，拿不到就静默 return，导致 0 工具注册且不报错。
  const tools = ctx.tools
    ?? (typeof ctx.get === 'function' ? ctx.get('tools') : null)
  if (!tools || typeof tools.register !== 'function') { ctx.logger?.warn?.('[dsh-shouyi] tools service unavailable'); return }
  const defs = [
    { name: 'shouyi_memory_import', description: 'Import legacy memory sources idempotently into active memory.', parameters: { type: 'object', properties: { sources: { type: 'array' }, reportFile: { type: 'string' } }, required: ['sources'] }, output: output({ type: 'object' }), execute: (input) => importMemorySources(config.activePath, input.sources, input.reportFile) },
    { name: 'shouyi_memory_sources', description: 'List confirmed and unresolved legacy memory sources without guessing paths.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), execute: () => discoverLegacySources('C:/Users/29377/Documents/deepseek-harness/default-workspace/shouyi') },
    { name: 'shouyi_budget_reserve', description: 'Reserve from the shared quota and classify the expense as living or work.', parameters: { type: 'object', properties: { tokens: { type: 'number' }, category: { type: 'string', enum: ['living', 'work'] }, note: { type: 'string' } }, required: ['tokens'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('budget'); const result = reserveBudget(budgetState, input); persistBudget(); return result } },
    { name: 'shouyi_budget_settle', description: 'Settle actual token usage after an operation.', parameters: { type: 'object', properties: { id: { type: 'number' }, tokens: { type: 'number' } }, required: ['id', 'tokens'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('budget'); const result = settleBudget(budgetState, input, input); persistBudget(); return result } },
    { name: 'shouyi_budget_reimburse', description: 'Record reimbursement for living or work spending without changing the shared quota total.', parameters: { type: 'object', properties: { category: { type: 'string', enum: ['living', 'work'] }, tokens: { type: 'number' }, note: { type: 'string' } }, required: ['tokens'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('budget'); const result = recordReimbursement(budgetState, input); persistBudget(); return result } },
    { name: 'shouyi_budget_summary', description: 'Show one shared quota split into living and work gross, reimbursed, net, and reserved amounts.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), isConcurrencySafe: () => true, execute: () => { featureGuard('budget'); return budgetSummary(budgetState) } },
    { name: 'shouyi_budget_pricing', description: 'Set or inspect the CNY budget and model token prices; unknown prices remain unknown.', parameters: { type: 'object', properties: { monthlyCents: { type: 'number' }, inputCentsPerMillion: { type: 'number' }, outputCentsPerMillion: { type: 'number' }, source: { type: 'string' } } }, output: output({ type: 'object' }), execute: (input) => { featureGuard('budget'); if (Number.isFinite(Number(input?.monthlyCents))) budgetState.monthlyCents = Math.max(0, Math.floor(Number(input.monthlyCents))); if (Number.isFinite(Number(input?.inputCentsPerMillion)) && Number.isFinite(Number(input?.outputCentsPerMillion))) budgetState.price = { inputCentsPerMillion: Number(input.inputCentsPerMillion), outputCentsPerMillion: Number(input.outputCentsPerMillion), source: String(input.source ?? 'unknown') }; persistBudget(); return { monthlyCents: budgetState.monthlyCents, pricing: budgetState.price ?? 'unknown' } } },
    { name: 'shouyi_energy_level', description: 'Read the current energy-level model limits.', parameters: { type: 'object', properties: { level: { type: 'string' } } }, output: output({ type: 'object' }), execute: (input) => { featureGuard('budget'); if (input?.level) { setBudgetLevel(budgetState, input.level); setEnergyLevel(lifeState, budgetState.level); persistBudget() }; return { level: budgetState.level, config: levelConfig(budgetState.level) } } },
    { name: 'shouyi_life_choose', description: 'Choose one bounded autonomous activity from current interests and energy level.', parameters: { type: 'object', properties: { interests: { type: 'array' }, energy: { type: 'string' } } }, output: output({ type: 'object' }), execute: (input) => { featureGuard('life'); lifeState.interests = Array.isArray(input?.interests) ? input.interests : lifeState.interests; if (input?.energy) setEnergyLevel(lifeState, input.energy); return chooseActivity(lifeState) } },
    { name: 'shouyi_life_finish', description: 'Record the result of a bounded activity.', parameters: { type: 'object', properties: { activity: { type: 'object' }, ok: { type: 'boolean' }, result: {} }, required: ['activity', 'ok'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('life'); return finishActivity(lifeState, input.activity, { ok: input.ok, value: input.result }) } },
    { name: 'shouyi_outcome_record', description: 'Record an observable action outcome without assigning an emotion label.', parameters: { type: 'object', properties: { outcome: { type: 'string', enum: ['success', 'partial', 'failure', 'aborted'] }, gap: { type: 'number' }, wantAgain: { type: 'boolean' }, evidence: { type: 'string' } }, required: ['outcome'] }, output: output({ type: 'object' }), execute: (input) => recordOutcome(outcomePath, input) },
    { name: 'shouyi_outcome_expression', description: 'Derive expression guidance from recent outcome records.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), execute: () => expression(outcomePath) },
    { name: 'shouyi_autonomy_tick', description: 'Run one bounded autonomous-life tick; idle periods produce waiting or rest instead of a timer storm.', parameters: { type: 'object', properties: { now: { type: 'number' }, intervalMs: { type: 'number' } } }, output: output({ type: 'object' }), execute: (input) => { featureGuard('life'); const result = autonomyTick(lifeState, input?.now ?? Date.now(), { intervalMs: input?.intervalMs }); persistAutonomy(); return result } },
    { name: 'shouyi_autonomy_execute_local', description: 'Execute one planned activity through a local read-only callback supplied by the host.', parameters: { type: 'object', properties: { activity: { type: 'object' } }, required: ['activity'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('life'); const result = executePlannedActivity(lifeState, input.activity, () => ({ action: 'local-read', topic: input.activity.topic })); persistAutonomy(); return result } },
    { name: 'shouyi_learning_record', description: 'Record a sourced learning result in the persistent life ledger.', parameters: { type: 'object', properties: { lesson: { type: 'string' }, source: { type: 'string' }, topic: { type: 'string' } }, required: ['lesson'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('learning'); const item = recordLearning(persistentLife, input); saveLife(lifePath, persistentLife); return item } },
    { name: 'shouyi_life_state', description: 'Read persistent interests, goals, schedule, and learning count.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), isConcurrencySafe: () => true, execute: () => { featureGuard('learning'); return { interests: persistentLife.interests, goals: persistentLife.goals, schedule: persistentLife.schedule, learningCount: persistentLife.learning.length } } },
    { name: 'shouyi_check_action', description: 'Check computer action permission before execution and validate evidence after execution.', parameters: { type: 'object', properties: { action: { type: 'object' }, policy: { type: 'object' }, result: { type: 'object' } }, required: ['action'] }, output: output({ type: 'object' }), execute: (input) => ({ permission: checkAction(input.action, input.policy ?? readPolicy(config.policyPath)), verification: input.result ? verifyAction(input.result) : null }) },
    { name: 'shouyi_desktop_execute', description: 'Execute a desktop action through the configured local runner after policy checks.', parameters: { type: 'object', properties: { action: { type: 'object' }, policy: { type: 'object' } }, required: ['action'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('computer'); return executeAction(input.action, input.policy ?? readPolicy(config.policyPath), desktopRunner) } },
    { name: 'shouyi_browser_execute', description: 'Execute a browser plan through a configured local CDP/Playwright runner and require evidence.', parameters: { type: 'object', properties: { plan: { type: 'object' } }, required: ['plan'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('browser'); return executeBrowserTask(input.plan, browserRunner) } },
    { name: 'shouyi_video_observe', description: 'Extract local video frames and audio evidence with ffmpeg for visual and acoustic observation.', parameters: { type: 'object', properties: { file: { type: 'string' }, timestamps: { type: 'array' } }, required: ['file'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('vision'); return observeVideo(input, videoRunner) } },
    { name: 'shouyi_context_build', description: 'Build a small source-aware context pack from relevant active memory and caller-supplied recent messages.', parameters: { type: 'object', properties: { query: { type: 'string' }, memories: { type: 'array' }, messages: { type: 'array' }, tokenBudget: { type: 'number' }, max_items: { type: 'number' }, energyLevel: { type: 'string' } } }, output: output({ type: 'object' }), execute: (input) => { featureGuard('context'); const energyLevel = input?.energyLevel ?? budgetState.level; const memories = Array.isArray(input?.memories) ? input.memories : loadActive(config.activePath).items; const normalized = { ...input, maxItems: input?.max_items ?? input?.maxItems }; const pack = normalized.messages?.length ? buildContextPack({ ...normalized, energyLevel, memories }) : buildMemoryInjection(memories, input?.query, Math.min(500, input?.tokenBudget ?? 500)); const optimized = optimizeContext(pack, { tokenBudget: input?.tokenBudget ?? pack.tokenBudget }); contextStats.builds += 1; contextStats.estimatedTokens = optimized.estimatedTokens; contextStats.lastBuildAt = new Date().toISOString(); return optimized } },
    { name: 'shouyi_workspace_search', description: 'Search only inside an explicit workspace root and return bounded previews instead of whole files.', parameters: { type: 'object', properties: { root: { type: 'string' }, query: { type: 'string' }, maxResults: { type: 'number' }, maxPreviewChars: { type: 'number' } }, required: ['root', 'query'] }, output: output({ type: 'array' }), execute: (input) => { featureGuard('context'); return searchWorkspace(input) } },
    { name: 'shouyi_workspace_recon', description: 'Create or reuse a fingerprinted codebase map with entrypoints, tests, files, and dependencies.', parameters: { type: 'object', properties: { root: { type: 'string' }, cachePath: { type: 'string' }, force: { type: 'boolean' } }, required: ['root'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('context'); return reconWorkspace(input) } },
    { name: 'shouyi_skill_select', description: 'Select only relevant skill descriptions for a task. Full skill bodies are loaded separately when needed.', parameters: { type: 'object', properties: { query: { type: 'string' }, skills: { type: 'array' }, maxSkills: { type: 'number' } }, required: ['query'] }, output: output({ type: 'array' }), execute: (input) => { featureGuard('context'); const skills = Array.isArray(input?.skills) ? input.skills : discoverSkills([join(homedir(), '.codex', 'skills')]); return selectSkills({ ...input, skills }) } },
    { name: 'shouyi_feature_status', description: 'Read independently switchable module flags.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), isConcurrencySafe: () => true, execute: () => ({ ...features }) },
    { name: 'shouyi_feature_set', description: 'Enable or disable one module without changing identity or memory.', parameters: { type: 'object', properties: { feature: { type: 'string' }, enabled: { type: 'boolean' } }, required: ['feature', 'enabled'] }, output: output({ type: 'object' }), execute: (input) => Object.assign(features, setFeature(config.featurePath, input.feature, input.enabled)) },
    { name: 'shouyi_context_status', description: 'Read context optimization status without loading archived conversation content.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), isConcurrencySafe: () => true, execute: () => ({ enabled: features.context !== false, energyLevel: budgetState.level, strategy: contextPolicy(budgetState.level).name, lossy: contextPolicy(budgetState.level).lossy, ...contextStats }) },
    { name: 'shouyi_console_start', description: 'Start the loopback-only local control console.', parameters: { type: 'object', properties: { port: { type: 'number' } } }, output: output({ type: 'object' }), execute: async (input) => { featureGuard('console'); const server = await startConsole({ port: Number.isInteger(input?.port) ? input.port : config.consolePort, health: () => ({ ok: true, name, subjectId: identity.subjectId }), config: () => ({ policy: readPolicy(config.policyPath), features: { ...features }, energy: budgetState.level }), updateConfig: async (value) => { if (value.policy) writePolicy(config.policyPath, value.policy); if (value.feature) Object.assign(features, setFeature(config.featurePath, value.feature.name, value.feature.enabled)); if (value.energy) setEnergyLevel(lifeState, value.energy); return { ok: true, policy: readPolicy(config.policyPath), features: { ...features }, energy: budgetState.level } } }); consoleServers.push(server); return { address: server.address(), loopbackOnly: true } } },
    { name: 'shouyi_connector_status', description: 'Inspect local connector contracts; connectors are disabled until explicitly configured.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), isConcurrencySafe: () => true, execute: () => ({ connectors: Object.values(connectors).filter((x) => x?.id), canSendQQ: canSend(connectors, 'qq'), canSendWechat: canSend(connectors, 'wechat') }) },
    { name: 'shouyi_connector_set', description: 'Enable or disable one connector independently. Credentials and connection state remain separate.', parameters: { type: 'object', properties: { id: { type: 'string' }, enabled: { type: 'boolean' } }, required: ['id', 'enabled'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('connectors'); return setConnectorEnabled(connectors, input.id, input.enabled) } },
    { name: 'shouyi_identity', description: 'Return the stable subject identity and known session count.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), isConcurrencySafe: () => true, execute: () => ({ subjectId: identity.subjectId, identityVersion: identity.identityVersion, sessions: identity.sessions.length }) },
    { name: 'shouyi_policy', description: 'Read the shared pause and external-action policy. Archive capture continues while paused.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), isConcurrencySafe: () => true, execute: () => readPolicy(config.policyPath) },
    { name: 'shouyi_set_pause', description: 'Pause or resume autonomous external actions without stopping archive capture.', parameters: { type: 'object', properties: { paused: { type: 'boolean' } }, required: ['paused'] }, output: output({ type: 'object' }), execute: (input) => { const next = writePolicy(config.policyPath, { paused: Boolean(input?.paused) }); lifeState.paused = next.paused; return next } },
    { name: 'shouyi_modules', description: 'Inspect installed and bundled DSH modules and their integration roles.', parameters: { type: 'object', properties: {} }, output: output({ type: 'array' }), isConcurrencySafe: () => true, execute: () => inspectModules(config.profilePath, config.integrationPath) },
    { name: 'shouyi_archive_append', description: 'Append one raw conversation event to the local Shouyi archive.', parameters: { type: 'object', properties: { eventId: { type: 'string' }, sessionId: { type: 'string' }, role: { type: 'string' }, body: { type: 'string' }, createdAt: { type: 'string' } }, required: ['role', 'body'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('archive'); return appendMessage(db, input) } },
    { name: 'shouyi_archive_search', description: 'Search the local Shouyi raw conversation archive.', parameters: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } }, required: ['query'] }, output: output({ type: 'array' }), execute: (input) => { featureGuard('archive'); return searchMessages(db, input.query, input.limit) } },
    { name: 'shouyi_memory_put', description: 'Place a memory in the review buffer; it is not permanent until confirmed.', parameters: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' }, kind: { type: 'string' }, confidence: { type: 'number' }, source: { type: 'string' } }, required: ['key', 'value'] }, output: output({ type: 'object' }), execute: (input) => { featureGuard('memory'); return bufferMemory(join(config.activePath, '..', 'pending'), input) } },
    { name: 'shouyi_memory_pending', description: 'List memories awaiting review.', parameters: { type: 'object', properties: {} }, output: output({ type: 'array' }), execute: () => listPending(join(config.activePath, '..', 'pending')) },
    { name: 'shouyi_memory_review', description: 'Confirm, edit, or discard a pending memory.', parameters: { type: 'object', properties: { id: { type: 'string' }, action: { type: 'string', enum: ['confirm', 'edit', 'discard'] }, patch: { type: 'object' } }, required: ['id', 'action'] }, output: output({ type: 'object' }), execute: (input) => reviewMemory(join(config.activePath, '..', 'pending'), config.activePath, input.id, input.action, input.patch) },
    { name: 'shouyi_memory_recall', description: 'Recall related active memories with a small bounded result set.', parameters: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' }, maxChars: { type: 'number' } }, required: ['query'] }, output: output({ type: 'array' }), execute: (input) => { featureGuard('memory'); return recallMemory(config.activePath, input?.query, { limit: input?.limit, maxChars: input?.maxChars }) } },
    { name: 'shouyi_memory_decay', description: 'Forget low-confidence active memories while preserving their history.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), execute: () => { featureGuard('memory'); return decayMemory(config.activePath) } },
    { name: 'shouyi_memory_list', description: 'List active memory items, optionally filtered.', parameters: { type: 'object', properties: { query: { type: 'string' } } }, output: output({ type: 'array' }), execute: (input) => { featureGuard('memory'); return listActive(config.activePath, input?.query) } },
    { name: 'shouyi_health', description: 'Return Shouyi archive and active-memory health.', parameters: { type: 'object', properties: {} }, output: output({ type: 'object' }), isConcurrencySafe: () => true, execute: () => ({ archive: archiveHealth(db), active: activeHealth(config.activePath), activeMemory: config.activeMemory }) },
    { name: 'shouyi_brain_memory', description: 'Read or update the Shouyi brain memory through the existing archive and active-memory stores.', parameters: { type: 'object', properties: { operation: { type: 'string', enum: ['remember', 'search', 'list', 'shallow_list', 'promote', 'archive_append', 'archive_search', 'renew', 'decay', 'trash', 'restore', 'purge_trash', 'backup_plan', 'backup_apply', 'persona_write', 'persona_history', 'persona_diff', 'persona_restore', 'ledger_status', 'ledger_append', 'ledger_reset', 'ledger_reconcile', 'status'] }, payload: { type: 'object', additionalProperties: true } }, required: ['operation'] }, output: output({ type: 'object', additionalProperties: true }), execute: (input) => brainMemory(input) },
    { name: 'shouyi_hand_action', description: 'Execute exactly one atomic video, browser, or desktop action and return evidence.', parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['video_frame', 'video_audio', 'browser_snapshot', 'browser_open', 'browser_reload', 'desktop_snapshot', 'desktop_click', 'desktop_type', 'desktop_press', 'clipboard_set'] }, payload: { type: 'object', additionalProperties: true } }, required: ['kind'] }, output: output({ type: 'object', additionalProperties: true }), execute: (input) => handAction(input) },
    { name: 'shouyi_heartbeat_control', description: 'Inspect, pause, resume, or manually tick the local silent heartbeat gate.', parameters: { type: 'object', properties: { operation: { type: 'string', enum: ['status', 'tick', 'pause', 'resume', 'start', 'stop', 'enable', 'disable'] }, signals: { type: 'object', additionalProperties: true } }, required: ['operation'] }, output: output({ type: 'object', additionalProperties: true }), execute: async (input) => { const operation = String(input?.operation ?? 'status'); if (operation === 'status') return heartbeat.status(); if (operation === 'tick') return heartbeat.manualTick(input?.signals); if (operation === 'pause') return heartbeat.pause(); if (operation === 'resume') return heartbeat.resume(); if (operation === 'start') return heartbeat.start(); if (operation === 'stop') return heartbeat.stop(); if (operation === 'enable') return heartbeat.enable(); if (operation === 'disable') return heartbeat.disable(); throw new Error(`unsupported heartbeat operation: ${operation}`) } },
  ]
  const modules = { ...features, ...(config.modules ?? {}) }
  const groups = { memory: /_memory_/, archive: /_archive_/, budget: /_budget_|_energy_/, life: /_life_|_autonomy_/, learning: /_learning_/, computer: /_check_action|_desktop_/, browser: /_browser_/, vision: /_video_/, connectors: /_connector_/, console: /_console_/, context: /_context_|_workspace_|_skill_/ }
  const coreOnly = config.coreOnly ?? true
  const core = new Set(['shouyi_archive_search', 'shouyi_archive_append', 'shouyi_memory_recall', 'shouyi_memory_list', 'shouyi_context_build', 'shouyi_identity', 'shouyi_policy', 'shouyi_health', 'shouyi_brain_memory', 'shouyi_hand_action', 'shouyi_heartbeat_control'])
  const activeDefs = defs.filter((definition) => { const group = Object.entries(groups).find(([, pattern]) => pattern.test(definition.name))?.[0]; if (coreOnly && !core.has(definition.name)) return false; return !group || modules[group] !== false })
  // 诊断：把第一个工具定义的实际形状落盘，供事后核对。
  try {
    const samplePath = config.toolDefSamplePath ?? join(homedir(), '.dsh', 'shouyi', 'tool-def-sample.json')
    mkdirSync(join(samplePath, '..'), { recursive: true })
    const sample = JSON.stringify(activeDefs[0], (key, value) => (typeof value === 'function' ? '[function]' : value), 2)
    writeFileSync(samplePath, `// 共 ${activeDefs.length} 个工具，下面是第一个的形状\n${sample}\n`)
  } catch (error) {
    dumpCrash('dumpToolDef', error)
  }

  // 2026-12-04 诊断：逐个注册并分别捕获，崩了能知道是哪一个工具。
  const disposers = []
  let currentName = 'unknown'
  try {
    for (const definition of activeDefs) {
      currentName = definition.name
      const normalized = { ...definition, parameters: toDshParameters(definition.parameters) }
      const dispose = tools.register(normalized)
      if (typeof dispose === 'function') disposers.push(dispose)
    }
  } catch (error) {
    for (const dispose of disposers) {
      try { dispose() } catch (cleanupError) { dumpCrash('register-cleanup', cleanupError) }
    }
    try { close() } catch (cleanupError) { dumpCrash('archive-close', cleanupError) }
    dumpCrash(`register:${currentName}`, error)
    throw error
  }
  writeStatus({ phase: 'registered', registeredTools: activeDefs.length, toolNames: activeDefs.map((x) => x.name) })
  if (typeof ctx.effect === 'function') ctx.effect(() => () => { heartbeat.stop(); for (const dispose of disposers) dispose(); for (const server of consoleServers) server.close() })
}













