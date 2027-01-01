import { randomInt } from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { WebSocketServer } from 'ws'
import { readClientMessage, SOCKET_PATH } from '../net/protocol.ts'
import { createAccounts } from './accounts.ts'
import { createLobbies } from './lobbies.ts'
import { servePage } from './pages.ts'
import { readPublicShips } from './publicShips.ts'
import { createSessions, type Page } from './sessions.ts'
import { createSharedBelt } from './sharedBelt.ts'
import { createStore } from './store.ts'

const developing = process.argv.includes('--dev')
/** Lets other computers on the same network connect. Without it, only this computer can, unless HOST says otherwise. */
const onNetwork = process.argv.includes('--lan')
const HOST = process.env.HOST ?? (onNetwork ? '0.0.0.0' : '127.0.0.1')
const PORT = Number(process.env.PORT ?? 3000)
const projectFolder = path.resolve(import.meta.dirname, '../..')
/** Everything that is saved goes in here. The host gives the game a folder that survives updates. */
const DATA_DIR = process.env.DATA_DIR ?? path.join(projectFolder, 'data')

const networkOrigins = onNetwork
  ? Object.values(os.networkInterfaces())
      .flatMap((addresses) => addresses ?? [])
      .filter((address) => address.family === 'IPv4' && !address.internal)
      .map((address) => `http://${address.address}:${PORT}`)
  : []

const now = () => performance.now()
const publicShips = readPublicShips(path.join(projectFolder, 'public-ships'))
const store = createStore(DATA_DIR)
const accounts = createAccounts({ store, publicShips })
const seed = () => randomInt(2 ** 31)
const lobbies = createLobbies({ now, seed })
const BELT_FILE = 'world/belt.json'
const belt = createSharedBelt({
  now,
  seed,
  file: { load: () => store.read(BELT_FILE), keep: (saved) => store.write(BELT_FILE, saved) },
})
const sessions = createSessions({ accounts, belt, lobbies, publicShips, now })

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
const BYTES_PER_SECOND = 1_000_000
/** The largest hull there can be fits in this. */
const LARGEST_MESSAGE = 256 * 1024

const sockets = new WebSocketServer({
  noServer: true,
  maxPayload: LARGEST_MESSAGE,
  perMessageDeflate: { zlibDeflateOptions: { level: 3 }, threshold: 1024 },
})

sockets.on('connection', (socket) => {
  const page: Page = {
    send: (message) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
    },
  }
  let messages = 0
  let bytes = 0
  let alive = true
  const everySecond = setInterval(() => (messages = bytes = 0), 1000)
  // Browsers answer pings by themselves. A connection that has stopped answering is gone, even if it never said so.
  const heartbeat = setInterval(() => {
    if (!alive) return socket.terminate()
    alive = false
    socket.ping()
  }, 10_000)
  socket.on('pong', () => (alive = true))
  socket.on('message', (data) => {
    const text = String(data)
    bytes += text.length
    if (++messages > MESSAGES_PER_SECOND || bytes > BYTES_PER_SECOND) return
    const message = readClientMessage(text)
    if (message) sessions.receive(page, message)
  })
  socket.on('error', () => socket.terminate())
  socket.on('close', () => {
    clearInterval(everySecond)
    clearInterval(heartbeat)
    sessions.disconnect(page)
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

setInterval(() => {
  lobbies.update()
  belt.update()
}, 10)

server.listen(PORT, HOST, () => {
  console.log(`Space game running at http://localhost:${PORT}`)
  for (const origin of networkOrigins) console.log(`On this network: ${origin}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    lobbies.saveAll()
    belt.saveAll()
    process.exit(0)
  })
