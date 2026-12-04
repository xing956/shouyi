import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const MODULES = [
  ['shouyi', 'dsh-shouyi', 'internal'],
  ['context', 'dsh-shouyi', 'internal'],
  ['memory', 'dsh-hierarchical-fishmemory', 'core'],
  ['memory-cards', 'dsh-memory-cards', 'wake-only'],
  ['style', 'dsh-writing-style-learner', 'core'],
  ['grill', 'dsh-grill-first', 'core'],
  ['heartbeat', '@kanadego/dsh-heartbeat', 'independent'],
  ['douyin-watch', 'dsh-douyin-watch', 'independent'],
  ['douyin-browser', 'dsh-douyin-browser-local', 'independent'],
  ['bili', 'dsh-bili-scroll', 'independent'],
  ['video-storyboard', 'dsh-video-storyboard', 'independent'],
  ['watch-together', 'dsh-watch-together', 'independent'],
  ['token-dash', 'dsh-token-dash', 'source-of-truth'],
  ['whale-widget', 'dsh-whale-widget', 'read-only-ui'],
  ['free-model', 'dsh-our-free-model', 'adapter'],
  ['remote', 'ds-harness-remote', 'infrastructure'],
  ['agent-message', 'dsh-agent-message', 'independent'],
  ['agent-pet', 'dsh-agent-pet', 'ui'],
  ['qq-memory', 'qq-memory', 'excluded'],
  ['qq-relay', 'dsh-qq-relay', 'excluded'],
  ['mino-aurabot', 'mino-aurabot', 'excluded'],
]

export function inspectModules(profilePath, integrationPath = 'C:/Users/29377/Documents/deepseek-harness/default-workspace/shouyi/dsh-shouyi/integration.json') {
  let pkg = {}; let plan = {}; try { plan = JSON.parse(readFileSync(integrationPath, 'utf8')) } catch {}
  try { pkg = JSON.parse(readFileSync(join(profilePath, 'package.json'), 'utf8')) } catch {}
  const deps = pkg.dependencies ?? {}
  const bundles = pkg.dsh?.profile?.bundles ?? []
  return MODULES.map(([id, packageName, role]) => {
    const installed = id === 'shouyi' ? (existsSync(join(profilePath, 'plugins', packageName)) || Object.prototype.hasOwnProperty.call(deps, packageName)) : (id === 'context' ? false : (existsSync(join(profilePath, 'node_modules', packageName)) || existsSync(join(profilePath, 'plugins', packageName)) || Object.prototype.hasOwnProperty.call(deps, packageName)))
    const intent = plan.internal?.includes(id) ? 'internal' : plan.core?.includes(id) ? 'core' : plan.independent?.includes(id) ? 'independent' : plan.readOnly?.includes(id) ? 'read-only' : plan.excluded?.includes(id) ? 'excluded' : plan.pending?.includes(id) ? 'pending' : role; return { id, package: packageName, role, intent, source: intent === 'internal' ? 'dsh-shouyi' : 'legacy', installed, bundled: bundles.includes(packageName), excluded: intent === 'excluded' }
  })
}

