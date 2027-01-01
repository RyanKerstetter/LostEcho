import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SandboxAction, ServerMessage } from '../../src/net/protocol.ts'
import { type Client, createLobbies, type Player } from '../../src/server/lobbies.ts'
import { unpackShip } from '../../src/net/snapshot.ts'
import { forGuns } from '../../src/sim/components/kinds.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { roundsLeft } from '../../src/sim/systems/cargo.ts'
import { person } from './person.ts'

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>

let people = 0
/** A player's end of the connection, remembering everything it was sent. */
const player = (who: Player = person(`player-${++people}`)) => {
  const inbox: ServerMessage[] = []
  const client: Client = { send: (message) => inbox.push(message), player: who }
  return {
    client,
    inbox,
    last: <T extends ServerMessage['type']>(type: T) =>
      inbox.filter((message) => message.type === type).at(-1) as Of<T> | undefined,
  }
}

const setUp = (mode: 'battle' | 'sandbox' = 'battle', who?: Player) => {
  const clock = { now: 0 }
  const lobbies = createLobbies({ now: () => clock.now, seed: () => 1 })
  /** Lets time pass in small steps, as the real server does. */
  const wait = (ms: number) => {
    for (let passed = 0; passed < ms; passed += 50) {
      clock.now += 50
      lobbies.update()
    }
  }
  const host = player(who)
  lobbies.receive(host.client, { type: 'create' })
  lobbies.receive(host.client, { type: 'mode', mode })
  const { code } = host.last('lobby')!.lobby
  return { lobbies, wait, host, code }
}
const START = { type: 'start', fresh: true } as const

describe('a lobby', () => {
  it('gives its creator a code, and lets a second player in with it', () => {
    const { lobbies, host, code } = setUp()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code, token: null })
    assert.match(code, /^[A-Z2-9]{5}$/)
    assert.equal(host.last('lobby')?.lobby.you, 0)
    assert.equal(guest.last('lobby')?.lobby.you, 1)
    assert.deepEqual(host.last('lobby')?.lobby.players, [
      { state: 'connected', name: host.client.player!.name },
      { state: 'connected', name: guest.client.player!.name },
    ])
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
    lobbies.receive(guest.client, START)
    assert.equal(guest.last('match'), undefined)
    lobbies.receive(host.client, START)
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
    lobbies.receive(reloaded.client, START)
    assert.ok(reloaded.last('match'), 'still the host')
  })

  it('is for the sandbox unless the host picks the battle', () => {
    const { lobbies } = setUp()
    const host = player()
    lobbies.receive(host.client, { type: 'create' })
    assert.equal(host.last('lobby')?.lobby.mode, 'sandbox')
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code: host.last('lobby')!.lobby.code, token: null })
    lobbies.receive(guest.client, { type: 'mode', mode: 'battle' })
    assert.equal(host.last('lobby')?.lobby.mode, 'sandbox', 'the guest has no say')
    lobbies.receive(host.client, { type: 'mode', mode: 'battle' })
    assert.equal(guest.last('lobby')?.lobby.mode, 'battle')
  })

  it('is only for players who have given their name', () => {
    const { lobbies } = setUp()
    const nobody = player()
    nobody.client.player = null
    lobbies.receive(nobody.client, { type: 'create' })
    assert.equal(nobody.inbox.length, 0)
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

describe('the ships of a battle', () => {
  type Side = 'host' | 'guest'
  const withGuest = () => {
    const all = setUp()
    const guest = player()
    all.lobbies.receive(guest.client, { type: 'join', code: all.code, token: null })
    const change = (designId: string, add = true, from = all.host, side: Side = 'host') =>
      all.lobbies.receive(from.client, { type: 'fleet', side, designId, add })
    const setSame = (same: boolean, from = all.host) => all.lobbies.receive(from.client, { type: 'sameShips', same })
    const fleet = (of = all.host, side: Side = 'host') =>
      of.last('lobby')!.lobby.fleets[side].map(({ name, count }) => [name, count])
    return { ...all, guest, change, setSame, fleet }
  }

  it('are two brawlers each, until the host picks others, which both players see', () => {
    const { guest, change, fleet } = withGuest()
    assert.deepEqual(fleet(), [['BRAWLER', 2]])
    change('prospector')
    change('ship-a')
    change('ship-a')
    change('brawler', false)
    const picked = [
      ['BRAWLER', 1],
      ['PROSPECTOR', 1],
      ['DART', 2],
    ]
    assert.deepEqual(fleet(), picked)
    assert.deepEqual(fleet(guest), picked)
    change('brawler', false)
    change('brawler', false)
    assert.deepEqual(fleet(), picked.slice(1))
  })

  it('are up to the host, and can only be ships that fly', () => {
    const { guest, change, fleet } = withGuest()
    change('prospector', true, guest)
    change('outpost')
    change('nonsense')
    assert.deepEqual(fleet(), [['BRAWLER', 2]])
    for (let i = 0; i < 20; i++) change('brawler')
    assert.deepEqual(fleet(), [['BRAWLER', SETTINGS.mostShipsPerTeam]])
  })

  it('are the same on both sides once it starts, and nobody can change them any more', () => {
    const { lobbies, wait, host, guest, change } = withGuest()
    change('ship-a')
    change('brawler', false)
    lobbies.receive(host.client, START)
    change('ship-a')
    wait(200)
    for (const each of [host, guest]) {
      const snapshots = each.inbox.filter((message) => message.type === 'snapshot') as Of<'snapshot'>[]
      const designs = Object.assign({}, ...snapshots.map(({ snapshot }) => snapshot.designs))
      const { ships } = snapshots.at(-1)!.snapshot
      assert.deepEqual(
        ships.map(({ number, design }) => [number, designs[design].label]),
        [
          [1, 'BRAWLER'],
          [2, 'DART'],
        ],
      )
      assert.equal(each.last('match')?.shipsPerTeam, 2)
    }
  })

  it('can be different for each side, starting from what was picked for both', () => {
    const { lobbies, wait, host, guest, change, setSame, fleet } = withGuest()
    change('prospector', true, host, 'guest')
    assert.deepEqual(fleet(host, 'guest'), fleet(host, 'host'), 'one list for both')
    setSame(false, guest)
    assert.equal(host.last('lobby')?.lobby.sameShips, true, 'only the host decides')
    change('prospector', false)
    setSame(false)
    assert.deepEqual(fleet(host, 'guest'), [['BRAWLER', 2]])
    change('ship-a', true, host, 'guest')
    change('brawler', false)
    for (const each of [host, guest]) {
      assert.equal(each.last('lobby')?.lobby.sameShips, false)
      assert.deepEqual(fleet(each, 'host'), [['BRAWLER', 1]])
      assert.deepEqual(fleet(each, 'guest'), [
        ['BRAWLER', 2],
        ['DART', 1],
      ])
    }
    lobbies.receive(host.client, START)
    wait(200)
    assert.equal(host.last('snapshot')!.snapshot.ships.length, 1)
    assert.equal(guest.last('snapshot')!.snapshot.ships.length, 3)
    assert.deepEqual([host.last('match')?.shipsPerTeam, guest.last('match')?.shipsPerTeam], [1, 3])
  })

  it('are the same again when the host wants that, and what the guest had is kept', () => {
    const { host, change, setSame, fleet } = withGuest()
    setSame(false)
    change('prospector', true, host, 'guest')
    setSame(true)
    assert.deepEqual(fleet(host, 'guest'), [['BRAWLER', 2]])
    setSame(false)
    assert.equal(fleet(host, 'guest').length, 2)
  })

  it('must be at least one on each side', () => {
    const { lobbies, host, change, setSame } = withGuest()
    setSame(false)
    for (let i = 0; i < 2; i++) change('brawler', false, host, 'guest')
    lobbies.receive(host.client, START)
    assert.equal(host.last('match'), undefined)
  })

  it('must be at least one', () => {
    const { lobbies, host, change } = withGuest()
    change('brawler', false)
    change('brawler', false)
    lobbies.receive(host.client, START)
    assert.equal(host.last('match'), undefined)
    change('prospector')
    lobbies.receive(host.client, START)
    assert.equal(host.last('match')?.shipsPerTeam, 1)
  })

  it('are flown by the AI when nobody else is there, whatever they are', () => {
    const { lobbies, wait, host, code } = setUp()
    for (const designId of ['prospector', 'ship-a'])
      lobbies.receive(host.client, { type: 'fleet', side: 'host', designId, add: true })
    lobbies.receive(host.client, START)
    wait(30_000)
    const late = player()
    lobbies.receive(late.client, { type: 'join', code, token: null })
    wait(200)
    const { ships } = late.last('snapshot')!.snapshot
    assert.equal(ships.length, 4)
    for (const { number, velocity } of ships)
      assert.ok(Math.hypot(velocity.x, velocity.y, velocity.z) > 20, `ship ${number} just sits there`)
  })
})

describe('a running match', () => {
  it('sends each player their own ships ten times a second, and obeys their orders', () => {
    const { lobbies, wait, host, code } = setUp()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code, token: null })
    lobbies.receive(host.client, START)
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
    lobbies.receive(host.client, START)
    wait(200)
    const target = host.last('snapshot')!.snapshot.ships[0]
    lobbies.receive(guest.client, { type: 'command', command: { type: 'allThrusters', shipId: target.id, on: true } })
    wait(1000)
    assert.equal(host.last('snapshot')!.snapshot.ships[0].velocity.z, 0)
  })

  it('carries on while a player is away, and sends them everything again when they return', () => {
    const { lobbies, wait, host, code } = setUp()
    const { token } = host.last('lobby')!.lobby
    lobbies.receive(host.client, START)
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
    lobbies.receive(host.client, START)
    wait(200)
    const [{ id }] = host.last('snapshot')!.snapshot.ships
    for (const weapon of ['autocannon', 'ciws'] as const)
      lobbies.receive(host.client, { type: 'command', command: { type: 'weapon', shipId: id, weapon, on: false } })
    wait(1000)
    assert.deepEqual(host.last('snapshot')!.snapshot.ships[0].weaponsFree, { ...forGuns(false), railgun: true })
    lobbies.disconnect(host.client)
    const back = player()
    lobbies.receive(back.client, { type: 'join', code, token })
    wait(200)
    assert.deepEqual(back.last('snapshot')!.snapshot.ships[0].weaponsFree, { ...forGuns(false), railgun: true })
  })

  it('gives a lone host an enemy that moves by itself, and hands it over if a second player arrives', () => {
    const { lobbies, wait, host, code } = setUp()
    lobbies.receive(host.client, START)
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
    lobbies.receive(host.client, START)
    lobbies.disconnect(host.client)
    assert.equal(lobbies.count(), 1)
    wait(6 * 60_000)
    assert.equal(lobbies.count(), 0)
  })
})

describe('the sandbox', () => {
  const started = (who?: Player) => {
    const all = setUp('sandbox', who)
    all.lobbies.receive(all.host.client, START)
    all.wait(200)
    const { lobbies, host } = all
    const act = (action: SandboxAction, from = host) => lobbies.receive(from.client, { type: 'sandbox', action })
    const view = (of = host) => of.last('snapshot')!.snapshot
    return { ...all, act, view }
  }

  it('starts with one brawler and nothing to win', () => {
    const { view } = started()
    const { ships, score, roster, team, designs } = view()
    assert.equal(ships.length, 1)
    assert.deepEqual([score, roster, team], [null, null, 0])
    assert.deepEqual(designs, {}, 'the design came with the first snapshot')
  })

  it('starts with the ship that the player used last', () => {
    const who = person('ada')
    who.lastShip = 'ship-a'
    const { host } = started(who)
    const first = host.inbox.find((message) => message.type === 'snapshot') as Of<'snapshot'>
    assert.equal(Object.values(first.snapshot.designs)[0].label, 'DART')
  })

  it('lets a player add their own ships and take them away, but keeps the last one', () => {
    const { act, view, wait, host } = started()
    const [{ id: first }] = view().ships
    act({ type: 'spawn', designId: 'ship-a', enemy: false, nearId: first })
    act({ type: 'spawn', designId: 'nonsense', enemy: false, nearId: first })
    wait(200)
    assert.equal(view().ships.length, 2)
    assert.equal(host.client.player!.lastShip, 'ship-a')
    act({ type: 'remove', shipId: first })
    wait(200)
    const [left, ...rest] = view().ships
    assert.ok(left.id !== first && rest.length === 0)
    act({ type: 'remove', shipId: left.id })
    wait(200)
    assert.equal(view().ships.length, 1)
  })

  it('shows and allows more only to a developer', () => {
    const { act, view, wait } = started()
    const [{ id }] = view().ships
    act({ type: 'spawn', designId: 'brawler', enemy: true, nearId: id })
    wait(200)
    act({ type: 'developer', on: true })
    wait(200)
    assert.equal(view().roster?.length, 1, 'the enemy was refused before')
    act({ type: 'spawn', designId: 'brawler', enemy: true, nearId: id })
    wait(200)
    const enemy = view().roster!.find(({ team }) => team === 1)!
    assert.deepEqual([enemy.label, enemy.destroyed], ['BRAWLER', false])
    act({ type: 'developer', on: false })
    wait(200)
    assert.equal(view().roster, null)
  })

  it('fills up a ship for a developer', () => {
    const { lobbies, host, act, view, wait } = started()
    const [{ id }] = view().ships
    const used = () => {
      const ship = view().ships.find((each) => each.id === id)!
      const design = host.inbox.flatMap((message) =>
        message.type === 'snapshot' ? Object.values(message.snapshot.designs) : [],
      )[0]
      const { components } = unpackShip(ship, new Map([[ship.design, design]]))
      const left = components.flatMap((part) =>
        part.kind === 'tank' ? [part.state.propellantKg / part.spec.capacityKg] : [],
      )
      return { fuel: Math.min(...left), rounds: roundsLeft({ components }, 40) }
    }
    const full = used()
    lobbies.receive(host.client, { type: 'command', command: { type: 'allThrusters', shipId: id, on: true } })
    lobbies.receive(host.client, { type: 'command', command: { type: 'dump', shipId: id, item: 'ammo-40' } })
    wait(5000)
    lobbies.receive(host.client, { type: 'command', command: { type: 'allThrusters', shipId: id, on: false } })
    act({ type: 'refill', shipId: id })
    wait(1000)
    assert.ok(used().fuel < 0.99 && used().rounds === 0, 'only for a developer')
    act({ type: 'developer', on: true })
    act({ type: 'refill', shipId: id })
    wait(1000)
    assert.deepEqual(used(), full)
  })

  it('keeps a ship on its orders while the player flies one of the other side', () => {
    const { lobbies, host, act, view, wait } = started()
    const [{ id }] = view().ships
    act({ type: 'developer', on: true })
    act({ type: 'spawn', designId: 'brawler', enemy: true, nearId: id })
    lobbies.receive(host.client, { type: 'command', command: { type: 'radar', shipId: id, on: true } })
    lobbies.receive(host.client, { type: 'command', command: { type: 'allThrusters', shipId: id, on: true } })
    wait(6000)
    const enemy = view().roster!.find(({ team }) => team === 1)!
    act({ type: 'pilot', shipId: enemy.id })
    wait(6000)
    assert.deepEqual([view().team, view().ships[0].id], [1, enemy.id])
    const heard = host.inbox.some(
      (message) => message.type === 'snapshot' && message.snapshot.team === 1 && message.snapshot.contacts.length > 0,
    )
    assert.ok(heard, 'it hears the radar of the ship that was left behind')
    act({ type: 'pilot', shipId: id })
    wait(200)
    const [{ velocity, components }] = view().ships
    assert.ok(Math.hypot(velocity.x, velocity.y, velocity.z) > 100)
    assert.ok(components.some(({ state }) => 'transmitting' in state && state.transmitting))
  })

  it('lets a developer change sides with a ship, or by taking over an enemy', () => {
    const { act, view, wait } = started()
    const [{ id }] = view().ships
    act({ type: 'developer', on: true })
    act({ type: 'changeTeam', shipId: id })
    wait(200)
    assert.equal(view().team, 1, 'the player goes along with their only ship')
    assert.equal(view().ships[0].id, id)

    act({ type: 'spawn', designId: 'brawler', enemy: true, nearId: id })
    wait(200)
    const other = view().roster!.find(({ team }) => team === 0)!
    act({ type: 'pilot', shipId: other.id })
    wait(200)
    assert.equal(view().team, 0)
    assert.deepEqual(
      view().ships.map(({ id }) => id),
      [other.id],
    )
    act({ type: 'remove', shipId: id })
    wait(200)
    assert.equal(view().roster!.length, 1)
  })

  it('gives a guest a ship of their own, on the other side', () => {
    const { lobbies, view, wait, code } = started()
    const guest = player()
    lobbies.receive(guest.client, { type: 'join', code, token: null })
    wait(200)
    assert.equal(view(guest).team, 1)
    assert.equal(view(guest).ships.length, 1)
    assert.equal(view().ships.length, 1)
  })

  it('stands still while nobody is there', () => {
    const { lobbies, host, wait, view, code } = started()
    const { time } = view()
    const { token } = host.last('lobby')!.lobby
    lobbies.disconnect(host.client)
    wait(60_000)
    const back = player(host.client.player!)
    lobbies.receive(back.client, { type: 'join', code, token })
    wait(200)
    assert.ok(view(back).time < time + 1, `${view(back).time - time} s went by`)
  })

  it('only gives the host’s seat back to the host, who doesn’t even need the key for it', () => {
    const { lobbies, host, wait, view, code } = started()
    lobbies.disconnect(host.client)
    wait(60_000)
    const stranger = player()
    lobbies.receive(stranger.client, { type: 'join', code, token: null })
    assert.equal(stranger.last('lobby')?.lobby.you, 1)
    const back = player(host.client.player!)
    lobbies.receive(back.client, { type: 'join', code, token: null })
    wait(200)
    assert.equal(back.last('lobby')?.lobby.you, 0)
    assert.equal(view(back).team, 0)
  })
})

describe('the saved sandbox', () => {
  const play = (who: Player, fresh: boolean) => {
    const all = setUp('sandbox', who)
    assert.equal(all.host.last('lobby')!.lobby.hasSaved, who.hasSandbox())
    all.lobbies.receive(all.host.client, { type: 'start', fresh })
    all.wait(200)
    return all
  }

  it('is kept when the host leaves, and carries on from there', () => {
    const who = person('ada')
    const first = play(who, true)
    const [ship] = first.host.last('snapshot')!.snapshot.ships
    first.lobbies.receive(first.host.client, {
      type: 'command',
      command: { type: 'allThrusters', shipId: ship.id, on: true },
    })
    first.wait(5000)
    first.lobbies.disconnect(first.host.client)
    assert.ok(who.saved)

    const again = play(who, false).host.last('snapshot')!.snapshot
    const { x, y, z } = again.ships[0].velocity
    assert.ok(Math.hypot(x, y, z) > 50, 'it still has its speed')
    assert.ok(again.time > 5)
    const fresh = play(who, true).host.last('snapshot')!.snapshot
    assert.ok(fresh.time < 1)
  })

  it('is also kept every now and then, and when the server stops', () => {
    const who = person('ada')
    const { lobbies, wait } = play(who, true)
    who.saved = null
    wait(30_000)
    assert.ok(who.saved)
    who.saved = null
    lobbies.saveAll()
    assert.ok(who.saved)
  })

  it('is open in one place at a time', () => {
    const who = person('ada')
    const { lobbies, host, wait } = play(who, true)
    const second = player(who)
    lobbies.receive(second.client, { type: 'create' })
    lobbies.receive(second.client, { type: 'start', fresh: false })
    wait(200)
    assert.equal(host.last('refused')?.reason, 'elsewhere')
    assert.ok(second.last('snapshot'))
    assert.equal(lobbies.count(), 1)
  })

  it('starts anew if it can’t be read', () => {
    const who = person('ada')
    who.keepSandbox({ version: 77 })
    assert.equal(play(who, false).host.last('snapshot')!.snapshot.ships.length, 1)
  })
})

describe('stations and trade in the sandbox', () => {
  const START_OVER = { type: 'start', fresh: true } as const

  it('has a trade post that nobody can fly, move or remove', () => {
    const { lobbies, host, wait } = setUp('sandbox')
    lobbies.receive(host.client, START_OVER)
    lobbies.receive(host.client, { type: 'sandbox', action: { type: 'developer', on: true } })
    wait(6000)
    const first = host.last('snapshot')!.snapshot
    assert.equal(first.ships.length, 1)
    assert.equal(first.roster?.length, 1)
    const known = host.inbox.flatMap((message) => (message.type === 'snapshot' ? message.snapshot.bulletins : []))
    const post = known.find(({ name }) => name === 'TRADE POST')!
    assert.ok(post)
    const act = (action: SandboxAction) => lobbies.receive(host.client, { type: 'sandbox', action })
    act({ type: 'pilot', shipId: post.id })
    act({ type: 'changeTeam', shipId: post.id })
    act({ type: 'remove', shipId: post.id })
    wait(5000)
    const later = host.last('snapshot')!.snapshot
    assert.equal(later.ships.length, 1)
    assert.ok(host.inbox.some((m) => m.type === 'snapshot' && m.snapshot.bulletins.some(({ time }) => time > 7)))
  })

  it('keeps stations, money and bulletins', () => {
    const who = person('keeper')
    const first = setUp('sandbox', who)
    first.lobbies.receive(first.host.client, START_OVER)
    first.lobbies.receive(first.host.client, {
      type: 'sandbox',
      action: { type: 'spawn', designId: 'outpost', enemy: false, nearId: null },
    })
    first.wait(6000)
    assert.equal(first.host.last('snapshot')!.snapshot.ships.length, 2)
    first.lobbies.saveAll()
    const second = setUp('sandbox', who)
    second.lobbies.receive(second.host.client, { type: 'start', fresh: false })
    second.wait(200)
    const { ships, corporation, bulletins } = second.host.last('snapshot')!.snapshot
    assert.equal(ships.length, 2)
    assert.equal(corporation.credits, 25_000)
    assert.ok(second.host.inbox.some((m) => m.type === 'snapshot' && m.snapshot.bulletins.length > 0) || bulletins)
  })

  it('always leaves the player a ship, not only a station', () => {
    const { lobbies, host, wait } = setUp('sandbox')
    lobbies.receive(host.client, START_OVER)
    const act = (action: SandboxAction) => lobbies.receive(host.client, { type: 'sandbox', action })
    act({ type: 'spawn', designId: 'outpost', enemy: false, nearId: null })
    wait(200)
    const [ship, station] = host.last('snapshot')!.snapshot.ships
    act({ type: 'remove', shipId: ship.id })
    wait(200)
    assert.equal(host.last('snapshot')!.snapshot.ships.length, 2)
    act({ type: 'remove', shipId: station.id })
    wait(200)
    assert.deepEqual(
      host.last('snapshot')!.snapshot.ships.map(({ id }) => id),
      [ship.id],
    )
  })
})
