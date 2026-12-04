export function buildFrameArgs(file, timestamp, output) { return ['-hide_banner', '-loglevel', 'error', '-ss', String(timestamp), '-i', file, '-frames:v', '1', '-q:v', '2', output] }

export async function observeVideo(request, runner) {
  if (!request?.file) throw new Error("video file is required")
  if (typeof runner !== 'function') throw new Error('video runner is required')
  const timestamps = [...new Set((Array.isArray(request.timestamps) ? request.timestamps : [0]).map(Number).filter(Number.isFinite).filter((value) => value >= 0))].slice(0, 16)
  if (timestamps.length === 0) timestamps.push(0)
  const result = await runner({ file: request.file, timestamps })
  const frames = Array.isArray(result?.frames) ? result.frames.filter((frame) => frame?.path && Number.isFinite(Number(frame.timestamp))) : []
  const audio = result?.audio && typeof result.audio === "object" ? result.audio : null
  return { source: request.file, frames, audio, evidenceVerified: frames.length > 0 && audio !== null, observedAt: new Date().toISOString() }
}

