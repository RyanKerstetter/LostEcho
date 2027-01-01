import { Account } from '../../src/client/account.ts'
import { Game } from '../../src/client/game.ts'
import type { MatchMode } from '../../src/net/protocol.ts'
import { createCursor, takeSnapshot } from '../../src/net/snapshot.ts'
import { createLobbies } from '../../src/server/lobbies.ts'
import { applyCommand, type Command } from '../../src/sim/commands.ts'
import { forGuns } from '../../src/sim/components/kinds.ts'
import { fromAxisAngle, IDENTITY, UP } from '../../src/sim/math/quat.ts'
import { add, vec3 } from '../../src/sim/math/vec3.ts'
import { createSandbox } from '../../src/sim/sandbox.ts'
import { createShip } from '../../src/sim/ship.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { openTradePost } from '../../src/sim/trade/tradePost.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { createWorld, stepWorld, type World } from '../../src/sim/world.ts'
import { person } from '../server/person.ts'
import { atRock, PROSPECTOR } from '../sim/miner.ts'
import { atOutpost } from '../sim/stations.ts'

/** An account that nothing can be saved in. */
export const noAccount = () => new Account(() => {})

/** The page of a player on team 0. What it orders reaches the world at once. */
function watch(world: World, mode: MatchMode, onSent: (command: Command) => void = () => {}) {
  const { sun, shipsPerTeam, stationsPerTeam } = world
  const game = new Game({ mode, team: 0, sun, shipsPerTeam, stationsPerTeam }, noAccount(), (message) => {
    if (message.type !== 'command') return
    onSent(message.command)
    applyCommand(world, 0, message.command)
  })
  const cursor = createCursor()
  const receive = () => game.receive(takeSnapshot(world, 0, cursor))
  /** Lets the match run, with an update ten times a second. */
  const run = (seconds: number) => {
    const ticks = Math.round(seconds * SETTINGS.ticksPerSecond)
    for (let i = 1; i <= ticks; i++) {
      stepWorld(world)
      if (i % 2 === 0) receive()
    }
  }
  return { game, receive, run }
}

/** A miner beside an asteroid of about a certain size in the open belt, as its player's page sees it. */
export function startMining(radiusM: number, awayM = 600) {
  const place = atRock(radiusM, awayM)
  const page = watch(place.world, 'belt')
  page.receive()
  return { ...place, ...page }
}

const prospector = buildDesign(PROSPECTOR)

/** A miner `awayM` from the middle of the trade post, as its player's page sees it. */
export function startAtMarket(awayM = 250) {
  const world = createSandbox(5)
  world.rocks = []
  const post = openTradePost(world)
  const position = add(post.position, vec3(0, awayM, 0))
  const ship = createShip({ id: 90, team: 0, number: 1, design: prospector, position })
  world.ships.push(ship)
  const page = watch(world, 'belt')
  page.run(5)
  return { world, post, ship, ...page }
}

/** A miner beside the player's own station. */
export function startAtOutpost(awayM = 200) {
  const { world, station } = atOutpost()
  const ship = createShip({ id: 90, team: 0, number: 1, design: prospector, position: vec3(0, awayM, 0) })
  world.ships.push(ship)
  const page = watch(world, 'belt')
  page.receive()
  page.game.fly(ship.id)
  return { world, station, ship, ...page }
}

/**
 * A match as a player's page sees it, with one ship a side, `rangeM` apart and nose to nose, and no rocks. What the page
 * orders reaches the server at once. All guns are off, unless `gunsOff` is false: then they are as they are at the start of a
 * real match.
 */
export function startMatch(rangeM: number, { gunsOff = true } = {}) {
  const world = createWorld(1)
  world.rocks = []
  world.ships = [0, 1].map((team) => world.ships.find((ship) => ship.team === team)!)
  const [mine, theirs] = world.ships
  if (gunsOff) for (const ship of world.ships) ship.weaponsFree = forGuns(false)
  mine.position = vec3(0, 0, rangeM / 2)
  theirs.position = vec3(0, 0, -rangeM / 2)
  mine.orientation = mine.nav.targetOrientation = IDENTITY
  theirs.orientation = theirs.nav.targetOrientation = fromAxisAngle(UP, Math.PI)
  const sent: Command[] = []
  const { game, receive, run } = watch(world, 'battle', (command) => sent.push(command))
  /** Finds the enemy with the search radar and makes it the target. */
  const pick = () => {
    game.order({ type: 'radar', on: true })
    run(5)
    const [contact] = game.contacts.values()
    game.order({ type: 'target', contactId: contact.id })
    run(0.2)
    return contact
  }
  const lockOn = () => {
    pick()
    game.order({ type: 'lock', on: true })
    run(5)
  }
  receive()
  return { world, game, mine, theirs, sent, receive, run, pick, lockOn }
}

/** A sandbox as its host's page sees it, with a real lobby behind it. */
export function startSandbox() {
  const clock = { now: 0 }
  const lobbies = createLobbies({ now: () => clock.now, seed: () => 1 })
  let game: Game | null = null
  const client: Parameters<typeof lobbies.receive>[0] = {
    player: person('ada'),
    send(message) {
      if (message.type === 'match') game = new Game(message, noAccount(), (reply) => lobbies.receive(client, reply))
      if (message.type === 'snapshot') game!.receive(message.snapshot)
    },
  }
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) {
      clock.now += 50
      lobbies.update()
    }
  }
  lobbies.receive(client, { type: 'create' })
  lobbies.receive(client, { type: 'start', fresh: true })
  run(0.2)
  return { game: game! as Game, run }
}
