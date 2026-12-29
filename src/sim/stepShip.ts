import type { Rng } from './math/rng.ts'
import type { Ship } from './ship.ts'
import { runCoolant } from './systems/coolant.ts'
import { runGyros } from './systems/gyros.ts'
import { runHeat } from './systems/heat.ts'
import { runPower } from './systems/power.ts'
import { runThrusters } from './systems/thrusters.ts'
import { runWear } from './systems/wear.ts'

/** Moves one ship forward by one tick. Each system reads what the ones before it decided, so the order matters. */
export function stepShip(ship: Ship, dt: number, rng: Rng): void {
  runPower(ship, dt)
  if (!ship.destroyed) runGyros(ship, dt)
  runThrusters(ship, dt)
  runHeat(ship, dt)
  runCoolant(ship, dt)
  if (ship.destroyed) return
  runWear(ship, dt, rng)
}
