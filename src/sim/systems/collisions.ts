import { LARGEST_ROCK_M, LARGEST_SURFACE, type Rocks, rocksNear, surfaceRadius } from '../belt.ts'
import { applyCrash } from '../damage/hits.ts'
import { rotate, unrotate } from '../math/quat.ts'
import type { Rng } from '../math/rng.ts'
import { addScaled, distance, dot, length, normalize, scale, sub, type Vec3 } from '../math/vec3.ts'
import { isStation, type Ship } from '../ship.ts'
import type { ShipDesign } from '../ships/designs.ts'
import { TILE_M } from '../ships/tiles.ts'

/** Ships are treated as balls when they touch something. A ship is long and thin, so the ball is this much smaller than it. */
const BALL_SHARE = 0.67
const ballOf = ({ design }: Ship): number => design.radiusM * BALL_SHARE

/** Stops a ship at the surface of anything it runs into, and damages it according to how hard it hit. */
export function runCollisions(ship: Ship, { rocks, ships, rng }: Obstacles, dt: number): void {
  if (isStation(ship)) return
  hitRocks(ship, rocks, rng)
  for (const other of ships) if (other !== ship && isStation(other)) hitStation(ship, other, rng, dt)
}

/** What a ship can run into. */
interface Obstacles {
  rocks: Rocks
  ships: readonly Ship[]
  rng: Rng
}

function hitRocks(ship: Ship, rocks: Rocks, rng: Rng): void {
  const radiusM = ballOf(ship)
  for (const rock of rocksNear(rocks, ship.position, LARGEST_ROCK_M * LARGEST_SURFACE + radiusM)) {
    const offset = sub(ship.position, rock.position)
    const gap = length(offset)
    if (gap > rock.radiusM * LARGEST_SURFACE + radiusM || gap === 0) continue
    const outwards = scale(offset, 1 / gap)
    const surface = surfaceRadius(rock, outwards) + radiusM
    if (gap >= surface) continue
    ship.position = addScaled(rock.position, outwards, surface)
    bounce(ship, outwards, rng)
  }
}

/** Damages a ship for the speed it had towards a surface, and sends it away from there. */
function bounce(ship: Ship, outwards: Vec3, rng: Rng): void {
  const speedIn = -dot(ship.velocity, outwards)
  if (speedIn <= 0) return
  if (!ship.destroyed) applyCrash(ship, speedIn, unrotate(ship.orientation, scale(outwards, -1)), rng)
  // It keeps a tenth of its speed as a bounce, and loses half of any speed along the surface.
  const along = addScaled(ship.velocity, outwards, speedIn)
  ship.velocity = addScaled(scale(along, 0.5), outwards, speedIn * 0.1)
}

/** A ship that runs into a station comes off worst: the station doesn't notice. */
function hitStation(ship: Ship, station: Ship, rng: Rng, dt: number): void {
  const radiusM = ballOf(ship)
  const nearM = station.design.radiusM + radiusM
  const movedM = length(ship.velocity) * dt
  if (distance(ship.position, station.position) > nearM + movedM) return
  // A fast ship could be past a station between one tick and the next, so look at every place it has been.
  const steps = Math.max(1, Math.ceil(movedM / radiusM))
  for (let i = steps - 1; i >= 0; i--) {
    const place = addScaled(ship.position, ship.velocity, (-dt * i) / steps)
    if (distance(place, station.position) > nearM) continue
    const outwards = outOf(station, place, radiusM)
    if (!outwards) continue
    ship.position = addScaled(place, normalize(outwards), length(outwards))
    bounce(ship, normalize(outwards), rng)
    return
  }
}

/** The way out for a ball that is in a station, as far as it has to move. Null if it doesn't touch it. */
function outOf({ design, position, orientation }: Ship, place: Vec3, radiusM: number): Vec3 | null {
  const local = unrotate(orientation, sub(place, position))
  let deepest = 0
  let way: Vec3 | null = null
  for (const { low, high } of boxesOf(design)) {
    const nearest: Vec3 = {
      x: Math.max(low.x, Math.min(high.x, local.x)),
      y: Math.max(low.y, Math.min(high.y, local.y)),
      z: Math.max(low.z, Math.min(high.z, local.z)),
    }
    const offset = sub(local, nearest)
    const gap = length(offset)
    if (radiusM - gap <= deepest) continue
    deepest = radiusM - gap
    // Right inside of it, away from the middle of the station is as good a way as any.
    way = gap > 0 ? scale(offset, 1 / gap) : normalize(local, { x: 0, y: 1, z: 0 })
  }
  return way && rotate(orientation, scale(way, deepest))
}

interface Corners {
  low: Vec3
  high: Vec3
}
const boxes = new WeakMap<ShipDesign, Corners[]>()

/** Everything solid about a station, in its own axes: its hull, and what is mounted on it. */
function boxesOf(design: ShipDesign): Corners[] {
  const known = boxes.get(design)
  if (known) return known
  const { hull, slots } = design
  const { x: ox, y: oy, z: oz } = hull.originM
  const solid = [
    ...hull.tiles.map(([x, y, z, count]): Corners => {
      const low = { x: ox + x * TILE_M, y: oy + y * TILE_M, z: oz + z * TILE_M }
      return { low, high: { x: low.x + TILE_M, y: low.y + TILE_M, z: low.z + count * TILE_M } }
    }),
    ...slots
      .filter(({ inside }) => !inside)
      .map(({ position, size }): Corners => {
        const half = scale(size, 0.5)
        return { low: sub(position, half), high: addScaled(position, half, 1) }
      }),
  ]
  boxes.set(design, solid)
  return solid
}
