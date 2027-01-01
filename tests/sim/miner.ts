import { readFileSync } from 'node:fs'
import { applyCommand, type Command } from '../../src/sim/commands.ts'
import { addScaled, vec3 } from '../../src/sim/math/vec3.ts'
import { type Asteroid, OpenBelt } from '../../src/sim/openBelt.ts'
import { createSandbox } from '../../src/sim/sandbox.ts'
import { createShip } from '../../src/sim/ship.ts'
import { findBlueprint } from '../../src/sim/ships/blueprint.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { readDesigns } from '../../src/sim/ships/read.ts'
import { run } from './battlefield.ts'

const file = readFileSync(new URL('../../public-ships/prospector.json', import.meta.url), 'utf8')
/** The public ship that is made for mining. */
export const PROSPECTOR = findBlueprint('prospector', readDesigns(JSON.parse(file)).ships)!

type Order = Command extends infer C ? (C extends Command ? Omit<C, 'shipId'> : never) : never

/** A miner at rest beside an asteroid of about a certain size, with its nose to it. */
export function atRock(radiusM: number, awayM = 600) {
  const world = createSandbox(11)
  const belt = world.rocks as OpenBelt
  belt.loadAround([vec3(0, 0, 0)])
  const fit = ({ radiusM: size }: Asteroid) => Math.abs(Math.log(size / radiusM))
  const rock = [...belt].reduce((a, b) => (fit(b) < fit(a) ? b : a))
  const outwards = vec3(0, 0, 1)
  const ship = createShip({
    id: 1,
    team: 0,
    number: 1,
    design: buildDesign(PROSPECTOR),
    position: addScaled(rock.position, outwards, 1.4 * rock.radiusM + awayM),
  })
  world.ships.push(ship)
  const order = (command: Order) => applyCommand(world, 0, { ...command, shipId: ship.id } as Command)
  const chart = world.pictures[0].chart
  run(world, 1.1)
  return { world, belt, rock, ship, order, known: () => chart.get(rock.id) }
}
