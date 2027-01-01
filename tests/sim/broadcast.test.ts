import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'
import { getPart } from '../../src/sim/components/parts.ts'
import { broadcastReachM } from '../../src/sim/sensors/broadcast.ts'
import { createSandbox } from '../../src/sim/sandbox.ts'
import { componentsOf, createShip } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { openTradePost } from '../../src/sim/trade/tradePost.ts'
import { run, trackOf } from './battlefield.ts'
import { atOutpost, tell } from './stations.ts'

const listener = (id: number, x: number, team = 0) =>
  createShip({ id, team, number: 1, design: BRAWLER, position: vec3(x, 0, 0) })
const reach = (sender: string, receiver: string) => {
  const from = getPart(sender)
  const to = getPart(receiver)
  assert.ok(from.kind === 'radar' && 'sensitivityW' in to)
  return broadcastReachM(from, to.sensitivityW)
}

describe('broadcasts', () => {
  it('reach further with a stronger radar and a better ear', () => {
    assert.ok(reach('radar-short', 'radar-x10') < reach('radar-x10', 'radar-x10'))
    assert.ok(reach('radar-x10', 'radar-x10') > 1_000_000)
    assert.ok(reach('radar-long', 'radar-x10') > 5_000_000)
    assert.ok(reach('radar-long', 'passive-radar-2') > reach('radar-long', 'radar-x10'))
  })

  it('are heard from as far away as the same radar is when it searches', () => {
    const heard = [0.9, 1.1].map((share) =>
      ['broadcast', 'radar'].map((type) => {
        const { world, station } = atOutpost({ team: 1 })
        const [sender] = componentsOf(station, 'radar')
        const ship = listener(70, 0)
        const ear = Math.min(...componentsOf(ship, 'passiveRadar').map(({ spec }) => spec.sensitivityW), 2e-9)
        ship.position = vec3(share * broadcastReachM(sender.spec, ear), 0, 0)
        world.ships.push(ship)
        world.rocks = []
        tell(world, station, { type, on: true } as Parameters<typeof tell>[2])
        run(world, 8)
        return world.pictures[0].tracks.size > 0
      }),
    )
    assert.deepEqual(heard, [
      [true, true],
      [false, false],
    ])
  })

  it('tell everyone near enough where a station is, and nobody else', () => {
    const { world, station } = atOutpost({ team: 1 })
    const ship = listener(70, 120_000)
    world.ships.push(ship)
    run(world, 8)
    assert.equal(world.pictures[0].bulletins.size, 0, 'it is silent at first')
    assert.ok(tell(world, station, { type: 'broadcast', on: true }))
    run(world, 8)
    const [bulletin] = world.pictures[0].bulletins.values()
    assert.ok(distance(bulletin.position, station.position) < 1)
    assert.equal(bulletin.name, station.design.label)
    assert.equal(bulletin.station, true)
    assert.equal(bulletin.market, null)
    const track = trackOf(world, station)!
    assert.ok(track.station)
    assert.equal(track.bulletinId, bulletin.id)

    const far = atOutpost({ team: 1 })
    far.world.ships.push(listener(70, 50_000_000))
    tell(far.world, far.station, { type: 'broadcast', on: true })
    run(far.world, 8)
    assert.equal(far.world.pictures[0].bulletins.size, 0)
  })

  it('say what a trader buys and sells', () => {
    const world = createSandbox(5)
    const post = openTradePost(world)
    world.rocks = []
    const ship = listener(70, 400_000)
    world.ships.push(ship)
    run(world, 8)
    const bulletin = world.pictures[0].bulletins.get(post.id)
    assert.ok(bulletin?.market)
    assert.ok(bulletin.market.offers.length > 10)
    assert.ok(tell(world, ship, { type: 'waypoint', position: bulletin.position }))
  })

  it('need an antenna that listens', () => {
    const { world, station } = atOutpost({ team: 1 })
    const ship = listener(70, 50_000)
    for (const kind of ['radar', 'passiveRadar'] as const)
      for (const antenna of componentsOf(ship, kind)) antenna.integrity = 0
    world.ships.push(ship)
    tell(world, station, { type: 'broadcast', on: true })
    run(world, 8)
    assert.equal(world.pictures[0].bulletins.size, 0)
  })

  it('take the radar away from searching', () => {
    const { world, station } = atOutpost()
    const [radar] = componentsOf(station, 'radar')
    assert.ok(tell(world, station, { type: 'radar', on: true }))
    assert.ok(tell(world, station, { type: 'broadcast', on: true }))
    assert.deepEqual([radar.state.transmitting, radar.state.broadcasting], [false, true])
    assert.ok(tell(world, station, { type: 'radar', on: true }))
    assert.deepEqual([radar.state.transmitting, radar.state.broadcasting], [true, false])
  })
})
