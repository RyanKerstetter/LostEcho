import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cablesOf, dockables, goodsAt, guestsOf } from '../../src/client/docking.ts'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'
import { MINERALS, type Mix } from '../../src/sim/minerals.ts'
import { store, storeOre } from '../../src/sim/systems/cargo.ts'
import { fuelLeftKg } from '../../src/sim/systems/fuel.ts'
import { STARTS_WITH } from '../../src/sim/trade/market.ts'
import { startAtMarket, startAtOutpost, startMatch } from './match.ts'

const pure = (wanted: string) =>
  Object.fromEntries(MINERALS.map((mineral) => [mineral, mineral === wanted ? 1 : 0])) as Mix

describe('what a ship can dock with', () => {
  it('is the own station and other own ships, the nearest first', () => {
    const { game, world, station, receive } = startAtOutpost()
    receive()
    const [first, ...others] = dockables(game)
    assert.equal(first.name, 'OUTPOST')
    assert.equal(first.trades, false)
    assert.equal(others.length, 0, 'not itself')
    assert.ok(first.isNear && first.isSlow)
    game.order(first.order)
    assert.equal(world.ships.find(({ id }) => id === 90)!.docked?.shipId, station.id)
  })

  it('is a trader, once somebody has heard from it', () => {
    const { game, ship } = startAtMarket()
    const [post] = dockables(game)
    assert.ok(post.trades && post.isNear && post.isSlow)
    game.order(post.order)
    assert.ok(ship.docked?.trades)
  })

  it('says what is missing', () => {
    const { game, ship, run } = startAtMarket(2000)
    assert.equal(dockables(game)[0].isNear, false)
    ship.velocity = vec3(60, 0, 0)
    run(0.5)
    const [post] = dockables(game)
    assert.equal(post.isSlow, false)
    assert.ok(Math.abs(post.rangeM - distance(ship.position, post.position)) < 200)
  })

  it('is known the other way round too: which ships are tied to a station', () => {
    const { game, ship, station, receive } = startAtOutpost()
    receive()
    assert.deepEqual(guestsOf(game), [])
    game.order(dockables(game)[0].order)
    receive()
    assert.deepEqual(guestsOf(game), [], 'nothing is tied to the ship itself')
    game.pilotedId = station.id
    assert.deepEqual(
      guestsOf(game).map(({ id }) => id),
      [ship.id],
    )
  })

  it('is nothing in a battle with one ship', () => {
    const { game, lockOn } = startMatch(3000)
    lockOn()
    assert.deepEqual(dockables(game), [])
  })
})

describe('what can go through the cable', () => {
  it('is everything aboard either of them, and fuel', () => {
    const { game, ship, station, receive } = startAtOutpost()
    storeOre(ship, 'a-1', pure('iron'), 2000)
    store(station, { type: 'material', material: 'nickel', kg: 500 })
    receive()
    assert.deepEqual(goodsAt(game), [])
    game.order(dockables(game)[0].order)
    receive()
    const goods = goodsAt(game)
    const find = (item: string) => goods.find((row) => row.item === item)!
    assert.equal(goods[0].item, 'fuel')
    assert.ok(Math.abs(find('fuel').oursKg - fuelLeftKg(ship)) < 1)
    assert.equal(find('fuel').theirsKg, 0)
    assert.equal(find('material-nickel').theirsKg, 500)
    assert.equal(find('material-nickel').oursKg, 0)
    const ore = goods.find(({ item }) => item.startsWith('ore-'))!
    assert.equal(ore.oursKg, 2000)
    assert.equal(ore.buysAt, null)
  })

  it('shows what is on its way', () => {
    const { game, ship, station, run, receive } = startAtOutpost()
    storeOre(ship, 'a-1', pure('iron'), 40_000)
    receive()
    game.order(dockables(game)[0].order)
    receive()
    const { item } = goodsAt(game).find((row) => row.item.startsWith('ore-'))!
    game.order({ type: 'transfer', item, give: true, kg: 20_000 })
    run(1)
    const row = goodsAt(game).find((other) => other.item === item)!
    assert.equal(row.moving?.give, true)
    assert.ok(row.moving!.leftKg! < 20_000 && row.moving!.leftKg! > 0)
    assert.ok(station.docked === null)
  })

  it('has prices at a trader, with what is aboard at the top', () => {
    const { game, ship, receive } = startAtMarket()
    storeOre(ship, 'a-1', pure('nickel'), 1000)
    receive()
    game.order(dockables(game)[0].order)
    receive()
    const goods = goodsAt(game)
    const find = (item: string) => goods.find((row) => row.item === item)!
    const ore = goods.find(({ item }) => item.startsWith('ore-'))!
    assert.ok(ore.buysAt! > 300 && ore.sellsAt === null)
    assert.ok(goods.indexOf(ore) < goods.indexOf(find('material-iron')))
    assert.ok(find('fuel').sellsAt! > 0)
    assert.equal(find('fuel').buysAt, null)
    assert.ok(find('material-uranium').sellsAt! > 0)
    assert.equal(find('material-iron').theirsKg, null)
  })
})

describe('the list of goods', () => {
  it('stays in the same order while things come and go, so that no key moves away under the pointer', () => {
    const { game, ship, receive } = startAtMarket()
    receive()
    game.order(dockables(game)[0].order)
    receive()
    const before = goodsAt(game).map(({ item }) => item)
    store(ship, { type: 'material', material: 'gold', kg: 5 })
    store(ship, { type: 'material', material: 'nickel', kg: 5 })
    receive()
    assert.deepEqual(
      goodsAt(game).map(({ item }) => item),
      before,
    )
    storeOre(ship, 'a-1', pure('iron'), 1000)
    receive()
    const [first, second, ...others] = goodsAt(game).map(({ item }) => item)
    assert.equal(first, 'fuel')
    assert.ok(second.startsWith('ore-'))
    assert.deepEqual([first, ...others], before)
  })
})

describe('the money of the player', () => {
  it('grows as ore is sold', () => {
    const { game, ship, run, receive } = startAtMarket()
    assert.equal(game.corporation.credits, STARTS_WITH)
    storeOre(ship, 'a-1', pure('nickel'), 1000)
    receive()
    game.order(dockables(game)[0].order)
    receive()
    game.order({
      type: 'transfer',
      item: goodsAt(game).find(({ item }) => item.startsWith('ore-'))!.item,
      give: true,
      kg: null,
    })
    run(3)
    assert.ok(game.corporation.credits > STARTS_WITH + 300, `${game.corporation.credits}`)
    assert.ok(game.corporation.earned > 300)
  })
})

describe('the cables outside', () => {
  it('go from one hull to the other', () => {
    const { game, ship, station, receive } = startAtOutpost()
    assert.deepEqual(cablesOf(game), [])
    game.order(dockables(game)[0].order)
    receive()
    const [cable, ...others] = cablesOf(game)
    assert.equal(others.length, 0)
    assert.ok(distance(cable.from, ship.position) <= ship.design.radiusM + 1)
    assert.ok(distance(cable.to, station.position) <= station.design.radiusM + 1)
  })
})
