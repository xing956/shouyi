import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'

export function buildFrameArgs(file, timestamp, output) { return ['-hide_banner', '-loglevel', 'error', '-ss', String(timestamp), '-i', file, '-frames:v', '1', '-q:v', '2', '-y', output] }
export function buildAudioArgs(file, output) { return ['-hide_banner', '-loglevel', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-y', output] }

function spawnExec(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { windowsHide: true })
    let stderr = ''
    child.stderr?.on('data', (chunk) => { stderr += String(chunk) })
    child.once('error', reject)
    child.once('close', (code) => resolve({ code, stderr }))
  })
}

export function createLocalVideoRunner(options = {}) {
  const binary = options.binary ?? 'ffmpeg'
  const exec = options.exec ?? ((file, args) => spawnExec(file, args))
  const root = options.tempDir ?? join(tmpdir(), 'dsh-shouyi-video')
  const maxFrames = Math.max(1, Math.min(32, Number(options.maxFrames) || 16))
  return async ({ file, timestamps = [0] }) => {
    mkdirSync(root, { recursive: true })
    const selected = [...new Set((Array.isArray(timestamps) ? timestamps : [0]).map(Number).filter(Number.isFinite).filter((value) => value >= 0))].slice(0, maxFrames)
    if (selected.length === 0) selected.push(0)
    const id = randomUUID()
    const frames = []
    for (let i = 0; i < selected.length; i += 1) {
      const path = join(root, `${id}-frame-${i}.jpg`)
      const result = await exec(binary, buildFrameArgs(file, selected[i], path))
      if (result?.code !== 0) throw new Error(`ffmpeg frame extraction failed: ${result?.stderr ?? ''}`)
      frames.push({ timestamp: selected[i], path })
    }
    const audioPath = join(root, `${id}-audio.wav`)
    const audioResult = await exec(binary, buildAudioArgs(file, audioPath))
    if (audioResult?.code !== 0) throw new Error(`ffmpeg audio extraction failed: ${audioResult?.stderr ?? ''}`)
    return { frames, audio: { path: audioPath, format: 'wav', sampleRate: 16000 } }
  }
}
