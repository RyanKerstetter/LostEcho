import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyCommand } from '../../src/sim/commands.ts'
import { getPartOfKind } from '../../src/sim/components/parts.ts'
import type { Component } from '../../src/sim/components/kinds.ts'
import { hurt } from '../../src/sim/damage/integrity.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { vec3 } from '../../src/sim/math/vec3.ts'
import { type Mix, mixOf, spaceM3PerKg } from '../../src/sim/minerals.ts'
import { componentsOf, createShip, findComponent, massOf, type Ship } from '../../src/sim/ship.ts'
import type { Blueprint, StartState } from '../../src/sim/ships/blueprint.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import {
  cargoOf,
  contentsOf,
  dumpCargo,
  itemKey,
  itemM3PerKg,
  itemMassKg,
  itemVolumeM3,
  loadRounds,
  materialKg,
  roundsLeft,
  store,
  storeOre,
  take,
  takeRounds,
} from '../../src/sim/systems/cargo.ts'
import { smallConfig, smallLayout, smallShip } from './blueprints.ts'
import { duel, engage, patchUp, run } from './battlefield.ts'
import { lancePlans } from './railguns.ts'

const IRON: Mix = mixOf({ iron: 1 })
const ICY: Mix = mixOf({ iron: 0.1, silicon: 0.1, ice: 0.6, rock: 0.2 })

const build = (plans: Blueprint): Ship =>
  createShip({ id: 1, team: 0, number: 1, design: buildDesign(plans), position: vec3(0, 0, 0) })
/** The small ship, with as many of its smallest hold as wanted, and with nothing loaded unless it is asked for. */
function carrier({ holds = 1, ammo = { 20: 0, 40: 0 } as StartState['ammo'] } = {}): Ship {
  const spots = [
    [-1, -1, 2],
    [1, -1, 2],
  ] as const
  const parts = [
    ...smallLayout.parts.filter(({ id }) => id !== 'hold-1'),
    ...spots.slice(0, holds).map((at, i) => ({ id: `hold-${i + 1}`, part: 'cargo-6', at, axes: 'xyz' as const })),
  ]
  const config = { ...smallConfig, start: { ...smallConfig.start, ammo } }
  return build({ ...smallShip, layout: { ...smallLayout, parts }, config })
}
const hold = (ship: Ship, slot = 'hold-1') => findComponent(ship, slot) as Component<'cargo'>
const { volumeM3 } = getPartOfKind('cargo-6', 'cargo')

describe('a cargo hold', () => {
  it('counts the space and the mass of what is in it', () => {
    const ship = carrier()
    const empty = massOf(ship)
    assert.deepEqual(cargoOf(ship), { usedM3: 0, volumeM3, massKg: 0 })
    assert.equal(storeOre(ship, 'a', ICY, 2000), 2000)
    assert.equal(loadRounds(ship, 40, 100), 100)
    const { usedM3, massKg } = cargoOf(ship)
    const rounds = { type: 'ammo', calibreMm: 40, rounds: 100 } as const
    assert.ok(Math.abs(usedM3 - 2000 * spaceM3PerKg(ICY) - itemVolumeM3(rounds)) < 1e-9)
    assert.ok(Math.abs(massKg - 2000 - itemMassKg(rounds)) < 1e-9)
    assert.ok(Math.abs(massOf(ship) - empty - massKg) < 1e-6, 'the ship is that much heavier')
  })

  it('takes anything until its space is used up, however much that weighs', () => {
    const ship = carrier()
    const fits = volumeM3 / spaceM3PerKg(IRON)
    assert.ok(fits > 40_000)
    assert.ok(Math.abs(storeOre(ship, 'a', IRON, 1e6) - fits) < 1e-6)
    assert.equal(storeOre(ship, 'b', ICY, 1000), 0)
    assert.equal(loadRounds(ship, 20, 10), 0)
  })

  it('keeps the ore of every asteroid apart, with what it is made of', () => {
    const ship = carrier({ holds: 2 })
    storeOre(ship, 'a', IRON, 1000)
    storeOre(ship, 'b', ICY, 500)
    storeOre(ship, 'a', IRON, 1000)
    assert.deepEqual(contentsOf(ship), [
      { type: 'ore', rockId: 'a', mix: IRON, kg: 2000 },
      { type: 'ore', rockId: 'b', mix: ICY, kg: 500 },
    ])
  })

  it('goes on in the next hold when one is full, and shows them as one', () => {
    const ship = carrier({ holds: 2 })
    const each = volumeM3 / spaceM3PerKg(IRON)
    assert.ok(Math.abs(storeOre(ship, 'a', IRON, 1.5 * each) - 1.5 * each) < 1e-6)
    assert.equal(contentsOf(ship).length, 1)
    assert.equal(hold(ship, 'hold-2').state.items.length, 1)
    assert.equal(cargoOf(ship).volumeM3, 2 * volumeM3)
  })

  it('mixes what comes from the same asteroid, which gets poorer the longer it is mined', () => {
    const ship = carrier()
    storeOre(ship, 'a', mixOf({ iron: 0.8, rock: 0.2 }), 1000)
    storeOre(ship, 'a', mixOf({ iron: 0.4, rock: 0.6 }), 3000)
    const [ore] = contentsOf(ship)
    assert.ok(ore.type === 'ore' && Math.abs(ore.mix.iron - 0.5) < 1e-9 && ore.kg === 4000)
  })

  it('takes refined materials, each on a pile of its own, and gives them back', () => {
    const ship = carrier({ holds: 2 })
    const gold = { type: 'material', material: 'gold', kg: 500 } as const
    const uranium = { type: 'material', material: 'uranium', kg: 40 } as const
    assert.ok(Math.abs(store(ship, uranium) - 40) < 1e-9)
    store(ship, gold)
    store(ship, { ...gold, kg: 100 })
    assert.equal(materialKg(ship, 'gold'), 600)
    assert.deepEqual(contentsOf(ship).map(itemKey), ['material-gold', 'material-uranium'])
    assert.deepEqual(take(ship, 'material-gold', 250), { ...gold, kg: 250 })
    assert.equal(materialKg(ship, 'gold'), 350)
    assert.deepEqual(take(ship, 'material-gold', 1e9), { ...gold, kg: 350 })
    assert.equal(take(ship, 'material-gold', 1), null)
    const fits = (2 * volumeM3 - itemVolumeM3(uranium)) / itemM3PerKg(gold)
    assert.ok(Math.abs(store(ship, { ...gold, kg: 1e9 }) - fits) < 0.1)
  })

  it('can be emptied one thing at a time', () => {
    const ship = carrier({ holds: 2, ammo: { 20: 100, 40: 100 } })
    storeOre(ship, 'a', IRON, 60_000)
    const [ammo] = contentsOf(ship)
    assert.equal(itemKey(ammo), 'ammo-20')
    assert.equal(dumpCargo(ship, 'ore-a'), true)
    assert.equal(dumpCargo(ship, 'ore-a'), false, 'it is gone')
    assert.deepEqual(contentsOf(ship).map(itemKey), ['ammo-20', 'ammo-40'])
  })

  it('loses everything when it is destroyed, and its ammunition blows up', () => {
    const lostIn = (ammo: StartState['ammo']) => {
      const ship = carrier({ ammo })
      storeOre(ship, 'a', IRON, 100)
      hurt(ship, hold(ship), 1e9, createRng(1))
      assert.deepEqual(contentsOf(ship), [])
      assert.equal(cargoOf(ship).volumeM3, 0)
      return ship.components.reduce((sum, { integrity }) => sum + 1 - integrity, 0)
    }
    assert.ok(lostIn({ 20: 0, 40: 1000 }) > lostIn({ 20: 0, 40: 0 }) + 0.2)
  })
})

describe('ammunition', () => {
  it('is loaded for every gun there is, unless the player wants something else', () => {
    const usual = build(smallShip)
    assert.equal(roundsLeft(usual, 20), 6000)
    assert.equal(roundsLeft(usual, 40), 600)
    const own = carrier({ ammo: { 40: 50 } })
    assert.equal(roundsLeft(own, 20), 6000)
    assert.equal(roundsLeft(own, 40), 50)
  })

  it('is slugs for a railgun, few and light', () => {
    for (const [size, calibreMm] of [
      ['medium', 30],
      ['large', 60],
    ] as const) {
      const ship = build(lancePlans(size))
      const rounds = roundsLeft(ship, calibreMm)
      assert.ok(rounds >= 20 && rounds <= 50, `${rounds}`)
      assert.ok(cargoOf(ship).massKg < 100)
    }
  })

  it('is cut down to what fits', () => {
    const ship = carrier({ ammo: { 20: 60_000, 40: 6000 } })
    const { usedM3 } = cargoOf(ship)
    assert.ok(usedM3 <= volumeM3 && usedM3 > 0.99 * volumeM3)
    assert.ok(Math.abs(roundsLeft(ship, 20) / roundsLeft(ship, 40) - 10) < 0.1, 'a fair share of each')
  })

  it('comes out of whichever hold has any', () => {
    const ship = carrier({ holds: 2 })
    hold(ship, 'hold-2').state.items = [{ type: 'ammo', calibreMm: 40, rounds: 7 }]
    assert.equal(takeRounds(ship, 40, 5), 5)
    assert.equal(takeRounds(ship, 40, 5), 2)
    assert.equal(takeRounds(ship, 40, 5), 0)
    assert.deepEqual(contentsOf(ship), [])
  })

  it('is used up by the guns, which fall silent without it', () => {
    const { world, me, them } = duel(1500)
    engage(world, me, them)
    const guns = componentsOf(me, 'autocannon')
    const before = roundsLeft(me, 40)
    applyCommand(world, 0, { type: 'weapon', shipId: me.id, weapon: 'autocannon', on: true })
    run(world, 2, () => patchUp(them))
    const fired = () => guns.reduce((sum, gun) => sum + gun.state.fired, 0)
    assert.ok(fired() > 5)
    assert.equal(before - roundsLeft(me, 40), fired())
    const start = fired()
    takeRounds(me, 40, roundsLeft(me, 40) - 4)
    run(world, 3, () => patchUp(them))
    assert.equal(fired() - start, 4)
  })
})
