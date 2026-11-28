import { createServer } from 'node:http'
import { readFile, realpath, stat } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm' }

export async function createLocalServer(directory) {
  const root = await realpath(directory)
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname)
      const candidate = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`)
      if (!candidate.startsWith(root + sep)) {
        response.writeHead(403).end()
        return
      }
      const file = await realpath(candidate)
      if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) {
        response.writeHead(403).end()
        return
      }
      const data = await readFile(file)
      response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Length': data.length })
      response.end(request.method === 'HEAD' ? undefined : data)
    } catch (error) {
      response.writeHead(error instanceof URIError ? 400 : 404).end()
    }
  })
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createLocalServer(fileURLToPath(new URL('./site/', import.meta.url)))
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE'
      ? 'Le port 5173 est déjà utilisé. Arrêtez le serveur lancé dans Terminal (Ctrl+C), puis relancez ALE PCB Studio.'
      : `Impossible de démarrer le serveur local : ${error.message}`)
    process.exit(1)
  })
  server.listen(5173, '127.0.0.1', () => console.log('READY'))
  // The native app owns this process. Do not leave a server behind if it crashes.
  const parent = process.ppid
  setInterval(() => { if (process.ppid !== parent) process.exit(0) }, 2000).unref()
}
