import { blockingRock } from '../belt.ts'
import { performance } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import { between, multiply, normalizeQuat, type Quat, rotate, unrotate } from '../math/quat.ts'
import { addScaled, dot, normalize, type Vec3, vec3, ZERO } from '../math/vec3.ts'
import { SUNLIGHT_W_PER_M2 } from '../physics.ts'
import { componentsOf, isStation, type Ship } from '../ship.ts'
import type { ShipDesign } from '../ships/designs.ts'
import type { World } from '../world.ts'

/**
 * Solar panels. A fixed one lies flat over its mount and faces the way that does. One on a mast turns about it, so it only
 * misses the sun when that stands right over the mast. This far from the sun even a large one gives little.
 */

/** A rock nearer than this can put a ship in its shadow. */
const SHADOWS_REACH_M = 30_000
const LOOKS_EVERY_S = 1

type Panel = Component<'solarPanel'>

/** How much of the sunlight a panel catches, from 0 to 1. `sun` is the way to the sun, in the ship's own axes. */
export function catches({ spec, outwards }: Pick<Panel, 'spec' | 'outwards'>, sun: Vec3): number {
  const along = outwards ? dot(outwards, sun) : 0
  return spec.tracks ? Math.sqrt(Math.max(0, 1 - along ** 2)) : Math.max(0, along)
}

/** What a panel gives when it catches all the light there is. */
export const mostSolarW = ({ areaM2, efficiency }: Panel['spec']): number => areaM2 * efficiency * SUNLIGHT_W_PER_M2

export const isInShadow = ({ rocks, sun }: Pick<World, 'rocks' | 'sun'>, place: Vec3): boolean =>
  blockingRock(rocks, place, addScaled(place, sun, SHADOWS_REACH_M)) !== null

/** Works out what every panel gives right now. */
export function runSolar(
  { ships, rocks, sun, time }: Pick<World, 'ships' | 'rocks' | 'sun' | 'time'>,
  dt: number,
): void {
  const looks = Math.floor(time / LOOKS_EVERY_S) !== Math.floor((time - dt) / LOOKS_EVERY_S)
  for (const ship of ships) {
    const panels = componentsOf(ship, 'solarPanel')
    if (panels.length === 0) continue
    // Neither a station nor what is around it ever moves.
    if (looks && !isStation(ship)) ship.inShadow = isInShadow({ rocks, sun }, ship.position)
    const toSun = unrotate(ship.orientation, sun)
    for (const panel of panels) {
      panel.state.sunlit = ship.inShadow ? 0 : catches(panel, toSun)
      panel.state.outputW = mostSolarW(panel.spec) * panel.state.sunlit * performance(panel)
    }
  }
}

const bestSides = new WeakMap<ShipDesign, Vec3 | null>()

/** The way that has to point to the sun for a ship to get the most from its panels, in its own axes. Null if it has none. */
export function sunnySide({ design, components }: Pick<Ship, 'design' | 'components'>): Vec3 | null {
  const known = bestSides.get(design)
  if (known !== undefined) return known
  const panels = componentsOf({ components }, 'solarPanel')
  const gives = (side: Vec3) => panels.reduce((sum, panel) => sum + mostSolarW(panel.spec) * catches(panel, side), 0)
  const fixed = panels.filter(({ spec }) => !spec.tracks)
  const together = fixed.reduce((sum, { spec, outwards }) => addScaled(sum, outwards ?? ZERO, mostSolarW(spec)), ZERO)
  const sides = [vec3(0, 1, 0), normalize(together, vec3(0, 1, 0))]
  for (const x of [-1, 0, 1])
    for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) sides.push(normalize({ x, y, z }))
  const best = panels.length > 0 ? sides.reduce((a, b) => (gives(b) > gives(a) + 1e-6 ? b : a)) : null
  bestSides.set(design, best)
  return best
}

/** How a ship has to lie for that, with as little turning as possible. */
export function facingSun(ship: Pick<Ship, 'design' | 'components' | 'orientation'>, sun: Vec3): Quat | null {
  const side = sunnySide(ship)
  return side && normalizeQuat(multiply(between(rotate(ship.orientation, side), sun), ship.orientation))
}
