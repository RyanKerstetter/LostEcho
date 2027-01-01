import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { bestOrePrice, stationsKnown } from '../../src/client/stations.ts'
import { distance } from '../../src/sim/math/vec3.ts'
import { MINERALS, type Mix } from '../../src/sim/minerals.ts'
import { startAtMarket, startAtOutpost, startMining } from './match.ts'

const pure = (wanted: string) =>
  Object.fromEntries(MINERALS.map((mineral) => [mineral, mineral === wanted ? 1 : 0])) as Mix

describe('a broadcast', () => {
  it('puts a station on the list, with its place and its prices', () => {
    const { game, post } = startAtMarket(60_000)
    const [station] = stationsKnown(game)
    assert.equal(station.name, post.design.label)
    assert.equal(station.own, false)
    assert.ok(distance(station.position, post.position) < 1)
    assert.ok(station.bulletin!.market!.offers.length > 10)
    assert.ok(game.time - station.bulletin!.time < 8)
  })

  it('gives its signal a name', () => {
    const { game } = startAtMarket(60_000)
    const [contact] = game.contacts.values()
    assert.equal(contact.name, 'TRADE POST')
    assert.equal(contact.station, true)
  })

  it('tells what ore is worth', () => {
    const { game } = startAtMarket(60_000)
    assert.ok(bestOrePrice(game, pure('gold'))! > 100 * bestOrePrice(game, pure('nickel'))!)
    // Rock is only good for slag.
    assert.ok(bestOrePrice(game, pure('rock'))! > 0)
    assert.ok(bestOrePrice(game, pure('rock'))! < 0.5 * bestOrePrice(game, pure('iron'))!)
    assert.equal(bestOrePrice(startMining(200).game, pure('gold')), null)
  })
})

describe('the list of stations', () => {
  it('starts with the player’s own', () => {
    const { game } = startAtOutpost()
    const [station] = stationsKnown(game)
    assert.ok(station.own)
    assert.equal(station.name, 'OUTPOST')
    assert.equal(station.bulletin, null)
  })
})
