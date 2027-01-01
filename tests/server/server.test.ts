import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { WebSocket } from 'ws'
import type { ClientMessage, ServerMessage } from '../../src/net/protocol.ts'
import { smallShip } from '../sim/blueprints.ts'

/** These tests run the real server, as the host does, to see that what players save is still there after a restart. */

const project = path.resolve(import.meta.dirname, '../..')
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'space-game-test-'))
const running = new Set<ChildProcess>()
after(() => {
  for (const server of running) server.kill()
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

async function freePort(): Promise<number> {
  const probe = net.createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address() as net.AddressInfo
  probe.close()
  await once(probe, 'close')
  return port
}

async function startServer() {
  const port = await freePort()
  const server = spawn(process.execPath, ['src/server/main.ts'], {
    cwd: project,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: path.join(data, 'saves') },
    stdio: 'pipe',
  })
  running.add(server)
  await once(server.stdout, 'data', { signal: AbortSignal.timeout(8000) })
  const stop = async () => {
    server.kill('SIGTERM')
    await once(server, 'exit')
    running.delete(server)
  }
  return { port, stop }
}

async function openPage(port: number, token: string | null) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
  const inbox: ServerMessage[] = []
  socket.on('message', (text) => inbox.push(JSON.parse(String(text)) as ServerMessage))
  await once(socket, 'open')
  const say = (message: ClientMessage) => socket.send(JSON.stringify(message))
  const hear = async <T extends ServerMessage['type']>(type: T) => {
    for (;;) {
      const message = inbox.find((candidate) => candidate.type === type)
      if (message) return message as Extract<ServerMessage, { type: T }>
      await once(socket, 'message', { signal: AbortSignal.timeout(4000) })
    }
  }
  say({ type: 'hello', token })
  return { say, hear, close: () => socket.terminate() }
}

describe('the server', { timeout: 30_000 }, () => {
  it('answers the host’s health check, and keeps everything in its data folder when it restarts', async () => {
    const first = await startServer()
    const health = await fetch(`http://127.0.0.1:${first.port}/health`)
    assert.deepEqual([health.status, await health.text()], [200, 'ok'])

    const page = await openPage(first.port, null)
    await page.hear('nameless')
    page.say({ type: 'register', name: 'ADA' })
    const { token } = (await page.hear('account')).account
    page.say({ type: 'save', ship: smallShip })
    page.say({ type: 'create' })
    page.say({ type: 'start', fresh: true })
    page.say({ type: 'sandbox', action: { type: 'spawn', designId: 'ship-a', enemy: false, nearId: null } })
    await page.hear('snapshot')
    page.close()
    await new Promise((resolve) => setTimeout(resolve, 200))
    await first.stop()

    const second = await startServer()
    const back = await openPage(second.port, token)
    const { account } = await back.hear('account')
    assert.equal(account.name, 'ADA')
    assert.deepEqual(account.mine, [smallShip])
    assert.equal(account.lastShip, 'ship-a')
    assert.ok(account.shared.some(({ id }) => id === 'brawler'))
    back.say({ type: 'create' })
    assert.equal((await back.hear('lobby')).lobby.hasSaved, true)
    back.say({ type: 'start', fresh: false })
    assert.equal((await back.hear('snapshot')).snapshot.ships.length, 2)
    back.close()
    await second.stop()
  })

  it('puts up with messages that are far too big, or far too many', async () => {
    const server = await startServer()
    const flood = await openPage(server.port, null)
    for (let i = 0; i < 1000; i++) flood.say({ type: 'register', name: `BOT ${i}` })
    const giant = await openPage(server.port, null)
    giant.say({ type: 'register', name: 'X'.repeat(5_000_000) })
    const calm = await openPage(server.port, null)
    calm.say({ type: 'register', name: 'ADA' })
    assert.equal((await calm.hear('account')).account.name, 'ADA')
    for (const page of [flood, giant, calm]) page.close()
    await server.stop()
  })
})
