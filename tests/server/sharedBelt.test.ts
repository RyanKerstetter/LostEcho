import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SandboxAction, ServerMessage } from '../../src/net/protocol.ts'
import type { Snapshot } from '../../src/net/snapshot.ts'
import type { Client, Player } from '../../src/server/lobbies.ts'
import { createSharedBelt } from '../../src/server/sharedBelt.ts'
import type { Command } from '../../src/sim/commands.ts'
import { hurt } from '../../src/sim/damage/integrity.ts'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'
import { mixOf } from '../../src/sim/minerals.ts'
import type { OpenBelt } from '../../src/sim/openBelt.ts'
import { isStation, type Ship } from '../../src/sim/ship.ts'
import { contentsOf, storeOre } from '../../src/sim/systems/cargo.ts'
import { isTrader } from '../../src/sim/trade/tradePost.ts'
import { person } from './person.ts'

const MIX = mixOf({ iron: 0.6, nickel: 0.1, rock: 0.3 })

/** A belt on a server, with a disk that outlives it. */
function setUp(disk = { saved: null as unknown }) {
  const clock = { now: 0 }
  const file = {
    load: () => disk.saved,
    keep: (saved: unknown) => (disk.saved = JSON.parse(JSON.stringify(saved))),
  }
  const belt = createSharedBelt({ now: () => clock.now, seed: () => 7, file })
  const wait = (seconds: number) => {
    for (let passed = 0; passed < seconds * 1000; passed += 50) {
      clock.now += 50
      belt.update()
    }
  }
  const enter = (who: Player) => {
    const inbox: ServerMessage[] = []
    const client: Client = { send: (message) => inbox.push(message), player: who }
    belt.enter(client, who)
    const last = (): Snapshot => {
      const found = inbox.findLast((message) => message.type === 'snapshot')
      assert.ok(found, 'a snapshot was sent')
      return found.snapshot
    }
    const { team } = inbox.find((message) => message.type === 'match')!
    return {
      client,
      inbox,
      team,
      last,
      ships: () => belt.world.ships.filter((ship) => ship.team === team),
      order: (command: Omit<Command, 'shipId'> & Record<string, unknown>, shipId?: number) =>
        belt.receive(client, {
          type: 'command',
          command: { ...command, shipId: shipId ?? belt.world.ships.find((ship) => ship.team === team)!.id } as Command,
        }),
      act: (action: SandboxAction) => belt.receive(client, { type: 'sandbox', action }),
      leave: () => belt.leave(client),
    }
  }
  return { belt, wait, enter, disk, clock }
}
const BUILD = { type: 'spawn', designId: 'outpost', enemy: false, nearId: null } as const
const ADD = { type: 'spawn', designId: 'brawler', enemy: false, nearId: null } as const

describe('the shared belt', () => {
  it('has every player in it, each with a ship of their own, well away from each other', () => {
    const { belt, wait, enter } = setUp()
    const [ann, bob] = [enter(person('ann')), enter(person('bob'))]
    assert.notEqual(ann.team, bob.team)
    assert.deepEqual([ann.ships().length, bob.ships().length], [1, 1])
    assert.ok(distance(ann.ships()[0].position, bob.ships()[0].position) > 20_000)
    wait(1.5)
    assert.deepEqual(
      ann.last().ships.map(({ id }) => id),
      ann.ships().map(({ id }) => id),
    )
    assert.ok(ann.last().time > 1)
    assert.equal(ann.last().score, null)
    const match = ann.inbox.find((message) => message.type === 'match')!
    assert.deepEqual([match.mode, match.shipsPerTeam], ['belt', 3])
    assert.equal(belt.count(), 2)
  })

  it('obeys players only when it is about their own ships', () => {
    const { enter } = setUp()
    const [ann, bob] = [enter(person('ann')), enter(person('bob'))]
    ann.order({ type: 'allThrusters', on: true }, bob.ships()[0].id)
    ann.order({ type: 'radar', on: true })
    const on = (ship: ReturnType<typeof ann.ships>[number], kind: string) =>
      ship.components.some(
        (part) =>
          part.kind === kind &&
          ('on' in part.state ? part.state.on : 'transmitting' in part.state && part.state.transmitting),
      )
    assert.equal(on(bob.ships()[0], 'thruster'), false)
    assert.equal(on(ann.ships()[0], 'radar'), true)
  })

  it('lets players fight each other', () => {
    const { wait, enter } = setUp()
    const [ann, bob] = [enter(person('ann')), enter(person('bob'))]
    const [mine] = ann.ships()
    const [theirs] = bob.ships()
    theirs.position = { ...mine.position, z: mine.position.z - 2500 }
    mine.orientation = { x: 0, y: 0, z: 0, w: 1 }
    ann.order({ type: 'radar', on: true })
    wait(6)
    const contact = ann.last().seen[0]?.contactId
    assert.ok(contact, 'the other ship is in sight')
    ann.order({ type: 'target', contactId: contact })
    ann.order({ type: 'lock', on: true })
    ann.order({ type: 'noseOn', on: true })
    for (let i = 0; i < 30 && !theirs.lastHit; i++) wait(1)
    assert.ok(theirs.lastHit)
  })

  it('has poorer rocks for everyone once somebody has mined them, for good', () => {
    const first = setUp()
    const ann = first.enter(person('ann'))
    const rocks = first.belt.world.rocks as OpenBelt
    const [one] = [...rocks].filter(({ radiusM }) => radiusM < 20)
    rocks.mine(one, one.reserveKg)
    first.belt.saveAll()
    assert.ok(ann)
    const second = setUp(first.disk)
    second.enter(person('bob'))
    const again = second.belt.world.rocks as OpenBelt
    again.loadAround([one.position])
    assert.deepEqual(again.get(one.id), one)
    assert.ok(one.mix.rock > one.fresh.rock)
  })
})

describe('ships in the shared belt', () => {
  it('stay for a minute after their player has left, and then are safe', () => {
    const { wait, enter } = setUp()
    const [ann, bob] = [enter(person('ann')), enter(person('bob'))]
    ann.leave()
    wait(50)
    assert.equal(ann.ships().length, 1)
    wait(15)
    assert.equal(ann.ships().length, 0)
    assert.equal(bob.ships().length, 1)
  })

  it('are where they were when the player comes back, with everything on board', () => {
    const { belt, wait, enter } = setUp()
    const who = person('ann')
    enter(person('bob'))
    const ann = enter(who)
    const [ship] = ann.ships()
    ship.velocity = vec3(0, 40, 0)
    storeOre(ship, '1,2,3', MIX, 500)
    wait(2)
    const chart = belt.world.pictures[ann.team].chart
    const [rock] = [...chart]
    assert.ok(rock)
    ann.order({ type: 'saveRock', rockId: rock.id, saved: true })
    ann.leave()
    wait(61)
    const { position, velocity } = ship
    wait(600)
    const again = enter(who)
    const [back] = again.ships()
    assert.notEqual(back, ship)
    assert.ok(distance(back.position, position) < 50, `${distance(back.position, position)} m away`)
    assert.deepEqual(back.velocity, velocity)
    assert.deepEqual(contentsOf(back), contentsOf(ship))
    assert.equal(belt.world.pictures[again.team].chart.get(rock.id)?.saved, true)
    wait(0.5)
    assert.ok(again.last().rocks.length + again.inbox.length > 0)
  })

  it('have what their asteroid has now, if they are from when every asteroid had a bit of everything', () => {
    const { belt, wait, enter } = setUp()
    const who = person('ann')
    enter(person('bob'))
    const ann = enter(who)
    const [ship] = ann.ships()
    const rocks = belt.world.rocks as OpenBelt
    const [rock] = [...rocks].filter(({ takenKg }) => takenKg === 0)
    rocks.mine(rock, 0.3 * rock.reserveKg)
    const old = mixOf({ iron: 0.2, nickel: 0.01, silicon: 0.2, ice: 0.1, rock: 0.49 })
    storeOre(ship, rock.id, old, 500)
    const { chart } = belt.world.pictures[ann.team]
    chart.put({ ...rock, survey: { mix: old, massKg: 5, takenKg: 0 }, saved: true })
    ann.leave()
    wait(61)
    const again = enter(who)
    const ore = contentsOf(again.ships()[0]).find((item) => item.type === 'ore')
    assert.deepEqual([ore?.kg, ore?.mix], [500, rock.fresh])
    const { survey } = belt.world.pictures[again.team].chart.get(rock.id)!
    assert.deepEqual(survey, { mix: rock.mix, massKg: rock.massKg, takenKg: rock.takenKg })
  })

  it('carry on with their orders if the player is back in time', () => {
    const { wait, enter } = setUp()
    const who = person('ann')
    enter(person('bob'))
    const ann = enter(who)
    ann.order({ type: 'waypoint', position: { ...ann.ships()[0].position, y: 90_000 } })
    ann.order({ type: 'autopilot', mode: 'go' })
    ann.leave()
    wait(20)
    const again = enter(who)
    assert.equal(again.team, ann.team)
    assert.equal(again.ships()[0].nav.autopilot, 'go')
    wait(0.5)
    assert.equal(Object.keys(again.inbox.find((message) => message.type === 'snapshot')!.snapshot.designs).length, 1)
  })

  it('can’t get out of a fight that way', () => {
    const { belt, wait, enter } = setUp()
    const [ann] = [enter(person('ann')), enter(person('bob'))]
    const hit = () => (ann.ships()[0].lastHit = { time: belt.world.time, from: vec3(0, 0, 1), weapon: 'autocannon' })
    wait(1)
    ann.leave()
    wait(50)
    hit()
    wait(100)
    assert.equal(ann.ships().length, 1, 'only two minutes after the last shot')
    wait(30)
    assert.equal(ann.ships().length, 0)
  })

  it('come and go as the player likes, up to three, but there is always one', () => {
    const { wait, enter } = setUp()
    const ann = enter(person('ann'))
    for (let i = 0; i < 4; i++) ann.act(ADD)
    assert.equal(ann.ships().length, 3)
    wait(1)
    for (let i = 0; i < 4; i++) ann.act({ type: 'remove', shipId: ann.ships()[0].id })
    assert.equal(ann.ships().length, 1)
    ann.act({ ...ADD, enemy: true })
    ann.act({ type: 'developer', on: true })
    ann.act({ type: 'refill', shipId: ann.ships()[0].id })
    assert.equal(ann.ships().length, 1)
  })

  it('can’t be taken away or called in during a fight', () => {
    const { belt, wait, enter } = setUp()
    const ann = enter(person('ann'))
    ann.act(ADD)
    wait(1)
    ann.ships()[0].lastHit = { time: belt.world.time, from: vec3(0, 0, 1), weapon: 'autocannon' }
    wait(1)
    ann.act({ type: 'remove', shipId: ann.ships()[0].id })
    ann.act(ADD)
    assert.equal(ann.ships().length, 2)
    wait(130)
    ann.act({ type: 'remove', shipId: ann.ships()[0].id })
    assert.equal(ann.ships().length, 1)
  })

  it('can be replaced when all of them are lost, somewhere else', () => {
    const { wait, enter } = setUp()
    const who = person('ann')
    const ann = enter(who)
    const [lost] = ann.ships()
    lost.destroyed = true
    lost.position = vec3(900_000, 0, 0)
    ann.act(ADD)
    const added = ann.ships().find((ship) => ship !== lost)!
    assert.ok(added)
    assert.ok(distance(added.position, vec3(0, 0, 0)) < 300_000)
    added.destroyed = true
    ann.leave()
    wait(70)
    assert.equal(ann.ships().length, 0)
    const again = enter(who)
    assert.deepEqual(
      again.ships().map(({ destroyed }) => destroyed),
      [false],
    )
  })
})

describe('the time in the shared belt', () => {
  it('stops when the last player has left, and everything is saved', () => {
    const { belt, wait, enter, disk } = setUp()
    const who = person('ann')
    const ann = enter(who)
    wait(3)
    ann.leave()
    const { time } = belt.world
    assert.ok(disk.saved)
    assert.ok(who.belt)
    wait(30)
    assert.equal(belt.world.time, time)
    assert.equal(ann.ships().length, 1, 'nothing can happen to them')
    wait(40)
    assert.equal(ann.ships().length, 0)
    enter(who)
    wait(1)
    assert.ok(belt.world.time > time)
  })

  it('goes on from where it was after the server has restarted', () => {
    const first = setUp()
    const who = person('ann')
    const ann = first.enter(who)
    wait10(first)
    storeOre(ann.ships()[0], '4,5,6', MIX, 100)
    first.belt.saveAll()
    const second = setUp(first.disk)
    const again = second.enter(who)
    assert.ok(second.belt.world.time >= 10)
    assert.equal(second.belt.world.seed, first.belt.world.seed)
    assert.deepEqual(contentsOf(again.ships()[0]), contentsOf(ann.ships()[0]))
  })

  it('saves everything every now and then', () => {
    const { wait, enter, disk } = setUp()
    const who = person('ann')
    enter(who)
    wait(31)
    assert.ok(disk.saved && who.belt)
  })
})
const wait10 = ({ wait }: ReturnType<typeof setUp>) => wait(10.1)

describe('a player in the shared belt', () => {
  it('is in one window at a time', () => {
    const { belt, wait, enter } = setUp()
    const who = person('ann')
    const first = enter(who)
    const second = enter(who)
    assert.equal(first.inbox.at(-1)?.type, 'refused')
    assert.equal(belt.has(first.client), false)
    assert.equal(second.ships().length, 1)
    belt.leave(first.client)
    wait(70)
    assert.equal(second.ships().length, 1, 'the old window has no say any more')
  })

  it('starts with a miner, and after that with the ship that they used last', () => {
    const { belt, wait, enter } = setUp()
    const ann = person('ann')
    ann.lastShip = 'ship-a'
    const first = enter(ann)
    assert.equal(first.ships()[0].design.id, 'prospector')
    first.act({ ...ADD, designId: 'ship-a' })
    for (const ship of first.ships()) ship.destroyed = true
    first.leave()
    wait(61)
    assert.equal(belt.count(), 0)
    assert.equal(enter(ann).ships()[0].design.id, 'ship-a')
  })
})

describe('stations in the shared belt', () => {
  const stationOf = ({ ships }: { ships(): Ship[] }) => ships().find(isStation)!
  const oreKg = (ship: Ship) => contentsOf(ship).reduce((sum, item) => sum + (item.type === 'ore' ? item.kg : 0), 0)

  it('are built beside a ship, one for each player on top of their ships', () => {
    const { wait, enter } = setUp()
    const ann = enter(person('ann'))
    for (const action of [ADD, ADD, ADD, BUILD, BUILD]) ann.act(action)
    assert.deepEqual([ann.ships().length, ann.ships().filter(isStation).length], [4, 1])
    wait(0.5)
    assert.equal(ann.last().ships.length, 4)
    const match = ann.inbox.find((message) => message.type === 'match')!
    assert.deepEqual([match.shipsPerTeam, match.stationsPerTeam], [3, 1])
    const { player } = ann.client
    assert.equal(player?.lastShip, 'brawler', 'the next ship isn’t a station')
    ann.act({ type: 'remove', shipId: stationOf(ann).id })
    assert.equal(ann.ships().filter(isStation).length, 0)
  })

  it('stay and go on working when their owner has left, and can’t be damaged then', () => {
    const { wait, enter, belt } = setUp()
    const who = person('ann')
    const [ann] = [enter(who), enter(person('bob'))]
    ann.act(BUILD)
    const station = stationOf(ann)
    storeOre(station, 'a', MIX, 1e6)
    ann.order({ type: 'job', recipe: 'refine', input: 'ore-a', lanes: 1, kg: null }, station.id)
    ann.leave()
    wait(70)
    assert.deepEqual(
      belt.world.ships.filter(({ team }) => team === ann.team).map(({ id }) => id),
      [station.id],
    )
    const before = oreKg(station)
    wait(20)
    assert.ok(before - oreKg(station) > 3000)
    hurt(station, station.components[0], 1e12, belt.world.rng)
    assert.equal(station.destroyed, false)

    const again = enter(who)
    assert.equal(again.team, ann.team)
    assert.equal(stationOf(again), station)
    assert.equal(again.ships().length, 2)
    wait(0.5)
    assert.ok(again.last().ships.some(({ id }) => id === station.id))
    hurt(station, station.components[0], 1e12, belt.world.rng)
    assert.equal(station.destroyed, true)
  })

  it('are still there after the server has restarted, also for those who aren’t', () => {
    const first = setUp()
    const who = person('ann')
    const ann = first.enter(who)
    ann.act(BUILD)
    const station = stationOf(ann)
    storeOre(station, 'a', MIX, 5000)
    first.belt.saveAll()
    const second = setUp(first.disk)
    second.enter(person('bob'))
    const same = second.belt.world.ships.find((ship) => isStation(ship) && !isTrader(ship))!
    assert.deepEqual(same.position, station.position)
    assert.equal(oreKg(same), 5000)
    assert.equal(same.safe, true)
    second.wait(1)
    const back = second.enter(who)
    assert.equal(stationOf(back), same)
    assert.equal(same.safe, false)
  })

  it('are nobody else’s business', () => {
    const { wait, enter, belt } = setUp()
    const [ann, bob] = [enter(person('ann')), enter(person('bob'))]
    ann.act(BUILD)
    const station = stationOf(ann)
    bob.act({ type: 'remove', shipId: station.id })
    assert.ok(belt.world.ships.includes(station))
    const [ship] = bob.ships()
    ship.position = { ...station.position, y: station.position.y + 200 }
    wait(1)
    const { contactId } = bob.last().seen[0]
    bob.order({ type: 'dockAt', contactId })
    bob.order({ type: 'dock', hostId: station.id })
    assert.equal(ship.docked, null)
  })
})

describe('money in the shared belt', () => {
  it('belongs to the player, and is kept', () => {
    const first = setUp()
    const who = person('ann')
    const ann = first.enter(who)
    const post = first.belt.world.ships.find(isTrader)!
    const [ship] = ann.ships()
    ship.position = { ...post.position, y: post.position.y + 250 }
    first.wait(5)
    const bulletin = ann.inbox
      .flatMap((message) => (message.type === 'snapshot' ? message.snapshot.bulletins : []))
      .at(-1)
    assert.equal(bulletin?.name, 'TRADE POST')
    ann.order({ type: 'dockAt', contactId: ann.last().seen[0].contactId })
    storeOre(ship, 'a', MIX, 20_000)
    ann.order({ type: 'transfer', item: 'ore-a', give: true, kg: null })
    first.wait(8)
    const { credits, earned } = ann.last().corporation
    assert.ok(earned > 500 && credits > 25_000)
    ann.leave()

    const second = setUp(first.disk)
    second.enter(person('bob'))
    const back = second.enter(who)
    second.wait(0.5)
    assert.ok(Math.abs(back.last().corporation.credits - credits) < 1)
    const known = back.inbox.flatMap((message) => (message.type === 'snapshot' ? message.snapshot.bulletins : []))
    assert.equal(known[0]?.name, 'TRADE POST', 'where the trade post is, is still known')
    assert.ok(distance(known[0].position, post.position) < 1)
  })
})
