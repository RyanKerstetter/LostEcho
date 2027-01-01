import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findMessages } from '../../src/client/flight/messages.ts'
import { Game } from '../../src/client/game.ts'
import { createCursor, takeSnapshot } from '../../src/net/snapshot.ts'
import { createWorld, stepWorld } from '../../src/sim/world.ts'
import { componentsOf, type Ship } from '../../src/sim/ship.ts'
import { store, storeOre, take, takeRounds } from '../../src/sim/systems/cargo.ts'
import { noAccount, startAtMarket, startAtOutpost, startMatch, startMining } from './match.ts'

function startGame() {
  const world = createWorld(5)
  const game = new Game(
    { mode: 'battle', team: 0, sun: world.sun, shipsPerTeam: 2, stationsPerTeam: 1 },
    noAccount(),
    () => {},
  )
  const cursor = createCursor()
  const receive = () => game.receive(takeSnapshot(world, 0, cursor))
  receive()
  return { world, game, receive }
}
const texts = (game: Game) => findMessages(game).map((message) => message.text)

test('a quiet start has no messages', () => {
  assert.deepEqual(texts(startGame().game), [])
})

test('the pilot is told while the other player is disconnected', () => {
  const { game } = startGame()
  game.otherPlayer = 'away'
  assert.deepEqual(texts(game), ['OTHER PLAYER DISCONNECTED'])
  game.otherPlayer = 'connected'
  assert.deepEqual(texts(game), [])
})

test('playing alone is not reported as a disconnected player', () => {
  const { game } = startGame()
  game.otherPlayer = 'empty'
  assert.deepEqual(texts(game), [])
})

test('an overheating component is reported by name', () => {
  const { world, game, receive } = startGame()
  const reactor = world.ships[0].components.find((component) => component.kind === 'reactor')!
  reactor.temperatureK = reactor.spec.heat.maxTempK + 50
  receive()
  assert.deepEqual(texts(game), [`${reactor.label} OVERHEATING`])
})

/** The first of this team's ships on the server, and one of its components. */
const part = (world: ReturnType<typeof createWorld>, slot: string) =>
  world.ships[0].components.find((component) => component.slot === slot)!

test('a component that switched itself off is reported, and one the player switched off is not', () => {
  const { world, game, receive } = startGame()
  const radar = part(world, 'radar')
  Object.assign(radar, { enabled: false, tripped: true, temperatureK: 900 })
  receive()
  assert.deepEqual(texts(game), ['RADAR SHUT DOWN, TOO HOT'])
  radar.tripped = false
  receive()
  assert.deepEqual(texts(game), [])
})

test('the pilot is warned about an enemy lock radar for as long as it points at the ship', () => {
  const { world, game, receive } = startGame()
  world.ships[0].lockWarningS = world.time
  receive()
  assert.deepEqual(texts(game), ['ENEMY RADAR LOCKED ON TO US'])
  world.time += 5
  receive()
  assert.deepEqual(texts(game), [])
})

test('a hit is reported for a few seconds', () => {
  const { world, game, receive } = startGame()
  world.ships[0].lastHit = { time: world.time, from: { x: 1, y: 0, z: 0 }, weapon: 'autocannon' }
  receive()
  assert.deepEqual(texts(game), ['HIT BY AUTOCANNON FROM 090'])
  world.time += 10
  receive()
  assert.deepEqual(texts(game), [])
})

test('trouble with the coolant is reported, with how much water is left', () => {
  const { world, game, receive } = startGame()
  const tank = part(world, 'coolant-1')
  assert.ok(tank.kind === 'coolant')
  tank.faults.push('water-leak')
  tank.state.waterKg = 62
  receive()
  assert.deepEqual(texts(game), ['MAIN COOLANT LEAKING, 62% LEFT'])
  tank.faults.length = 0
  Object.assign(part(world, 'gyro'), { faults: ['coolant-leak'], leaksFrom: 'line-6' })
  receive()
  assert.deepEqual(texts(game), ['MAIN COOLANT LEAKING, 62% LEFT'])
  part(world, 'gyro').faults.length = 0
  tank.temperatureK = tank.spec.heat.maxTempK
  receive()
  assert.deepEqual(texts(game), ['MAIN COOLANT BOILING, 62% LEFT'])
  tank.state.waterKg = 0
  receive()
  assert.deepEqual(texts(game), ['MAIN COOLANT LOST'])
})

test('a coolant line that shut itself is reported by name, and no longer as a leak', () => {
  const { world, game, receive } = startGame()
  Object.assign(part(world, 'gyro'), { faults: ['coolant-leak'], leaksFrom: 'line-6' })
  stepWorld(world)
  receive()
  assert.deepEqual(texts(game), ['SYSTEMS LINE SHUT'])
})

test('a target that was seen to be destroyed is reported by name', () => {
  const { game, theirs, run, lockOn } = startMatch(3000)
  lockOn()
  const [{ name }] = game.contacts.values()
  theirs.destroyed = true
  run(0.5)
  assert.ok(texts(game).includes(`${name} DESTROYED`))
})

test('a new echo is only announced once it looks like a ship, because the first sweep finds every rock', () => {
  // Too far away to see its heat.
  const { game, theirs, run } = startMatch(12_000)
  theirs.velocity = { x: 150, y: 0, z: 0 }
  game.order({ type: 'radar', on: true })
  run(0.2)
  assert.equal(game.contacts.size, 1)
  assert.deepEqual(texts(game), [])
  run(8)
  const [{ id }] = game.contacts.values()
  assert.deepEqual(texts(game), [`NEW SHIP ${game.contacts.get(id)!.name}`])
})

/** Leaves this share of the propellant in every tank. */
const drain = (ship: Ship, share: number) => {
  for (const { spec, state } of componentsOf(ship, 'tank')) state.propellantKg = share * spec.capacityKg
}

test('the pilot is warned when the fuel runs low, and when it is gone', () => {
  const { world, game, receive } = startGame()
  drain(world.ships[0], 0.3)
  receive()
  assert.deepEqual(texts(game), [])
  drain(world.ships[0], 0.2)
  receive()
  assert.deepEqual(texts(game), ['HYDROLOX LOW, 20% LEFT'])
  drain(world.ships[0], 0)
  receive()
  assert.deepEqual(texts(game), ['OUT OF HYDROLOX'])
})

test('the pilot is warned when the ship is too fast for the fuel it has left', () => {
  const { world, game, receive } = startGame()
  drain(world.ships[0], 0.1)
  world.ships[0].velocity = { x: 1500, y: 0, z: 0 }
  world.rocks = []
  receive()
  assert.ok(texts(game).includes('NOT ENOUGH HYDROLOX TO STOP'), texts(game).join(' / '))
})

test('guns without ammunition are reported', () => {
  const { mine, game, receive } = startMatch(12_000)
  takeRounds(mine, 40, 1e6)
  receive()
  assert.deepEqual(texts(game), ['NO 40 MM AMMO'])
})

test('a miner is told when its holds are full', () => {
  const { game, rock, ship, receive } = startMining(3, 300)
  assert.deepEqual(texts(game), [])
  storeOre(ship, 'other', rock.mix, 1e9)
  receive()
  assert.deepEqual(texts(game), ['HOLD FULL'])
})

test('a station is not told that it has no fuel to fly with', () => {
  const { game, station, run } = startAtOutpost()
  game.fly(station.id)
  run(1)
  assert.deepEqual(
    texts(game).filter((text) => text.includes('HYDROLOX')),
    [],
  )
})

test('a reactor that is running out of uranium is reported, unless there is more in the hold', () => {
  const { game, ship, receive } = startAtOutpost()
  const uranium = () => texts(game).filter((text) => text.includes('URANIUM'))
  const [reactor] = componentsOf(ship, 'reactor')
  reactor.state.uraniumKg = 0.08 * reactor.spec.coreKg
  receive()
  assert.deepEqual(uranium(), ['URANIUM LOW, 8% LEFT'])
  store(ship, { type: 'material', material: 'uranium', kg: 5 })
  receive()
  assert.deepEqual(uranium(), [])
  take(ship, 'material-uranium', 5)
  reactor.state.uraniumKg = 0
  receive()
  assert.deepEqual(uranium(), ['OUT OF URANIUM'])
})

test('a station that is heard for the first time is called a station', () => {
  const { game } = startAtMarket(20_000)
  assert.ok(texts(game).includes('NEW STATION TRADE POST'), texts(game).join())
})
