import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { performance } from '../../src/sim/components/condition.ts'
import type { FaultId } from '../../src/sim/components/faults.ts'
import { getPartOfKind } from '../../src/sim/components/parts.ts'
import { applyCrash, applyHit, type Hit } from '../../src/sim/damage/hits.ts'
import { hurt } from '../../src/sim/damage/integrity.ts'
import { createRng, type Rng } from '../../src/sim/math/rng.ts'
import { addScaled, dot, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import { type Component, componentsOf, createShip, findComponent, type Ship } from '../../src/sim/ship.ts'
import { type PlacedPart, tilesOf } from '../../src/sim/ships/blueprint.ts'
import { BRAWLER, BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { placeOf, STEP, type TileAt, TILE_M, toRows, type Walls, withWall } from '../../src/sim/ships/tiles.ts'
import { stepShip } from '../../src/sim/stepShip.ts'
import { heatFlow } from '../../src/sim/systems/heat.ts'

const newShip = (design = BRAWLER) => createShip({ id: 1, team: 0, number: 1, design, position: vec3(0, 0, 0) })
/** The middle of a tile, in the ship's own axes. */
const middleOf = (ship: Ship, [x, y, z]: TileAt): Vec3 =>
  addScaled(ship.design.hull.originM, vec3(x + 0.5, y + 0.5, z + 0.5), TILE_M)
const FROM_LEFT = vec3(1, 0, 0)
const FROM_AHEAD = vec3(0, 0, 1)
/** A place far enough back on the path to something. */
const towards = (target: Vec3, direction: Vec3): Pick<Hit, 'from' | 'direction'> => ({
  from: addScaled(target, direction, -50),
  direction,
})
const part = (ship: Ship, slot: string): Component => {
  const found = findComponent(ship, slot)
  assert.ok(found, `no slot ${slot}`)
  return found
}
const run = (ship: Ship, seconds: number) => {
  const rng = createRng(9)
  for (let i = 0; i < seconds * 20; i++) stepShip(ship, 0.05, rng)
}
const giveFault = (ship: Ship, slot: string, id: FaultId) => part(ship, slot).faults.push(id)

// A weak shell, which the front armour can just stop.
const shell = (target: Vec3, direction: Vec3): Hit => ({
  ...towards(target, direction),
  energyJ: 0.8e6,
  burstJ: 0,
  penetrationMm: 25,
})
/** One autocannon shell aimed somewhere at the ship's hull from one side, as the guns fire it. */
const autocannonHit = (ship: Ship, rng: Rng, side: 'front' | 'side'): Hit => {
  const { roundKg, muzzleVelocityMps, burstJ, penetrationMm } = getPartOfKind('autocannon-40', 'autocannon')
  const tiles = [...tilesOf(ship.design.hull).keys()]
  const target = middleOf(ship, placeOf(tiles[Math.floor(rng.next() * tiles.length)]))
  return {
    ...towards(target, side === 'front' ? FROM_AHEAD : FROM_LEFT),
    energyJ: 0.5 * roundKg * muzzleVelocityMps ** 2,
    burstJ,
    penetrationMm,
  }
}

describe('hits', () => {
  it('are stopped by the thick front armour but not by the thin sides', () => {
    const rng = createRng(1)
    const front = newShip()
    const computer = part(front, 'computer').position
    assert.equal(applyHit(front, shell(computer, FROM_AHEAD), rng).outcome, 'stopped')
    assert.equal(part(front, 'computer').integrity, 1)

    const side = newShip()
    assert.equal(applyHit(side, shell(computer, FROM_LEFT), rng).outcome, 'penetrated')
    assert.ok(part(side, 'computer').integrity < 1)
  })

  it('burst just behind where they went in, and hurt what is near that place', () => {
    const ship = newShip()
    // It goes in on the left between the tanks and the reactor, on a line that touches nothing but the skin.
    const hit: Hit = {
      ...shell(middleOf(ship, [0, -1, 4]), FROM_LEFT),
      energyJ: 0.2e6,
      burstJ: 1.2e6,
      penetrationMm: 90,
    }
    const { damaged } = applyHit(ship, hit, createRng(5))
    const lost = (slot: string) => damaged.find((entry) => entry.slot === slot)?.lost ?? 0
    assert.ok(lost('tank-3') > 0.1, `the tank beside it lost ${lost('tank-3')}`)
    assert.ok(lost('tank-3') > lost('tank-2'), 'the far tank is hurt less')
    for (const slot of ['radar', 'computer', 'passive']) assert.equal(lost(slot), 0, `${slot} is far away`)
  })

  it('from an autocannon always go in, and break something almost every time', () => {
    const rng = createRng(21)
    for (const side of ['front', 'side'] as const) {
      let broke = 0
      for (let i = 0; i < 200; i++) {
        const ship = newShip()
        const { outcome, damaged } = applyHit(ship, autocannonHit(ship, rng, side), rng)
        assert.ok(outcome === 'penetrated' || outcome === 'outer', outcome)
        if (damaged.some(({ slot, lost }) => slot !== 'hull' && lost > 0.3)) broke++
      }
      assert.ok(broke > 130, `from the ${side}, only ${broke} of 200 did real harm to a component`)
    }
  })

  it('finish a ship within a handful of autocannon shells', () => {
    const rng = createRng(22)
    for (const side of ['front', 'side'] as const) {
      const needed = Array.from({ length: 101 }, () => {
        const ship = newShip()
        let hits = 0
        while (!ship.destroyed) {
          applyHit(ship, autocannonHit(ship, rng, side), rng)
          hits++
        }
        return hits
      }).sort((a, b) => a - b)
      assert.ok(needed[50] >= 3 && needed[50] <= 7, `typically ${needed[50]} hits from the ${side}`)
      assert.ok(needed[90] <= 12, `a tenth of the ships took more than ${needed[90]} hits from the ${side}`)
    }
  })

  it('hurt what is in their path, most of all the first thing they reach', () => {
    const ship = newShip()
    applyHit(ship, shell(part(ship, 'thruster-1').position, FROM_LEFT), createRng(2))
    const first = part(ship, 'thruster-1').integrity
    const second = part(ship, 'thruster-2').integrity
    assert.ok(first < second && second < 1, `${first} then ${second}`)
    assert.equal(part(ship, 'computer').integrity, 1, 'the far end of the ship is untouched')
  })

  it('glance off at a shallow angle', () => {
    const ship = newShip()
    // It passes the nose and comes down on the left side near the reactor.
    const { x, y, z } = middleOf(ship, [-2, 1, 3])
    const report = applyHit(ship, shell(vec3(x - TILE_M / 2, y, z), vec3(0.03, 0, 1)), createRng(3))
    assert.equal(report.outcome, 'bounced')
    assert.equal(part(ship, 'reactor').integrity, 1)
  })

  it('can hit parts that stick out without touching the hull', () => {
    const ship = newShip()
    const report = applyHit(ship, shell(part(ship, 'radiator-1').position, vec3(0, -1, 0)), createRng(4))
    assert.ok(part(ship, 'radiator-1').integrity < 1)
    assert.equal(part(ship, 'hull').integrity, 1)
    assert.deepEqual(
      report.damaged.map((entry) => entry.slot),
      ['radiator-1'],
    )
  })

  it('tear up the hull once there is nothing left inside to stop them', () => {
    const hullLost = (gutted: boolean) => {
      const ship = newShip()
      const throughTheTanks = shell(middleOf(ship, [0, 1, 2]), FROM_LEFT)
      for (const slot of ['tank-1', 'tank-2']) if (gutted) part(ship, slot).integrity = 0
      const before = part(ship, 'hull').integrity
      applyHit(ship, throughTheTanks, createRng(12))
      return before - part(ship, 'hull').integrity
    }
    assert.ok(hullLost(true) > hullLost(false) * 2, `${hullLost(true)} gutted, ${hullLost(false)} whole`)
  })

  it('miss when the ship is not in the way', () => {
    const ship = newShip()
    assert.equal(applyHit(ship, shell(vec3(0, 30, 0), FROM_LEFT), createRng(5)).outcome, 'missed')
    assert.ok(ship.components.every((component) => component.integrity === 1))
  })
})

describe('armour', () => {
  /** A brawler with other walls, or with more inside. */
  const variant = (wallMm: (at: TileAt) => Walls, parts: PlacedPart[] = []) => {
    const { hull, layout } = BRAWLER_PLANS
    const tiles = new Map([...tilesOf(hull)].map(([key, own]) => [key, wallMm(placeOf(key)) ?? own]))
    return newShip(
      buildDesign({
        ...BRAWLER_PLANS,
        hull: { ...hull, tiles: toRows(tiles) },
        layout: { ...layout, parts: [...layout.parts, ...parts] },
      }),
    )
  }
  const gun = (id: string, target: Vec3, direction: Vec3): Hit => {
    const { roundKg, muzzleVelocityMps, burstJ, penetrationMm } = getPartOfKind(id, 'autocannon')
    return { ...towards(target, direction), energyJ: 0.5 * roundKg * muzzleVelocityMps ** 2, burstJ, penetrationMm }
  }

  it('is as thick as the walls of the tile that is struck', () => {
    const ship = variant(([, , z]) => (z === 5 ? 200 : null))
    const at = (z: number) => middleOf(ship, [-1, 1, z])
    assert.equal(applyHit(ship, gun('autocannon-40', at(5), FROM_LEFT), createRng(1)).outcome, 'stopped')
    assert.equal(part(ship, 'reactor').integrity, 1)
    assert.equal(applyHit(ship, gun('autocannon-40', at(4), FROM_LEFT), createRng(1)).outcome, 'penetrated')
  })

  it('is only on the sides where it was put', () => {
    const ship = variant(([x]) => (x === -2 || x === -1 ? withWall(null, 'left', 300) : null))
    const { position } = part(ship, 'reactor')
    const other = variant(([x]) => (x === -2 || x === -1 ? withWall(null, 'right', 300) : null))
    assert.equal(applyHit(ship, gun('autocannon-40', position, FROM_LEFT), createRng(1)).outcome, 'stopped')
    assert.equal(applyHit(other, gun('autocannon-40', position, FROM_LEFT), createRng(1)).outcome, 'penetrated')
  })

  it('of a tank stops an autocannon, but not a heavy turret', () => {
    const ship = variant(() => 300)
    const reactor = part(ship, 'reactor')
    assert.equal(applyHit(ship, gun('turret-40', reactor.position, FROM_LEFT), createRng(1)).outcome, 'stopped')
    assert.equal(reactor.integrity, 1)
    assert.equal(applyHit(ship, gun('turret-100', reactor.position, FROM_LEFT), createRng(1)).outcome, 'penetrated')
  })

  it('takes the force out of a shell, so that it doesn’t come out again on the far side', () => {
    const farGunAfter = (wallMm: number) => {
      const ship = variant(() => wallMm)
      const shot = { ...gun('autocannon-40', middleOf(ship, [0, 0, -4]), FROM_LEFT), burstJ: 0 }
      assert.equal(applyHit(ship, shot, createRng(1)).outcome, 'penetrated')
      return part(ship, 'autocannon-2').integrity
    }
    assert.ok(farGunAfter(5) < 0.9, `${farGunAfter(5)}`)
    assert.ok(farGunAfter(50) > 0.95, 'only a few splinters reach it')
  })

  it('breaks a shell up on its way in: the more of its force it takes, the weaker the burst behind it', () => {
    const lostBehind = (wallMm: number, burstJ: number) => {
      const ship = variant(() => wallMm)
      const shot = { ...gun('autocannon-40', part(ship, 'reactor').position, FROM_LEFT), burstJ }
      assert.equal(applyHit(ship, shot, createRng(1)).outcome, 'penetrated')
      return ship.components.reduce((sum, { integrity, spec }) => sum + (1 - integrity) * spec.toughnessJ, 0)
    }
    /** What the burst alone does. */
    const burst = (wallMm: number) => lostBehind(wallMm, 1.2e6) - lostBehind(wallMm, 0)
    const [thin, middling, thick] = [2, 45, 80].map(burst)
    assert.ok(
      Math.abs(middling / thin - 0.5) < 0.1,
      `half as thick as it can go through: ${middling / thin} of it is left`,
    )
    assert.ok(thick < 0.15 * thin, `${thick / thin} of it is left`)
  })

  it('can be put inside, in front of something important', () => {
    const block: PlacedPart = { id: 'block', part: 'armour-block', at: [-2, -1, 5], axes: 'xyz' }
    const ship = variant(() => null, [block])
    const aimed = gun('autocannon-40', middleOf(ship, [-2, -1, 5]), FROM_LEFT)
    applyHit(ship, aimed, createRng(1))
    const spared = 1 - part(ship, 'reactor').integrity
    assert.ok(spared < 0.05, `the reactor lost ${spared}: neither the shell nor its burst should get past the block`)
    assert.ok(part(ship, 'block').integrity < 1 && part(ship, 'block').integrity > 0.3)
    part(ship, 'block').integrity = 0
    applyHit(ship, aimed, createRng(1))
    assert.ok(part(ship, 'reactor').integrity < 0.8)
  })

  it('does nothing for what is mounted outside', () => {
    const ship = variant(() => 500)
    applyHit(ship, gun('autocannon-40', part(ship, 'thruster-1').position, FROM_LEFT), createRng(1))
    assert.ok(part(ship, 'thruster-1').integrity < 0.6)
  })
})

describe('radiators', () => {
  /** What a 40 mm shell from above hits, this far out from the hull along the first radiator. */
  const hitAt = (deployed: boolean, share: number) => {
    const ship = newShip()
    const radiator = componentsOf(ship, 'radiator')[0]
    for (const each of componentsOf(ship, 'radiator')) each.state.deployed = deployed
    const out = radiator.outwards!
    const reach = Math.abs(dot(radiator.size, out))
    const target = addScaled(radiator.position, out, (share - 0.5) * reach)
    const { roundKg, muzzleVelocityMps, burstJ, penetrationMm } = getPartOfKind('autocannon-40', 'autocannon')
    const hit: Hit = {
      from: addScaled(target, vec3(0, 1, 0), 40),
      direction: vec3(0, -1, 0),
      energyJ: 0.5 * roundKg * muzzleVelocityMps ** 2,
      burstJ,
      penetrationMm,
    }
    return applyHit(ship, hit, createRng(1)).damaged.some(({ slot }) => slot === radiator.slot)
  }

  it('are hit anywhere along them while they are out', () => {
    for (const share of [0.05, 0.5, 0.95]) assert.ok(hitAt(true, share), `at ${share}`)
  })

  it('are only hit close to the hull once they are folded in', () => {
    assert.ok(hitAt(false, 0.05), 'the stack')
    for (const share of [0.4, 0.7, 0.95]) assert.ok(!hitAt(false, share), `at ${share}`)
  })
})

describe('slag', () => {
  const { hull } = BRAWLER_PLANS
  /** A brawler with slag on its left side: so many layers of it. */
  const plated = (layers: number) => {
    const tiles = new Map(tilesOf(hull))
    const left = [...tiles.keys()].filter((key) => !tiles.has(key + STEP.left) && placeOf(key)[2] > 0)
    for (const key of left) for (let i = 1; i <= layers; i++) tiles.set(key + i * STEP.left, 'slag')
    return newShip(buildDesign({ ...BRAWLER_PLANS, hull: { ...hull, tiles: toRows(tiles) } }))
  }
  const gun = (id: string, target: Vec3): Hit => {
    const { roundKg, muzzleVelocityMps, burstJ, penetrationMm } = getPartOfKind(id, 'autocannon')
    return {
      ...towards(target, FROM_LEFT),
      energyJ: 0.5 * roundKg * muzzleVelocityMps ** 2,
      burstJ,
      penetrationMm,
    }
  }
  /** What was broken of the hull and everything in it. */
  const lost = (ship: Ship) =>
    ship.components
      .filter(({ kind, inside }) => inside || kind === 'hull')
      .reduce((sum, each) => sum + (1 - each.integrity) * each.spec.toughnessJ, 0)

  it('stops even a heavy shell with one block', () => {
    for (const id of ['autocannon-40', 'turret-100']) {
      const ship = plated(1)
      assert.equal(applyHit(ship, gun(id, part(ship, 'reactor').position), createRng(1)).outcome, 'stopped', id)
      assert.equal(part(ship, 'reactor').integrity, 1)
      const bare = newShip()
      applyHit(bare, gun(id, part(bare, 'reactor').position), createRng(1))
      assert.ok(lost(ship) < 0.1 * lost(bare), `${lost(ship)} J against ${lost(bare)} J`)
    }
  })

  it('takes dozens of hits', () => {
    const ship = plated(1)
    const rng = createRng(3)
    for (let i = 0; i < 40; i++) applyHit(ship, gun('autocannon-40', part(ship, 'reactor').position), rng)
    assert.equal(ship.destroyed, false)
    assert.ok(part(ship, 'hull').integrity > 0.3, `${part(ship, 'hull').integrity}`)
  })

  it('keeps the burst of a shell that gets through away from what is behind it', () => {
    const behind = (layers: number) => {
      const ship = plated(layers)
      // Something that goes through half a metre, and bursts right after that.
      const shot = {
        ...gun('turret-100', part(ship, 'reactor').position),
        penetrationMm: 5000,
        energyJ: 1,
        burstJ: 4e6,
      }
      assert.equal(applyHit(ship, shot, createRng(1)).outcome, 'penetrated')
      return 1 - part(ship, 'reactor').integrity
    }
    assert.ok(behind(2) < 0.3 * behind(0), `${behind(2)} against ${behind(0)}`)
  })

  it('still lets shells skip off', () => {
    const ship = plated(1)
    const { x, y, z } = middleOf(ship, [-3, 1, 5])
    const shot = {
      ...gun('autocannon-40', vec3(x - TILE_M / 2, y, z)),
      ...towards(vec3(x - TILE_M / 2, y, z), vec3(0.03, 0, 1)),
    }
    assert.equal(applyHit(ship, shot, createRng(3)).outcome, 'bounced')
  })
})

describe('destroyed components', () => {
  it('that hold propellant blow up and hurt their neighbours', () => {
    const damageNextTo = (propellantKg: number) => {
      const ship = newShip()
      const tank = part(ship, 'tank-1') as Component<'tank'>
      tank.state.propellantKg = propellantKg
      tank.integrity = 0.01
      applyHit(ship, { ...shell(tank.position, FROM_LEFT), energyJ: 0.3e6 }, createRng(6))
      assert.equal(tank.integrity, 0)
      return 1 - part(ship, 'tank-3').integrity
    }
    assert.ok(damageNextTo(20_000) > damageNextTo(0) + 0.1)
  })

  it('blow up harder the more propellant there is in them', () => {
    const damageNextTo = (tank: string) => {
      const { layout } = BRAWLER_PLANS
      const parts = layout.parts.map((placed) => (placed.id === 'tank-1' ? { ...placed, part: tank } : placed))
      const ship = newShip(buildDesign({ ...BRAWLER_PLANS, layout: { ...layout, parts } }))
      hurt(ship, part(ship, 'tank-1'), 10e6, createRng(6))
      return 1 - part(ship, 'tank-3').integrity
    }
    const [small, big] = [damageNextTo('tank-2'), damageNextTo('tank-20')]
    assert.ok(small > 0 && small < 0.3 * big, `${small} should be far less than ${big}`)
  })

  it('end the ship when it is the reactor, but not when it is the computer: nobody is on board', () => {
    for (const slot of ['reactor', 'computer']) {
      const ship = newShip()
      part(ship, slot).integrity = 0.001
      applyHit(ship, shell(part(ship, slot).position, FROM_LEFT), createRng(7))
      assert.equal(part(ship, slot).integrity, 0)
      assert.equal(ship.destroyed, slot === 'reactor')
    }
  })
})

describe('faults', () => {
  it('come from hits, and make a component work worse', () => {
    const ship = newShip()
    const rng = createRng(8)
    const radar = part(ship, 'radar')
    applyHit(ship, { ...shell(radar.position, FROM_LEFT), energyJ: 0.5e6 }, rng)
    assert.ok(radar.faults.length > 0)
    assert.ok(performance(radar) > 0 && performance(radar) < 0.7)
  })

  it('make a coolant leak in the line that was cooling the component', () => {
    const ship = newShip()
    const reactor = part(ship, 'reactor')
    for (let seed = 1; !reactor.faults.includes('coolant-leak'); seed++) {
      Object.assign(reactor, { integrity: 1, faults: [] })
      hurt(ship, reactor, 0.5e6, createRng(seed))
      assert.ok(seed < 100, 'it never leaks')
    }
    assert.equal(reactor.leaksFrom, reactor.lines[0].id)
  })

  it('leave some pipes open where a component is destroyed', () => {
    const leaks = Array.from({ length: 100 }, (_, seed) => {
      const ship = newShip()
      const gun = part(ship, 'ciws-1')
      hurt(ship, gun, 10e6, createRng(seed + 1))
      assert.equal(gun.integrity, 0)
      assert.equal(gun.leaksFrom, gun.faults.includes('coolant-leak') ? gun.lines[0].id : null)
      return gun.leaksFrom !== null
    }).filter(Boolean).length
    assert.ok(leaks > 20 && leaks < 60, `${leaks} of 100`)
  })

  it('drain a leaking tank', () => {
    const ship = newShip()
    giveFault(ship, 'tank-2', 'slow-leak')
    run(ship, 10)
    const tank = part(ship, 'tank-2') as Component<'tank'>
    assert.ok(
      Math.abs(tank.state.propellantKg - (tank.spec.capacityKg - 250)) < 2,
      `${tank.state.propellantKg} kg left`,
    )
  })

  it('can jam a thruster on when nobody asked for it', () => {
    const ship = newShip()
    giveFault(ship, 'thruster-1', 'valve-stuck-open')
    run(ship, 2)
    assert.ok(ship.velocity.z < -9)
  })

  it('can short-circuit a component, which wastes power as heat until it is switched off', () => {
    const ship = newShip()
    run(ship, 1)
    const before = ship.power.usedW
    giveFault(ship, 'infrared', 'short-circuit')
    run(ship, 1)
    assert.ok(ship.power.usedW > before + 5000, `${ship.power.usedW} W after ${before} W`)
    part(ship, 'infrared').enabled = false
    run(ship, 1)
    assert.ok(ship.power.usedW < before)
    assert.equal(heatFlow(ship, part(ship, 'infrared')).madeW, 0)
  })

  it('can burn a component until it is gone', () => {
    const ship = newShip()
    giveFault(ship, 'battery', 'burning-cells')
    run(ship, 200)
    assert.equal(part(ship, 'battery').integrity, 0)
  })
})

describe('damage', () => {
  it('stays: nobody repairs anything during a match', () => {
    const ship = newShip()
    part(ship, 'radar').integrity = 0.4
    giveFault(ship, 'radar', 'dead-elements')
    giveFault(ship, 'autocannon-1', 'jammed-feed')
    run(ship, 600)
    assert.equal(part(ship, 'radar').integrity, 0.4)
    assert.deepEqual(part(ship, 'radar').faults, ['dead-elements'])
    assert.deepEqual(part(ship, 'autocannon-1').faults, ['jammed-feed'])
  })
})

describe('crashes', () => {
  it('do nothing at a crawl, hurt at 10 m/s and destroy at 100 m/s', () => {
    const crashAt = (speed: number) => {
      const ship = newShip()
      applyCrash(ship, speed, vec3(0, 0, -1), createRng(10))
      return ship
    }
    assert.equal(part(crashAt(1), 'hull').integrity, 1)
    const hard = crashAt(10)
    assert.ok(part(hard, 'hull').integrity < 1 && !hard.destroyed)
    assert.equal(crashAt(100).destroyed, true)
  })
})
