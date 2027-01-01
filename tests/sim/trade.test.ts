import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isInsideRock, rocksNear } from '../../src/sim/belt.ts'
import { hurt } from '../../src/sim/damage/integrity.ts'
import { add, distance, length, vec3 } from '../../src/sim/math/vec3.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { ASTEROID_CLASSES, mixOf, randomMix } from '../../src/sim/minerals.ts'
import { createSandbox, loadSandbox, saveSandbox } from '../../src/sim/sandbox.ts'
import { componentsOf, createShip, isStation } from '../../src/sim/ship.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { shipProblems } from '../../src/sim/ships/checks.ts'
import { cargoOf, materialKg, roundsLeft, storeOre } from '../../src/sim/systems/cargo.ts'
import { fuelLeftKg } from '../../src/sim/systems/fuel.ts'
import { STARTS_WITH, marketAt, orePrice } from '../../src/sim/trade/market.ts'
import { isTrader, openTradePost, TRADE_POST_PLANS } from '../../src/sim/trade/tradePost.ts'
import { run } from './battlefield.ts'
import { PROSPECTOR } from './miner.ts'
import { tell } from './stations.ts'

const HOUR = 3600
const design = buildDesign(PROSPECTOR)

function atMarket(seed = 5) {
  const world = createSandbox(seed)
  const post = openTradePost(world)
  const ship = createShip({ id: 90, team: 0, number: 1, design, position: add(post.position, vec3(0, 250, 0)) })
  world.ships.push(ship)
  run(world, 5)
  const contactId = world.pictures[0].inSight.get(post.id)!
  assert.ok(contactId)
  return { world, post, ship, contactId }
}
const docked = (seed?: number) => {
  const all = atMarket(seed)
  assert.ok(tell(all.world, all.ship, { type: 'dockAt', contactId: all.contactId }))
  return all
}

describe('the market', () => {
  it('buys what comes out of rocks, and sells what a ship needs', () => {
    const { offers, oreShare } = marketAt(1, 0)
    const find = (item: string) => offers.find((offer) => offer.item === item)
    for (const item of ['iron', 'nickel', 'silicon', 'gold', 'ice', 'slag'])
      assert.ok(find(`material-${item}`)!.buysAt! > 0, item)
    for (const item of [
      'fuel',
      'material-uranium',
      'ammo-20',
      'ammo-40',
      'ammo-100',
      'ammo-30',
      'ammo-60',
      'material-iron',
      'material-nickel',
    ])
      assert.ok(find(item)!.sellsAt! > 0, item)
    assert.equal(find('fuel')!.buysAt, null)
    assert.ok(oreShare > 0.3 && oreShare < 1)
    for (const { buysAt, sellsAt } of offers) if (buysAt && sellsAt) assert.ok(sellsAt > 1.1 * buysAt)
  })

  it('changes its prices slowly, and always the same way', () => {
    const iron = (time: number) => marketAt(1, time).offers.find(({ item }) => item === 'material-iron')!.buysAt!
    assert.equal(iron(5000), iron(5000))
    const prices = Array.from({ length: 200 }, (_, i) => iron(i * HOUR * 0.25))
    assert.ok(Math.max(...prices) > 1.15 * Math.min(...prices))
    assert.ok(Math.max(...prices) < 2 * Math.min(...prices))
    for (let i = 1; i < prices.length; i++) assert.ok(Math.abs(prices[i] / prices[i - 1] - 1) < 0.15)
  })

  it('pays a little for bare rock too, as it does for slag', () => {
    const market = marketAt(1, 0)
    const pays = (material: string) => market.offers.find(({ item }) => item === `material-${material}`)!.buysAt!
    const bare = orePrice(market, mixOf({ rock: 1 }))
    assert.ok(Math.abs(bare - market.oreShare * pays('slag')) < 1e-9)
    assert.ok(bare > 0 && bare < 0.5 * orePrice(market, mixOf({ iron: 1 })))
    assert.ok(orePrice(market, mixOf({ iron: 0.5, rock: 0.5 })) > market.oreShare * 0.5 * pays('iron'))
  })

  it('pays more for the ore of metallic asteroids, and most for a few rich ones', () => {
    const rng = createRng(3)
    const market = marketAt(1, 0)
    const worth = (of: (typeof ASTEROID_CLASSES)[number]) =>
      Array.from({ length: 300 }, () => orePrice(market, randomMix(of, rng))).sort((a, b) => a - b)
    const middle = (prices: number[]) => prices[Math.floor(prices.length / 2)]
    assert.ok(middle(worth('M')) > 2.5 * middle(worth('S')))
    assert.ok(middle(worth('S')) > middle(worth('C')))
    const metallic = worth('M')
    assert.ok(metallic[285] > 2 * middle(metallic))
  })
})

describe('the trade post', () => {
  it('is a proper station, and always in the same open place not far from the start', () => {
    assert.deepEqual(shipProblems(TRADE_POST_PLANS), [])
    for (const seed of [1, 2, 3]) {
      const world = createSandbox(seed)
      const post = openTradePost(world)
      assert.ok(isStation(post) && isTrader(post))
      assert.ok(length(post.position) < 60_000)
      assert.deepEqual(openTradePost(createSandbox(seed)).position, post.position)
      for (const rock of rocksNear(world.rocks, post.position, 5000)) {
        assert.ok(!isInsideRock(rock, post.position))
        assert.ok(distance(rock.position, post.position) > 1.4 * rock.radiusM + 400)
      }
    }
  })

  it('can’t be damaged, and isn’t saved with the ships', () => {
    const { world, post } = atMarket()
    for (const component of post.components) hurt(post, component, 1e12, world.rng)
    assert.ok(post.components.every(({ integrity }) => integrity === 1))
    assert.equal(saveSandbox(world).ships.length, 0, 'the test ship has no plans either')
    assert.ok(loadSandbox(JSON.parse(JSON.stringify(saveSandbox(world)))))
  })

  it('never runs out of anything', () => {
    const { world, post } = atMarket()
    const [reactor] = componentsOf(post, 'reactor')
    reactor.state.uraniumKg = 0.001
    run(world, 2)
    assert.ok(reactor.state.uraniumKg > 1)
  })
})

describe('trading', () => {
  it('buys ore for what is in it', () => {
    const { world, ship } = docked()
    const rich = randomMix('M', createRng(1))
    const empty = cargoOf(ship).massKg
    storeOre(ship, 'a', rich, 10_000)
    const before = world.corporations[0].credits
    assert.equal(before, STARTS_WITH)
    const price = orePrice(marketAt(world.seed, world.time), rich)
    assert.ok(tell(world, ship, { type: 'transfer', item: 'ore-a', give: true, kg: null }))
    run(world, 5)
    assert.ok(Math.abs(cargoOf(ship).massKg - empty) < 0.1)
    const earned = world.corporations[0].credits - before
    assert.ok(Math.abs(earned / (10 * price) - 1) < 0.01, `${earned} for 10 t at ${price}`)
    assert.ok(Math.abs(world.corporations[0].earned - earned) < 1e-6)
  })

  it('sells fuel into the tanks, uranium and metal into the hold, and rounds', () => {
    const { world, ship } = docked()
    for (const tank of componentsOf(ship, 'tank')) tank.state.propellantKg = 0
    const before = world.corporations[0].credits
    for (const [item, kg] of [
      ['fuel', 4000],
      ['material-uranium', 5],
      ['material-iron', 1000],
      ['ammo-40', 25],
    ] as const)
      assert.ok(tell(world, ship, { type: 'transfer', item, give: false, kg }))
    run(world, 8)
    assert.ok(Math.abs(fuelLeftKg(ship) - 4000) < 1)
    assert.ok(Math.abs(materialKg(ship, 'uranium') - 5) < 0.01)
    assert.ok(Math.abs(materialKg(ship, 'iron') - 1000) < 0.1)
    assert.equal(roundsLeft(ship, 40), 10)
    assert.ok(world.corporations[0].credits < before)
    assert.ok(Math.abs(world.corporations[0].spent - (before - world.corporations[0].credits)) < 1e-6)
  })

  it('stops when the money is gone', () => {
    const { world, ship } = docked()
    world.corporations[0].credits = 100
    tell(world, ship, { type: 'transfer', item: 'material-iron', give: false, kg: null })
    run(world, 5)
    const kg = materialKg(ship, 'iron')
    assert.ok(kg > 100 && kg < 3000, `${kg} kg`)
    assert.ok(world.corporations[0].credits >= 0 && world.corporations[0].credits < 1)
    assert.deepEqual(ship.docked!.transfers, [])
  })

  it('doesn’t sell what isn’t on offer', () => {
    const { world, ship } = docked()
    assert.equal(tell(world, ship, { type: 'transfer', item: 'ore-a', give: false, kg: null }), false)
    assert.equal(tell(world, ship, { type: 'transfer', item: 'fuel', give: true, kg: null }), false)
  })

  it('is open to everybody, but only by the signal they see it as', () => {
    const { world, ship, post, contactId } = atMarket()
    assert.equal(tell(world, ship, { type: 'dock', hostId: post.id }), false)
    assert.equal(tell(world, ship, { type: 'dockAt', contactId: 't999' }), false)
    assert.ok(tell(world, ship, { type: 'dockAt', contactId }))
    assert.equal(ship.docked?.trades, true)
  })
})
