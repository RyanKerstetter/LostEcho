import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { canScan, laserStates, minedRock, scanLeft } from '../../src/client/mining.ts'
import { cargoRows, mineralsAboard, nameOfItem } from '../../src/client/panels/cargo.ts'
import { listRocks } from '../../src/client/panels/nav.ts'
import { classText, makeupText, shareText } from '../../src/client/ui/format.ts'
import { rockName } from '../../src/sim/belt.ts'
import { fromAxisAngle, UP } from '../../src/sim/math/quat.ts'
import { addScaled, distance, vec3 } from '../../src/sim/math/vec3.ts'
import { mixOf } from '../../src/sim/minerals.ts'
import { storeOre } from '../../src/sim/systems/cargo.ts'
import { startMining } from './match.ts'

type Mining = ReturnType<typeof startMining>
const texts = ({ game }: Mining) => {
  const { rock, lasers } = laserStates(game)
  return [rock[0], lasers[0]]
}

describe('mining, as the page shows it', () => {
  it('is about the nearest rock in reach, unless another one is picked', () => {
    const match = startMining(100)
    const { game, rock } = match
    assert.equal(minedRock(game)?.id, rock.id)
    const other = { ...game.rocks.get(rock.id)!, id: 'other', position: addScaled(rock.position, vec3(1, 0, 0), 5000) }
    game.rocks.put(other)
    assert.equal(minedRock(game)?.id, rock.id)
    game.piloted.mining = { rockId: 'other', position: other.position }
    assert.equal(minedRock(game)?.id, 'other')
  })

  it('goes from nothing to cutting with one switch, and says how well it cuts from here', () => {
    const match = startMining(100, 200)
    const { game, rock, run } = match
    assert.match(texts(match)[0], new RegExp(`^${rockName(rock.id)}  \\d+ M$`))
    assert.match(texts(match)[1], /^(TURN|READY {2}\d\d%)$/)
    game.order({ type: 'laser', on: true })
    run(2)
    assert.match(texts(match)[1], /^CUTTING {2}\d{3} KG\/S {2}[78]\d%$/)
  })

  it('says what keeps the lasers from cutting', () => {
    const match = startMining(100, 3000)
    const { game, rock, ship, run } = match
    assert.deepEqual(texts(match), ['NONE IN REACH', 'TOO FAR'])
    game.order({ type: 'mine', rockId: rock.id })
    run(0.5)
    assert.match(texts(match)[0], new RegExp(`^${rockName(rock.id)}`))
    assert.equal(texts(match)[1], 'TOO FAR')
    ship.position = addScaled(ship.position, vec3(0, 0, -1), 2400)
    ship.orientation = fromAxisAngle(UP, 2)
    run(0.1)
    assert.equal(texts(match)[1], 'TURN')
    storeOre(ship, 'other', rock.mix, 1e9)
    run(0.1)
    assert.equal(texts(match)[1], 'HOLD FULL')
  })

  it('knows when a rock can be scanned, and how long it still takes', () => {
    const { game, rock, ship, run } = startMining(100)
    const known = () => game.rocks.get(rock.id)!
    assert.deepEqual([canScan(game, known()), scanLeft(game, known())], [true, null])
    game.order({ type: 'scan', rockId: rock.id })
    run(1)
    const left = scanLeft(game, known())!
    assert.ok(left > 2 && left < 3.5, `${left}`)
    run(5)
    assert.equal(scanLeft(game, known()), null)
    assert.ok(Math.abs(known().survey!.massKg - rock.massKg) < 1)
    ship.position = addScaled(ship.position, vec3(0, 0, 1), 6000)
    run(0.2)
    assert.equal(canScan(game, known()), false)
  })
})

describe('the list of asteroids', () => {
  it('has the saved ones, or the nearest, from near to far', () => {
    const { game, rock, run } = startMining(100)
    assert.deepEqual(listRocks(game, 'saved'), [])
    game.order({ type: 'saveRock', rockId: rock.id, saved: true })
    run(0.2)
    assert.deepEqual(
      listRocks(game, 'saved').map(({ id }) => id),
      [rock.id],
    )
    for (const [id, away] of [
      ['far', 9000],
      ['near', 200],
    ] as const)
      game.rocks.put({
        ...game.rocks.get(rock.id)!,
        id,
        saved: false,
        position: addScaled(game.piloted.position, UP, away),
      })
    const near = listRocks(game, 'near')
    assert.equal(near[0].id, 'near')
    const ranges = near.map(({ position }) => distance(position, game.piloted.position))
    assert.deepEqual(
      ranges,
      [...ranges].sort((a, b) => a - b),
    )
  })
})

describe('the cargo page', () => {
  it('has a line for each kind of round and each asteroid, with its mass', () => {
    const { game, rock, ship, receive } = startMining(100)
    storeOre(ship, rock.id, rock.mix, 20_000)
    storeOre(ship, 'other', mixOf({ iron: 0.5, rock: 0.5 }), 1000)
    receive()
    const rows = cargoRows(game.piloted)
    assert.deepEqual(
      rows.map(({ name }) => name),
      ['20 MM ROUNDS', rockName(rock.id), rockName('other')],
    )
    assert.deepEqual([rows[1].massKg, rows[2].massKg], [20_000, 1000])
    assert.equal(rows[2].detail, 'IRON 50%')
    assert.match(rows[0].detail, /^\d+$/)
  })

  it('calls what a railgun fires slugs', () => {
    assert.equal(nameOfItem('ammo-30'), '30 MM SLUGS')
    assert.equal(nameOfItem('ammo-60'), '60 MM SLUGS')
    assert.equal(nameOfItem('ammo-100'), '100 MM ROUNDS')
  })

  it('adds up what all the ore is made of', () => {
    const { game, rock, ship, receive } = startMining(100)
    storeOre(ship, rock.id, rock.mix, 20_000)
    storeOre(ship, 'other', mixOf({ iron: 0.5, rock: 0.5 }), 1000)
    receive()
    const minerals = mineralsAboard(game.piloted)
    assert.ok(Math.abs(minerals.iron - (20_000 * rock.mix.iron + 500)) < 1)
  })
})

describe('what something is made of', () => {
  it('is written with the most first, and without the rock', () => {
    assert.equal(makeupText(mixOf({ nickel: 0.083, iron: 0.627, rock: 0.29 })), 'IRON 63%  NICKEL 8.3%')
    assert.equal(makeupText(mixOf({ iron: 0.7, gold: 0.0042, rock: 0.2958 })), 'IRON 70%  GOLD 0.42%')
    assert.equal(makeupText(mixOf({ rock: 1 })), 'ROCK')
    assert.equal(makeupText(mixOf({ iron: 0.02, gold: 1e-9, rock: 0.98 })), 'IRON 2.0%', 'it has run out of gold')
  })

  it('is written exactly enough to find a little gold', () => {
    assert.deepEqual([0.314, 0.00523, 0.0000312, 0].map(shareText), ['31.4%', '0.52%', '0.003%', '0%'])
    assert.deepEqual(
      ['C', 'I', undefined].map((of) => classText(of as 'C')),
      ['C-TYPE', 'ICY', '--'],
    )
  })
})
