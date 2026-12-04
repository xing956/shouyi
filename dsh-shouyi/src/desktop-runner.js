import { spawn } from 'node:child_process'

function spawnExec(binary, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { windowsHide: true })
    let stdout = ''; let stderr = ''
    const maxOutputChars = Math.max(1, Number(options.maxOutputChars) || 100000)
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; child.kill() }, Math.max(1000, Number(options.timeoutMs) || 15000))
    child.stdout?.on('data', (x) => { stdout += String(x) })
    child.stderr?.on('data', (x) => { stderr += String(x) })
    child.once('error', reject)
    child.once('close', (code) => { clearTimeout(timer); resolve({ code, stdout: stdout.slice(0, maxOutputChars), stderr: stderr.slice(0, maxOutputChars), timedOut }) })
  })
}

export function actionArgs(action) {
  const type = String(action?.type ?? '')
  if (!['snapshot', 'click', 'type', 'set-value', 'press', 'clipboard-set'].includes(type)) throw new Error(`unsupported desktop action: ${type}`)
  if (type === 'click' && Number.isFinite(action.x) && Number.isFinite(action.y)) return ['--headed', 'mouse-click', '--xy', `${action.x},${action.y}`]
  const args = [type]
  if (type === 'press') args.push(String(action.key ?? ''))
  else if (type === 'clipboard-set') args.push(String(action.text ?? ''))
  else if (action.ref) {
    args.push(String(action.ref))
    if (type === 'type' || type === 'set-value') args.push(String(action.value ?? action.text ?? ''))
  }
  else if (type === 'type' || type === 'set-value') throw new Error(`${type} requires a ref`)
  if (action.app && ['snapshot', 'press'].includes(type)) args.push('--app', String(action.app))
  return args
}

export function createAgentDesktopRunner(options = {}) {
  const executable = options.executable ?? 'C:\\Users\\29377\\tools\\agent-desktop\\agent-desktop.exe'
  const exec = options.exec ?? ((file, args) => spawnExec(file, args, options))
  return async (action) => {
    const result = await exec(executable, actionArgs(action))
    if (result?.timedOut) return { ok: false, evidence: { error: 'desktop action timed out', code: result?.code ?? null } }
    if (result?.code !== 0) return { ok: false, evidence: { stderr: result?.stderr ?? '', code: result?.code } }
    const maxOutputChars = Math.max(1, Number(options.maxOutputChars) || 100000)
    const rawStdout = String(result?.stdout ?? '')
    const stdout = rawStdout.slice(0, maxOutputChars)
    let parsed = null
    try { parsed = JSON.parse(stdout) } catch { parsed = { output: stdout, truncated: rawStdout.length > maxOutputChars } }
    return { ok: parsed?.ok !== false, evidence: parsed }
  }
}
