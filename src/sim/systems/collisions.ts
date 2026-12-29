import { type Rock, surfaceRadius } from '../belt.ts'
import { applyCrash } from '../damage/hits.ts'
import { unrotate } from '../math/quat.ts'
import type { Rng } from '../math/rng.ts'
import { addScaled, dot, length, scale, sub } from '../math/vec3.ts'
import type { Ship } from '../ship.ts'

/** Ships are treated as balls of this size when they touch a rock. */
const SHIP_RADIUS_M = 10

/** Stops a ship at the surface of any rock it runs into, and damages it according to how hard it hit. */
export function runCollisions(ship: Ship, rocks: readonly Rock[], rng: Rng): void {
  for (const rock of rocks) {
    const offset = sub(ship.position, rock.position)
    const gap = length(offset)
    if (gap > rock.radiusM * 1.4 + SHIP_RADIUS_M || gap === 0) continue
    const outwards = scale(offset, 1 / gap)
    const surface = surfaceRadius(rock, outwards) + SHIP_RADIUS_M
    if (gap >= surface) continue
    ship.position = addScaled(rock.position, outwards, surface)
    const speedIn = -dot(ship.velocity, outwards)
    if (speedIn <= 0) continue
    if (!ship.destroyed) applyCrash(ship, speedIn, unrotate(ship.orientation, scale(outwards, -1)), rng)
    // It keeps a tenth of its speed as a bounce, and loses half of any speed along the surface.
    const along = addScaled(ship.velocity, outwards, speedIn)
    ship.velocity = addScaled(scale(along, 0.5), outwards, speedIn * 0.1)
  }
}
