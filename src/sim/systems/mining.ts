import { LARGEST_ROCK_M, LARGEST_SURFACE, type Rock, surfaceRadius } from '../belt.ts'
import { performance } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import type { Chart } from '../computer/chart.ts'
import { type Solution, solutionForRock } from '../computer/solution.ts'
import { rotate } from '../math/quat.ts'
import { add, addScaled, distance, dot, normalize, sub, type Vec3 } from '../math/vec3.ts'
import { OpenBelt } from '../openBelt.ts'
import { componentsOf, type Ship } from '../ship.ts'
import { turnTowards } from '../weapons/guns.ts'
import type { World } from '../world.ts'
import { roomForKg, storeOre } from './cargo.ts'

/**
 * Mining lasers. Like guns, all they need is a solution: where something is, and how it moves. For an asteroid that is easy,
 * because it stays where it is. While they are switched on they cut up the asteroid that the player picked, or else the nearest
 * one that they reach, and what comes off goes straight into the holds.
 */

/** The nearest place on a rock, straight towards its middle. */
export function surfaceFrom(rock: Rock, from: Vec3): Vec3 {
  const outwards = normalize(sub(from, rock.position))
  return addScaled(rock.position, outwards, surfaceRadius(rock, outwards))
}

/** How far it is to there. */
export const metresToRock = (rock: Rock, from: Vec3): number => distance(from, surfaceFrom(rock, from))

/** The laser points this close to where it should before it cuts. */
const ON_ROCK_COS = Math.cos(0.02)

export const lensOf = (ship: Ship, laser: Component<'miningLaser'>): Vec3 =>
  add(ship.position, rotate(ship.orientation, laser.position))

/** How much of its full rate a laser cuts at from some distance. Its light spreads out, so it is best from close by. */
export const cuttingShare = ({ halfAtM }: Component<'miningLaser'>['spec'], metres: number): number =>
  1 / (1 + (metres / halfAtM) ** 2)

/** The known asteroid that the lasers of a ship are for: the one that was picked, or else the nearest that one of them reaches. */
export function rockForLasers(ship: Ship, chart: Pick<Chart, 'get' | 'near'>): Rock | null {
  if (ship.mining) return chart.get(ship.mining.rockId) ?? null
  const reachM = Math.max(0, ...componentsOf(ship, 'miningLaser').map(({ spec }) => spec.reachM))
  let nearest: Rock | null = null
  let leastM = reachM
  for (const rock of chart.near(ship.position, reachM + LARGEST_ROCK_M * LARGEST_SURFACE)) {
    const metres = metresToRock(rock, ship.position)
    if (metres < leastM) [nearest, leastM] = [rock, metres]
  }
  return nearest
}

export function runMining(
  { ships, rocks, pictures, time }: Pick<World, 'ships' | 'rocks' | 'pictures' | 'time'>,
  dt: number,
): void {
  if (!(rocks instanceof OpenBelt)) return
  for (const ship of ships) {
    const lasers = componentsOf(ship, 'miningLaser')
    if (lasers.length === 0 || !(ship.team in pictures)) continue
    const rock =
      ship.mining || lasers.some(({ state }) => state.on) ? rockForLasers(ship, pictures[ship.team].chart) : null
    const solution = rock && solutionForRock(rock, time)
    for (const laser of lasers) {
      aim(ship, laser, solution, dt)
      cut(ship, laser, rock, rocks, dt)
    }
  }
}

function aim(ship: Ship, laser: Component<'miningLaser'>, solution: Solution | null, dt: number): void {
  const { spec, state } = laser
  if (performance(laser) === 0) return
  const rest = rotate(ship.orientation, laser.facing)
  // Light gets there at once, so there is no need to aim ahead.
  const wanted = solution ? normalize(sub(solution.position, lensOf(ship, laser))) : rest
  state.aim = turnTowards(rest, turnTowards(state.aim, wanted, spec.turnRadPerS * dt), spec.swingRad)
}

function cut(ship: Ship, laser: Component<'miningLaser'>, target: Rock | null, rocks: OpenBelt, dt: number): void {
  const { spec, state } = laser
  state.kgPerS = 0
  // It asks for power first, and cuts as soon as it gets it.
  const wasCutting = state.rockId !== null
  const asteroid = state.on && target && canCut(ship, laser, target) ? rocks.get(target.id) : undefined
  state.rockId = asteroid?.id ?? null
  if (!asteroid || !wasCutting) return
  const share = cuttingShare(spec, metresToRock(asteroid, lensOf(ship, laser)))
  const wantedKg = spec.kgPerS * share * performance(laser) * dt
  const kg = Math.min(wantedKg, roomForKg(ship, asteroid.mix))
  storeOre(ship, asteroid.id, rocks.mine(asteroid, kg), kg)
  state.kgPerS = kg / dt
  // With full holds there is no point in going on.
  if (roomForKg(ship, asteroid.mix) < 1) switchLasers(ship, false)
}

/** Whether a laser is near enough to an asteroid, and points at it. */
export function canCut(ship: Ship, laser: Component<'miningLaser'>, rock: Rock): boolean {
  const lens = lensOf(ship, laser)
  if (metresToRock(rock, lens) > laser.spec.reachM) return false
  return dot(laser.state.aim, normalize(sub(rock.position, lens))) > ON_ROCK_COS
}

export function switchLasers(ship: Ship, on: boolean): void {
  for (const { state } of componentsOf(ship, 'miningLaser')) {
    state.on = on
    if (!on) Object.assign(state, { rockId: null, kgPerS: 0 })
  }
}

/** Picks the asteroid that the lasers of a ship are for, and keeps its nose on it unless the autopilot is flying. */
export function pickRock(ship: Ship, { id, position }: Rock): void {
  ship.mining = { rockId: id, position }
  if (ship.nav.autopilot === 'off') ship.nav.pointing = 'rock'
}

/** Leaves it to the lasers again. */
export function releaseRock(ship: Ship): void {
  ship.mining = null
  if (ship.nav.pointing !== 'rock') return
  ship.nav.pointing = 'manual'
  ship.nav.targetOrientation = ship.orientation
}
