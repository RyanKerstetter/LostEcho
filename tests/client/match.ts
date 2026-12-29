import { Game } from '../../src/client/game.ts'
import { createCursor, takeSnapshot } from '../../src/net/snapshot.ts'
import { applyCommand, type Command } from '../../src/sim/commands.ts'
import { fromAxisAngle, IDENTITY, UP } from '../../src/sim/math/quat.ts'
import { vec3 } from '../../src/sim/math/vec3.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { createWorld, stepWorld } from '../../src/sim/world.ts'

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
  if (gunsOff) for (const ship of world.ships) ship.weaponsFree = { autocannon: false, ciws: false }
  mine.position = vec3(0, 0, rangeM / 2)
  theirs.position = vec3(0, 0, -rangeM / 2)
  mine.orientation = mine.nav.targetOrientation = IDENTITY
  theirs.orientation = theirs.nav.targetOrientation = fromAxisAngle(UP, Math.PI)
  const sent: Command[] = []
  const game = new Game(0, world.sun, (command) => {
    sent.push(command)
    applyCommand(world, 0, command)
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
