import { createBelt, type Rock } from './belt.ts'
import { fromAxisAngle, UP } from './math/quat.ts'
import { createRng, type Rng } from './math/rng.ts'
import { normalize, type Vec3 } from './math/vec3.ts'
import { type Battlefield, runSensors } from './sensors/runSensors.ts'
import { createPicture } from './computer/picture.ts'
import { viewTarget } from './computer/target.ts'
import { SETTINGS, TICK_S } from './settings.ts'
import { holdHill, type Score } from './hill.ts'
import { createShip, type Ship, type TeamId } from './ship.ts'
import { stepShip } from './stepShip.ts'
import { runCollisions } from './systems/collisions.ts'
import { runNavigation } from './systems/navigation.ts'
import { runGuns } from './weapons/guns.ts'
import { createGunfire, type Gunfire, runShells } from './weapons/shells.ts'

/** A whole match: everything that is really there, and what each team knows about it. Only the server has one. */
export interface World extends Battlefield {
  tick: number
  gunfire: Gunfire
  /** Direction to the sun. It is off to one side of the line between the teams, so it favours neither. */
  sun: Vec3
  /** Points earned by holding the hill. */
  score: Score
  winner: TeamId | null
}

/** Where the ships of one team start, as angles round the middle from the centre of its wedge, from left to right. */
function startAngles(rng: Rng): number[] {
  const { shipsPerTeam, startWedgeDeg, startSeparationDeg } = SETTINGS
  // Spread the ships over what is left of the wedge without the gaps, and then put the gaps in.
  const room = startWedgeDeg - (shipsPerTeam - 1) * startSeparationDeg
  return Array.from({ length: shipsPerTeam }, () => rng.range(0, room))
    .sort((a, b) => a - b)
    .map((angle, i) => ((angle + i * startSeparationDeg - startWedgeDeg / 2) * Math.PI) / 180)
}

export function createWorld(seed: number): World {
  const rng = createRng(seed)
  const ships: Ship[] = []
  for (const team of [0, 1] as const) {
    startAngles(rng).forEach((angle, i) => {
      const around = team === 0 ? angle : angle + Math.PI
      ships.push(
        createShip({
          id: ships.length + 1,
          team,
          number: i + 1,
          design: 'brawler',
          position: {
            x: (Math.sin(around) * SETTINGS.startGapM) / 2,
            y: i % 2 === 0 ? -1000 : 1500,
            z: (Math.cos(around) * SETTINGS.startGapM) / 2,
          },
          orientation: fromAxisAngle(UP, around),
        }),
      )
    })
  }
  return {
    tick: 0,
    time: 0,
    gunfire: createGunfire(),
    rng,
    ships,
    rocks: createBelt(
      SETTINGS.belt,
      rng,
      ships.map((ship) => ship.position),
    ),
    pictures: [createPicture(0), createPicture(1)],
    sun: normalize({ x: 1, y: 0.35, z: 0 }),
    score: [0, 0],
    winner: null,
  }
}

/** The rocks a team has seen, which are the ones its ships can steer around. */
export const chartedRocks = (world: Pick<World, 'rocks' | 'pictures'>, team: TeamId): Rock[] =>
  world.rocks.filter((rock) => world.pictures[team].chartedRocks.has(rock.id))

export function stepWorld(world: World): void {
  world.tick++
  world.time = world.tick * TICK_S
  const charts = [chartedRocks(world, 0), chartedRocks(world, 1)]
  for (const ship of world.ships) {
    if (!ship.destroyed) {
      runNavigation(ship, charts[ship.team], viewTarget(world.pictures[ship.team], ship, world.time), world.time)
    }
    stepShip(ship, TICK_S, world.rng)
    runCollisions(ship, world.rocks, world.rng)
  }
  runGuns(world, TICK_S)
  runShells(world)
  runSensors(world, TICK_S)
  if (world.winner !== null) return
  holdHill(world.score, world.ships, TICK_S)
  world.winner = findWinner(world)
}

/** A match ends when one team has no ships left, or when one has enough points. */
function findWinner({ ships, score }: World): TeamId | null {
  const alive = (team: TeamId) => ships.some((ship) => ship.team === team && !ship.destroyed)
  if (!alive(0) || !alive(1)) return alive(1) ? 1 : 0
  if (Math.max(...score) < SETTINGS.hill.pointsToWin) return null
  return score[1] > score[0] ? 1 : 0
}
