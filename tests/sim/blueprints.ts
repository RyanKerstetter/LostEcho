import type { Blueprint, Config, Hull, Layout } from '../../src/sim/ships/blueprint.ts'
import { boxTiles, type TileAt, tileKey, type TileRow, toRows, type Walls } from '../../src/sim/ships/tiles.ts'

/** Rows for a solid block of tiles. */
export const blockRows = (min: TileAt, size: TileAt, walls: Walls = null): TileRow[] =>
  toRows(new Map(boxTiles({ min, size }).map((at) => [tileKey(at), walls])))

/** A block of 3 × 3 × 8 tiles with a mount on every side and one small engine. */
export const smallHull: Hull = {
  wallMm: 10,
  tiles: blockRows([-1, -1, -4], [3, 3, 8]),
  hardpoints: [
    { id: 'hardpoint-1', size: 'small', at: [0, 1, -2], side: 'top' },
    { id: 'hardpoint-2', size: 'small', at: [-1, 0, 1], side: 'left' },
    { id: 'hardpoint-3', size: 'small', at: [1, 0, -2], side: 'right' },
    { id: 'hardpoint-4', size: 'medium', at: [0, -1, 0], side: 'bottom' },
  ],
  thrusters: [{ id: 'thruster-1', part: 'thruster-150', at: [0, 0, 4] }],
}

export const smallLayout: Layout = {
  parts: [
    { id: 'computer-1', part: 'computer-1', at: [-1, -1, -4], axes: 'xyz' },
    { id: 'reactor-1', part: 'reactor-250', at: [-1, -1, -2], axes: 'xyz' },
    { id: 'gyro-1', part: 'gyro-200', at: [0, 0, 0], axes: 'xyz' },
    { id: 'tank-1', part: 'tank-2', at: [0, 0, 2], axes: 'xyz' },
    { id: 'coolant-1', part: 'coolant-40', at: [1, 1, -2], axes: 'xyz' },
    { id: 'coolant-2', part: 'coolant-40', at: [1, 1, -1], axes: 'xyz' },
    { id: 'regulator-1', part: 'regulator-4', at: [1, 1, 2], axes: 'xyz' },
    { id: 'hold-1', part: 'cargo-6', at: [-1, -1, 2], axes: 'xyz' },
  ],
  mounts: [
    { id: 'ciws-1', part: 'ciws-20', hardpoint: 'hardpoint-1', turned: false },
    { id: 'radiator-1', part: 'radiator-64', hardpoint: 'hardpoint-2', turned: false },
    { id: 'autocannon-1', part: 'autocannon-40', hardpoint: 'hardpoint-3', turned: false },
  ],
}

const never = { onLeak: false, onLowWater: false, onHotWater: false }

export const smallConfig: Config = {
  powerOrder: ['reactor-1', 'gyro-1', 'computer-1', 'coolant-1', 'coolant-2', 'thruster-1', 'autocannon-1', 'ciws-1'],
  off: [],
  lines: [
    {
      id: 'line-1',
      name: 'ENGINE ROOM',
      tank: 'coolant-1',
      valve: { block: 'regulator-1', number: 1 },
      open: true,
      shuts: { ...never, onLeak: true },
      parts: ['reactor-1', 'radiator-1', 'thruster-1'],
    },
    {
      id: 'line-2',
      name: 'THE REST',
      tank: 'coolant-1',
      valve: { block: 'regulator-1', number: 2 },
      open: true,
      shuts: never,
      parts: ['computer-1', 'gyro-1', 'ciws-1', 'autocannon-1'],
    },
    {
      id: 'line-3',
      name: 'BACKUP',
      tank: 'coolant-2',
      valve: null,
      open: true,
      shuts: never,
      parts: ['reactor-1', 'radiator-1'],
    },
  ],
  feeds: { 'thruster-1': 'tank-1' },
  start: {
    radiatorsOut: true,
    weaponsFree: { autocannon: true, ciws: false, railgun: true },
    fireFromM: { autocannon: null, ciws: 2000, railgun: null },
  },
}

export const smallShip: Blueprint = {
  id: 'ship-a',
  name: 'DART',
  hull: smallHull,
  layout: smallLayout,
  config: smallConfig,
}
