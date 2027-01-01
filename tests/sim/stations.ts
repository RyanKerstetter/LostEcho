import { applyCommand, type Command } from '../../src/sim/commands.ts'
import { forGuns } from '../../src/sim/components/kinds.ts'
import { spawnShip } from '../../src/sim/fleet.ts'
import { type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import { createSandbox } from '../../src/sim/sandbox.ts'
import type { Ship, TeamId } from '../../src/sim/ship.ts'
import type { Blueprint } from '../../src/sim/ships/blueprint.ts'
import type { World } from '../../src/sim/world.ts'
import { blockRows } from './blueprints.ts'

/** A block of 17 × 11 × 30 tiles with everything a small station needs: power, two refineries, holds, tanks and a dock. */
export const OUTPOST: Blueprint = {
  id: 'outpost',
  name: 'OUTPOST',
  hull: {
    station: true,
    wallMm: 20,
    tiles: blockRows([-8, -5, -15], [17, 11, 30]),
    hardpoints: [
      { id: 'top-1', size: 'large', at: [0, 5, -10], side: 'top' },
      { id: 'top-2', size: 'medium', at: [0, 5, 8], side: 'top' },
      { id: 'left-1', size: 'large', at: [-8, 0, 0], side: 'left' },
      { id: 'right-1', size: 'large', at: [8, 0, 0], side: 'right' },
      { id: 'front-1', size: 'medium', at: [0, 0, -15], side: 'front' },
    ],
    thrusters: [],
  },
  layout: {
    parts: [
      { id: 'computer-1', part: 'computer-1', at: [-7, -5, -15], axes: 'xyz' },
      { id: 'reactor-1', part: 'reactor-6000', at: [-6, -5, 8], axes: 'xyz' },
      { id: 'radar-1', part: 'radar-x10', at: [-5, -5, -15], axes: 'xyz' },
      { id: 'coolant-1', part: 'coolant-1200', at: [0, -5, 8], axes: 'xyz' },
      { id: 'refinery-1', part: 'refinery-1', at: [-6, -5, -5], axes: 'xyz' },
      { id: 'refinery-2', part: 'refinery-1', at: [0, -5, -5], axes: 'xyz' },
      { id: 'hold-1', part: 'cargo-560', at: [-7, 0, -13], axes: 'xyz' },
      { id: 'hold-2', part: 'cargo-560', at: [3, 0, -13], axes: 'xyz' },
      { id: 'tank-1', part: 'tank-480', at: [-6, 0, 5], axes: 'xyz' },
    ],
    mounts: [
      { id: 'dock-1', part: 'dock-medium', hardpoint: 'front-1', turned: false },
      { id: 'panel-1', part: 'solar-500', hardpoint: 'top-2', turned: false },
      { id: 'radiator-1', part: 'radiator-2700', hardpoint: 'left-1', turned: false },
      { id: 'radiator-2', part: 'radiator-2700', hardpoint: 'right-1', turned: false },
    ],
  },
  config: {
    powerOrder: [],
    off: [],
    lines: [
      {
        id: 'line-1',
        name: 'LINE 1',
        tank: 'coolant-1',
        valve: null,
        open: true,
        shuts: { onLeak: false, onLowWater: false, onHotWater: false },
        parts: ['reactor-1', 'refinery-1', 'refinery-2', 'radiator-1', 'radiator-2'],
      },
    ],
    feeds: {},
    start: {
      radiatorsOut: true,
      weaponsFree: forGuns(true),
      fireFromM: forGuns(null),
    },
  },
}

type Order = Command extends infer C ? (C extends Command ? Omit<C, 'shipId'> : never) : never
export const tell = (world: World, ship: Ship, order: Order): boolean =>
  applyCommand(world, ship.team, { ...order, shipId: ship.id } as Command)

/** Empty space with a station in the middle of it. */
export function atOutpost({ team = 0 as TeamId, at = vec3(0, 0, 0) as Vec3 } = {}) {
  const world = createSandbox(5)
  world.rocks = []
  const station = spawnShip(world, { plans: OUTPOST, team, near: null, around: at })
  if (!station) throw new Error('no room for the station')
  station.position = at
  return { world, station }
}
