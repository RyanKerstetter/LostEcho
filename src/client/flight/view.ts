import {
  conjugate,
  FORWARD,
  fromAxisAngle,
  multiply,
  normalizeQuat,
  type Quat,
  RIGHT,
  rotate,
  UP,
} from '../../sim/math/quat.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'

/** As far up or down as you can look: just short of straight, where left and right lose their meaning. */
const STEEPEST = 1.5
/** How quickly the view gets round to something it was told to look at. */
const TURNS_IN_S = 0.18

/**
 * Which way the view outside looks. It belongs to the player and not to the ship: it stays level with the belt, and only the
 * mouse, or a key that asks for it, ever turns it.
 */
export function createView() {
  /** Radians round to the left of north, and up from level. */
  let turn = 0
  let tilt = 0
  let goal: { turn: number; tilt: number } | null = null

  const orientation = (): Quat => multiply(fromAxisAngle(UP, turn), fromAxisAngle(RIGHT, tilt))
  const anglesOf = ({ x, y, z }: Vec3) => ({ turn: Math.atan2(-x, -z), tilt: limit(Math.atan2(y, Math.hypot(x, z))) })

  return {
    orientation,
    drag(right: number, down: number): void {
      goal = null
      turn -= right
      tilt = limit(tilt - down)
    },
    /** Jumps to where a ship is pointing. */
    lookAhead(ship: Quat): void {
      goal = null
      ;({ turn, tilt } = anglesOf(rotate(ship, FORWARD)))
    },
    /** Turns to a direction, smoothly. */
    lookAt(direction: Vec3): void {
      goal = anglesOf(direction)
    },
    step(dt: number): void {
      if (!goal) return
      const share = 1 - Math.exp(-dt / TURNS_IN_S)
      const left = Math.atan2(Math.sin(goal.turn - turn), Math.cos(goal.turn - turn))
      turn += left * share
      tilt += (goal.tilt - tilt) * share
      if (Math.hypot(left, goal.tilt - tilt) < 1e-4) goal = null
    },
  }
}

export type View = ReturnType<typeof createView>

const limit = (tilt: number): number => Math.max(-STEEPEST, Math.min(STEEPEST, tilt))

/** Turns the view by hand, and a ship with it, so that the ship goes the way the mouse does. Returns where it should point. */
export function turnWithView(view: View, ship: Quat, right: number, down: number): Quat {
  const before = view.orientation()
  view.drag(right, down)
  return normalizeQuat(multiply(multiply(view.orientation(), conjugate(before)), ship))
}
