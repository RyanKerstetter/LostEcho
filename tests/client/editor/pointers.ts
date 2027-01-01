import { Account } from '../../../src/client/account.ts'
import type { Frame, Pointer } from '../../../src/client/editor/gestures.ts'
import type { Axis } from '../../../src/client/editor/pick.ts'
import { Workspace } from '../../../src/client/editor/workspace.ts'
import type { Side, TileAt } from '../../../src/sim/ships/tiles.ts'
import { axisOf, SIDES } from '../../../src/sim/ships/tiles.ts'

/** The pointer over a place, looking straight at one side of the ship. */
export function over([x, y, z]: TileAt, side: Side = 'top', held: Partial<Pointer> = {}): Pointer {
  const way = SIDES[side]
  const from = { x: x + way[0] * 50, y: y + way[1] * 50, z: z + way[2] * 50 }
  const axis: Axis = axisOf(side)
  return {
    ray: { from, direction: { x: 0 - way[0], y: 0 - way[1], z: 0 - way[2] } },
    height: 0,
    view: { axis, up: way[axis] > 0 },
    shift: false,
    ctrl: false,
    ...held,
  }
}

/** Looks from above, and sees the pointer this far up the screen, in tiles. */
export const raised = (at: TileAt, height: number): Pointer => over(at, 'top', { height })

/** A frame drawn on the screen around some places, looking straight at one side of the ship. */
export const frame = (has: Frame['has'], isMore = false, facing: Side = 'top'): Frame => ({
  has,
  facing,
  isMore,
  rayTo: ({ x, y, z }) => over([x, y, z], facing).ray,
})

let ids = 0
/** A workspace of its own, with nothing in it. */
export const newWorkspace = (): Workspace => new Workspace(new Account(() => {}), null, () => `ship-${++ids}`)
