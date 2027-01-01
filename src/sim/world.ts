import { createBelt, LARGEST_SURFACE, type Obstacle, type Rocks } from './belt.ts'
import { fromAxisAngle, UP } from './math/quat.ts'
import { createRng, type Rng, shuffle } from './math/rng.ts'
import { normalize, type Vec3 } from './math/vec3.ts'
import { type Battlefield, isCrewed, runSensors } from './sensors/runSensors.ts'
import { createPicture } from './computer/picture.ts'
import { viewTarget } from './computer/target.ts'
import { OpenBelt } from './openBelt.ts'
import { SETTINGS, TICK_S } from './settings.ts'
import { holdHill, type Score } from './hill.ts'
import { createShip, isStation, type Ship, type TeamId } from './ship.ts'
import type { Blueprint } from './ships/blueprint.ts'
import { BRAWLER_PLANS } from './ships/brawler.ts'
import { designFor } from './ships/compile.ts'
import { stepShip } from './stepShip.ts'
import { runCollisions } from './systems/collisions.ts'
import { runDocking } from './systems/docking.ts'
import { runIndustry } from './systems/industry.ts'
import { runMining } from './systems/mining.ts'
import { runNavigation } from './systems/navigation.ts'
import { runSolar } from './systems/solar.ts'
import { type Corporation, newCorporation } from './trade/market.ts'
import { supplyTraders } from './trade/tradePost.ts'
import { runGuns } from './weapons/guns.ts'
import { createGunfire, type Gunfire, runShells } from './weapons/shells.ts'

/** A whole match: everything that is really there, and what each team knows about it. Only the server has one. */
export interface World extends Battlefield {
  tick: number
  gunfire: Gunfire
  /** Direction to the sun. It is off to one side of the line between the teams, so it favours neither. */
  sun: Vec3
  /** Points earned by holding the hill. Null where there is no hill, and nobody wins. */
  score: Score | null
  winner: TeamId | null
  /** Whoever plays without a player. They get to think before every step. */
  commanders: Commander[]
  /** What each ship was built from, by its id, for a world that can be saved. */
  plans: Map<number, Blueprint>
  /** The most ships that one team may have, and the most stations besides those. */
  shipsPerTeam: number
  stationsPerTeam: number
  /** The money of each team. */
  corporations: Record<TeamId, Corporation>
}

/** Something that gives orders to ships, as a player would. */
export interface Commander {
  think(world: World): void
}

/** A world with rocks and nothing else. */
export function emptyWorld(seed: number, rng: Rng, rocks: Rocks): World {
  return {
    seed,
    tick: 0,
    time: 0,
    gunfire: createGunfire(),
    rng,
    ships: [],
    rocks,
    pictures: { 0: createPicture(0), 1: createPicture(1) },
    sun: normalize({ x: 1, y: 0.35, z: 0 }),
    score: null,
    winner: null,
    commanders: [],
    plans: new Map(),
    shipsPerTeam: SETTINGS.shipsPerTeam,
    stationsPerTeam: 0,
    corporations: { 0: newCorporation(), 1: newCorporation() },
  }
}

/** Where the ships of one team start, in no particular order: how far round the middle, from the centre of the team's wedge. */
function startAngles(count: number, rng: Rng): number[] {
  const { startWedgeDeg, startSeparationDeg } = SETTINGS
  const apart = Math.min(startSeparationDeg, startWedgeDeg / 2 / Math.max(1, count - 1))
  // Spread the ships over what is left of the wedge without the gaps, and then put the gaps in.
  const room = startWedgeDeg - (count - 1) * apart
  const angles = Array.from({ length: count }, () => rng.range(0, room))
    .sort((a, b) => a - b)
    .map((angle, i) => ((angle + i * apart - startWedgeDeg / 2) * Math.PI) / 180)
  return shuffle(angles, rng)
}

const USUAL_FLEET: readonly Blueprint[] = Array.from({ length: SETTINGS.shipsPerTeam }, () => BRAWLER_PLANS)

/**
 * A battle for the hill. The ships start at random places, all as far from the middle. Both sides get the same ones, unless the
 * second has its own.
 */
export function createWorld(
  seed: number,
  fleet: readonly Blueprint[] = USUAL_FLEET,
  other: readonly Blueprint[] = fleet,
): World {
  const rng = createRng(seed)
  const { startGapM, startHeightM } = SETTINGS
  const ships: Ship[] = []
  for (const [team, own] of [fleet, other].entries()) {
    const angles = startAngles(own.length, rng)
    own.forEach((plans, i) => {
      const around = team === 0 ? angles[i] : angles[i] + Math.PI
      const y = rng.range(-startHeightM, startHeightM)
      const flat = Math.sqrt((startGapM / 2) ** 2 - y ** 2)
      ships.push(
        createShip({
          id: ships.length + 1,
          team,
          number: i + 1,
          design: designFor(plans),
          position: { x: Math.sin(around) * flat, y, z: Math.cos(around) * flat },
          orientation: fromAxisAngle(UP, around),
        }),
      )
    })
  }
  const clear = ships.map((ship) => ship.position)
  const world = emptyWorld(seed, rng, createBelt(SETTINGS.belt, rng, clear))
  return { ...world, ships, shipsPerTeam: Math.max(fleet.length, other.length), score: [0, 0] }
}

/** A ship minds the rocks this near to it. Even at several kilometres a second that leaves enough time to go round one. */
const MINDS_ROCKS_WITHIN_M = 150_000

/** The rocks and stations near a place that a team has seen, which are the ones its ships can steer around. */
export function obstaclesNear({ ships, pictures }: World, team: TeamId, place: Vec3): Obstacle[] {
  const { chart, stations } = pictures[team]
  const near: Obstacle[] = chart.near(place, MINDS_ROCKS_WITHIN_M)
  for (const ship of ships)
    if (isStation(ship) && (ship.team === team || stations.has(ship.id))) near.push(asRock(ship))
  return near
}

/** A station as a rock that is just as big. */
const asRock = ({ id, position, design }: Ship): Obstacle => ({
  id: `station-${id}`,
  position,
  radiusM: design.radiusM / LARGEST_SURFACE,
  seed: 0,
  isBall: true,
})

/** Only the autopilot looks out for rocks. */
const isGuided = ({ nav }: Ship): boolean => nav.autopilot !== 'off'

export function stepWorld(world: World): void {
  for (const commander of world.commanders) commander.think(world)
  world.tick++
  world.time = world.tick * TICK_S
  const { rocks } = world
  if (rocks instanceof OpenBelt) {
    rocks.loadAround(world.ships.filter((ship) => isCrewed(world, ship)).map(({ position }) => position))
    rocks.loadDistant()
  }
  supplyTraders(world)
  runSolar(world, TICK_S)
  runDocking(world, TICK_S)
  for (const ship of world.ships) {
    if (!ship.destroyed && isCrewed(world, ship)) {
      const picture = world.pictures[ship.team]
      const known = isGuided(ship) ? obstaclesNear(world, ship.team, ship.position) : []
      runNavigation(ship, known, viewTarget(picture, ship, world.time), world.time, world.sun)
    }
    stepShip(ship, TICK_S, world.rng)
    runCollisions(ship, world, TICK_S)
  }
  runMining(world, TICK_S)
  runIndustry(world.ships, world.time, TICK_S)
  runGuns(world, TICK_S)
  runShells(world)
  runSensors(world, TICK_S)
  if (world.winner !== null || !world.score) return
  holdHill(world.score, world.ships, TICK_S)
  world.winner = findWinner(world.ships, world.score)
}

/** A match ends when one team has no ships left, or when one has enough points. */
function findWinner(ships: readonly Ship[], score: Score): TeamId | null {
  const alive = (team: TeamId) => ships.some((ship) => ship.team === team && !ship.destroyed)
  if (!alive(0) || !alive(1)) return alive(1) ? 1 : 0
  if (Math.max(...score) < SETTINGS.hill.pointsToWin) return null
  return score[1] > score[0] ? 1 : 0
}
