import { randomInt } from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { WebSocketServer } from 'ws'
import { readClientMessage, SOCKET_PATH } from '../net/protocol.ts'
import { type Client, createLobbies } from './lobbies.ts'
import { servePage } from './pages.ts'

const developing = process.argv.includes('--dev')
/** Lets other computers on the same network connect. Without it, only this computer can, unless HOST says otherwise. */
const onNetwork = process.argv.includes('--lan')
const HOST = process.env.HOST ?? (onNetwork ? '0.0.0.0' : '127.0.0.1')
const PORT = Number(process.env.PORT ?? 3000)
const projectFolder = path.resolve(import.meta.dirname, '../..')

const networkOrigins = onNetwork
  ? Object.values(os.networkInterfaces())
      .flatMap((addresses) => addresses ?? [])
      .filter((address) => address.family === 'IPv4' && !address.internal)
      .map((address) => `http://${address.address}:${PORT}`)
  : []

const lobbies = createLobbies({ now: () => performance.now(), seed: () => randomInt(2 ** 31) })

const server = http.createServer((request, response) => {
  if (request.url === '/health') response.end('ok')
  else if (vite) vite.middlewares(request, response)
  else void servePage(path.join(projectFolder, 'dist'), request, response)
})

// While developing, Vite serves the page from its source and updates it in place when a file changes.
const vite = developing
  ? await (
      await import('vite')
    ).createServer({
      root: projectFolder,
      // The usual loader writes a temporary file, which makes `node --watch` restart the server over and over.
      configLoader: 'native',
      server: { middlewareMode: true, hmr: { server } },
    })
  : null

/** Far more than any player sends. Beyond it, messages are dropped until the next second. */
const MESSAGES_PER_SECOND = 200

const sockets = new WebSocketServer({
  noServer: true,
  maxPayload: 4096,
  perMessageDeflate: { zlibDeflateOptions: { level: 3 }, threshold: 1024 },
})

sockets.on('connection', (socket) => {
  const client: Client = {
    send: (message) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
    },
  }
  let received = 0
  let alive = true
  const everySecond = setInterval(() => (received = 0), 1000)
  // Browsers answer pings by themselves. A connection that has stopped answering is gone, even if it never said so.
  const heartbeat = setInterval(() => {
    if (!alive) return socket.terminate()
    alive = false
    socket.ping()
  }, 10_000)
  socket.on('pong', () => (alive = true))
  socket.on('message', (data) => {
    if (++received > MESSAGES_PER_SECOND) return
    const message = readClientMessage(String(data))
    if (message) lobbies.receive(client, message)
  })
  socket.on('error', () => socket.terminate())
  socket.on('close', () => {
    clearInterval(everySecond)
    clearInterval(heartbeat)
    lobbies.disconnect(client)
  })
})

server.on('upgrade', (request, socket, head) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost')
  if (pathname === SOCKET_PATH) {
    sockets.handleUpgrade(request, socket, head, (webSocket) => sockets.emit('connection', webSocket, request))
  } else if (!vite) {
    socket.destroy()
  }
})

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use. Set PORT to a different number and try again.`
      : error,
  )
  process.exit(1)
})

setInterval(() => lobbies.update(), 10)

server.listen(PORT, HOST, () => {
  console.log(`Space game running at http://localhost:${PORT}`)
  for (const origin of networkOrigins) console.log(`On this network: ${origin}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0))
