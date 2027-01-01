import { distance, type Vec3 } from '../../sim/math/vec3.ts'
import type { Ship } from '../../sim/ship.ts'
import { deltaVLeft } from '../../sim/systems/thrusters.ts'
import { planTrip, SLOWEST_MPS, speedFor, type TripPlan } from '../../sim/systems/trip.ts'
import type { Game } from '../game.ts'
import { createStepper } from '../ui/checklist.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { clockText, distanceText, speedText } from '../ui/format.ts'

/**
 * How to fly to the waypoint. Speed, time and delta-v depend on each other, so whichever of them the player changes, the others
 * follow. The ship itself only remembers the speed.
 */

const NAMES = { speed: 'SPEED', time: 'TIME', deltaV: 'ΔV' }
type Setting = keyof typeof NAMES
const SETTINGS = Object.keys(NAMES) as Setting[]

/** How far apart the round numbers are, around some value. */
const STEP_SIZES: Record<Setting, (value: number) => number> = {
  speed: (mps) => (mps < 50 ? 10 : mps < 500 ? 50 : mps < 1000 ? 100 : 250),
  time: (seconds) => (seconds < 180 ? 10 : seconds < 600 ? 30 : seconds < 1800 ? 60 : seconds < 7200 ? 300 : 1800),
  deltaV: (mps) => (mps < 100 ? 10 : mps < 1000 ? 50 : 100),
}
/** More than this share of the delta-v that is left, and there isn't enough to come back. */
const NO_WAY_BACK = 0.55

/** The next round number up or down. One that is as good as reached doesn't count. */
export function nextRound(value: number, by: 1 | -1, sizeAt: (value: number) => number): number {
  // Just below a number that ends in zeroes, the steps may be smaller than above it.
  const size = sizeAt(value + by * 0.01 * value)
  const near = 0.1 * size
  return by > 0 ? (Math.floor((value + near) / size) + 1) * size : (Math.ceil((value - near) / size) - 1) * size
}

/** The trip as it is now, and the fastest one there could be. */
function tripsOf(ship: Ship): { goal: Vec3; plan: TripPlan; fastest: TripPlan } | null {
  const goal = ship.nav.waypoint
  const plan = goal && planTrip(ship, goal)
  const fastest = goal && planTrip(ship, goal, Infinity)
  return plan && fastest ? { goal, plan, fastest } : null
}

const isFaster = (setting: Setting, by: 1 | -1): boolean => by > 0 === (setting !== 'time')
const canGo = (faster: boolean, { plan, fastest }: { plan: TripPlan; fastest: TripPlan }): boolean =>
  faster ? plan.speedMps < fastest.speedMps - 0.5 : plan.speedMps > SLOWEST_MPS + 0.5

/** The top speed after a step up or down of one of the settings, or null if it can't go any further. */
export function stepTrip(ship: Ship, setting: Setting, by: 1 | -1): number | null {
  const trips = tripsOf(ship)
  if (!trips || !canGo(isFaster(setting, by), trips)) return null
  const { goal, plan, fastest } = trips
  const now = { speed: plan.speedMps, time: plan.seconds, deltaV: plan.deltaVMps }[setting]
  const next = nextRound(now, by, STEP_SIZES[setting])
  if (setting === 'speed') return Math.max(SLOWEST_MPS, Math.min(fastest.speedMps, next))
  return speedFor(ship, goal, setting === 'time' ? { seconds: next } : { deltaVMps: next })
}

/** How far it is to a place, and how long the autopilot needs to get there: '84.0 KM  03:12'. */
export function tripText(ship: Ship, goal: Vec3): string {
  const plan = planTrip(ship, goal)
  const range = distanceText(distance(ship.position, goal))
  return plan ? `${range}  ${clockText(Math.round(plan.seconds))}` : range
}

/** The speed, time and delta-v of the trip to the waypoint, each with keys to change it. */
export function createTrip(game: Game) {
  const change = (topSpeedMps: number | null) =>
    game.order({ type: 'autopilotSettings', settings: { ...game.piloted.nav.settings, topSpeedMps } })
  const rows = SETTINGS.map((setting) => {
    const move = (by: 1 | -1) =>
      key(by > 0 ? '+' : '\u2212', () => {
        const speed = stepTrip(game.piloted, setting, by)
        if (speed !== null) change(speed)
      })
    const [down, up] = [move(-1), move(1)]
    return { setting, down, up, ...createStepper(down.element, up.element) }
  })
  const auto = key('AUTO', () => change(null))
  return {
    element: h(
      'div',
      { class: 'trip' },
      ...rows.map(({ setting, element }) => h('label', {}, h('span', { text: NAMES[setting] }), element)),
    ),
    /** Leaves the speed to the autopilot. */
    auto: auto.element,
    update(): void {
      const ship = game.piloted
      const trips = tripsOf(ship)
      const plan = trips?.plan
      const texts = plan && {
        speed: speedText(plan.speedMps),
        time: clockText(Math.round(plan.seconds)),
        deltaV: speedText(plan.deltaVMps),
      }
      for (const { setting, value, down, up } of rows) {
        const can = (by: 1 | -1) => !ship.destroyed && trips !== null && canGo(isFaster(setting, by), trips)
        setText(value, texts?.[setting] ?? '--')
        down.set({ disabled: !can(-1) })
        up.set({ disabled: !can(1) })
      }
      setColor(rows[2].value, plan && plan.deltaVMps > NO_WAY_BACK * deltaVLeft(ship) ? 'yellow' : 'white')
      auto.set({ lit: ship.nav.settings.topSpeedMps === null, disabled: ship.destroyed })
    },
  }
}
