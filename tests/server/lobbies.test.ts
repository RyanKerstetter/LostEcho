import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ServerMessage } from '../../src/net/protocol.ts'
import { type Client, createLobbies } from '../../src/server/lobbies.ts'

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>

/** A player's end of the connection, remembering everything it was sent. */
const player = () => {
  const inbox: ServerMessage[] = []
  const client: Client = { send: (message) => inbox.push(message) }
  return {
    client,
    inbox,
    last: <T extends ServerMessage['type']>(type: T) =>
      inbox.filter((message) => message.type === type).at(-1) as Of<T> | undefined,
  }
}

const setUp = () => {
  const clock = { now: 0 }
  const lobbies = createLobbies({ now: () => clock.now, seed: () => 1 })
  /** Lets time pass in small steps, as the real server does. */
  const wait = (ms: number) => {
    for (let passed = 0; passed < ms; passed += 50) {
      clock.now += 50
      lobbies.update()
    }
  }
  const host = player()
  lobbies.receive(host.client, { type: 'create' })
  const { code } = host.last('lobby')!.lobby
  return { lobbies, wait, host, code }
}

describe('a lobby', () => {
  it('gives its creator a code, and lets a second player in with it', () => {
    const { lobbies, host, code } = setUp()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code, token: null })
    assert.match(code, /^[A-Z2-9]{5}$/)
    assert.equal(host.last('lobby')?.lobby.you, 0)
    assert.equal(guest.last('lobby')?.lobby.you, 1)
    assert.deepEqual(host.last('lobby')?.lobby.players, ['connected', 'connected'])
  })

  it('accepts a code typed in lower case', () => {
    const { lobbies, code } = setUp()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code: code.toLowerCase(), token: null })
    assert.equal(guest.last('lobby')?.lobby.code, code)
  })

  it('turns away a third player, and anyone with a wrong code', () => {
    const { lobbies, code } = setUp()
    lobbies.receive(player().client, { type: 'join', code, token: null })
    const third = player()
    lobbies.receive(third.client, { type: 'join', code, token: null })
    assert.equal(third.last('refused')?.reason, 'full')
    const lost = player()
    lobbies.receive(lost.client, { type: 'join', code: 'ZZZZZ', token: null })
    assert.equal(lost.last('refused')?.reason, 'not-found')
  })

  it('can only be started by the host', () => {
    const { lobbies, host, code } = setUp()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code, token: null })
    lobbies.receive(guest.client, { type: 'start' })
    assert.equal(guest.last('match'), undefined)
    lobbies.receive(host.client, { type: 'start' })
    assert.equal(host.last('match')?.team, 0)
    assert.equal(guest.last('match')?.team, 1)
  })

  it('gives a player who reloads the page their own seat back', () => {
    const { lobbies, host, code } = setUp()
    const { token } = host.last('lobby')!.lobby
    lobbies.disconnect(host.client)
    const reloaded = player()
    lobbies.receive(reloaded.client, { type: 'join', code, token })
    assert.equal(reloaded.last('lobby')?.lobby.you, 0)
    lobbies.receive(reloaded.client, { type: 'start' })
    assert.ok(reloaded.last('match'), 'still the host')
  })

  it('closes when the host leaves before the start, and tells the guest', () => {
    const { lobbies, host, code } = setUp()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code, token: null })
    lobbies.receive(host.client, { type: 'leave' })
    assert.equal(guest.last('refused')?.reason, 'closed')
    const late = player()
    lobbies.receive(late.client, { type: 'join', code, token: null })
    assert.equal(late.last('refused')?.reason, 'not-found')
  })
})

describe('a running match', () => {
  it('sends each player their own ships ten times a second, and obeys their orders', () => {
    const { lobbies, wait, host, code } = setUp()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code, token: null })
    lobbies.receive(host.client, { type: 'start' })
    wait(1000)
    const count = host.inbox.filter((message) => message.type === 'snapshot').length
    assert.ok(count >= 9 && count <= 12, `${count} snapshots in a second`)

    const mine = guest.last('snapshot')!.snapshot.ships
    assert.ok(mine.every((ship) => ship.team === 1))
    lobbies.receive(guest.client, { type: 'command', command: { type: 'allThrusters', shipId: mine[0].id, on: true } })
    wait(2000)
    const moved = guest.last('snapshot')!.snapshot.ships[0]
    // Two seconds at 2 g, for a team that starts out facing +z.
    assert.ok(moved.velocity.z > 35 && moved.velocity.z < 42, `${moved.velocity.z} m/s`)
  })

  it('ignores orders for the other team', () => {
    const { lobbies, wait, host, code } = setUp()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code, token: null })
    lobbies.receive(host.client, { type: 'start' })
    wait(200)
    const target = host.last('snapshot')!.snapshot.ships[0]
    lobbies.receive(guest.client, { type: 'command', command: { type: 'allThrusters', shipId: target.id, on: true } })
    wait(1000)
    assert.equal(host.last('snapshot')!.snapshot.ships[0].velocity.z, 0)
  })

  it('carries on while a player is away, and sends them everything again when they return', () => {
    const { lobbies, wait, host, code } = setUp()
    const { token } = host.last('lobby')!.lobby
    lobbies.receive(host.client, { type: 'start' })
    wait(3000)
    lobbies.disconnect(host.client)
    wait(1000)
    const back = player()
    lobbies.receive(back.client, { type: 'join', code, token })
    wait(200)
    const first = back.inbox.find((message) => message.type === 'snapshot') as Of<'snapshot'>
    assert.ok(first.snapshot.time > 3.5)
    assert.ok(first.snapshot.rocks.length > 0, 'the rocks were sent again')
  })

  it('lets the ships of a player who drops out carry on with their orders', () => {
    const { lobbies, wait, host, code } = setUp()
    const { token } = host.last('lobby')!.lobby
    lobbies.receive(host.client, { type: 'start' })
    wait(200)
    const [{ id }] = host.last('snapshot')!.snapshot.ships
    for (const weapon of ['autocannon', 'ciws'] as const)
      lobbies.receive(host.client, { type: 'command', command: { type: 'weapon', shipId: id, weapon, on: false } })
    wait(1000)
    assert.deepEqual(host.last('snapshot')!.snapshot.ships[0].weaponsFree, { autocannon: false, ciws: false })
    lobbies.disconnect(host.client)
    const back = player()
    lobbies.receive(back.client, { type: 'join', code, token })
    wait(200)
    assert.deepEqual(back.last('snapshot')!.snapshot.ships[0].weaponsFree, { autocannon: false, ciws: false })
  })

  it('gives a lone host an enemy that moves by itself, and hands it over if a second player arrives', () => {
    const { lobbies, wait, host, code } = setUp()
    lobbies.receive(host.client, { type: 'start' })
    wait(30_000)
    const late = player()
    lobbies.receive(late.client, { type: 'join', code, token: null })
    assert.equal(late.last('match')?.team, 1)
    wait(200)
    const { ships } = late.last('snapshot')!.snapshot
    assert.ok(ships.every((ship) => Math.hypot(ship.velocity.x, ship.velocity.y, ship.velocity.z) > 20))
    // From here on, the ships do only what the new player says.
    for (const { id } of ships)
      lobbies.receive(late.client, { type: 'command', command: { type: 'autopilot', shipId: id, mode: 'off' } })
    wait(5000)
    assert.ok(late.last('snapshot')!.snapshot.ships.every((ship) => ship.nav.autopilot === 'off'))
  })

  it('is forgotten once everyone has been gone for a while', () => {
    const { lobbies, wait, host } = setUp()
    lobbies.receive(host.client, { type: 'start' })
    lobbies.disconnect(host.client)
    assert.equal(lobbies.count(), 1)
    wait(6 * 60_000)
    assert.equal(lobbies.count(), 0)
  })
})
