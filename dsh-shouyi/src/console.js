import { createServer } from 'node:http'
export function startConsole({ port = 0, health = () => ({ ok: true }), config = () => ({}), updateConfig = async () => ({ ok: false, error: 'config updates disabled' }) } = {}) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      res.setHeader("content-type", "application/json; charset=utf-8")
      if (req.url === "/health") { res.end(JSON.stringify(health())); return }
      const path = String(req.url ?? '').split('?')[0]
      if (path === "/config" && req.method === "POST") {
        let body = ''; let size = 0; let tooLarge = false
        req.on('data', (chunk) => { size += chunk.length; if (size <= 100000) body += String(chunk); else tooLarge = true })
        req.on('end', async () => { if (tooLarge) { res.statusCode = 413; res.end(JSON.stringify({ ok: false, error: 'config body too large' })); return } try { const value = await updateConfig(JSON.parse(body || '{}')); res.end(JSON.stringify(value)) } catch (error) { res.statusCode = 400; res.end(JSON.stringify({ ok: false, error: error.message })) } }); return
      }
      if (path === "/config") { res.end(JSON.stringify(config())); return }
      res.statusCode = 404; res.end(JSON.stringify({ error: "not-found" }))
    })
    server.listen(port, "127.0.0.1", () => resolve(server))
  })
}
