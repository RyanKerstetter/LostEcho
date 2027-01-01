import type { Blueprint, Hull, Layout, PlacedPart } from '../../src/sim/ships/blueprint.ts'
import { defaultConfig } from '../../src/sim/ships/config.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { blockRows } from './blueprints.ts'

/** Ships built around a railgun that looks out of the nose. */

/** A block of tiles with a mount on its nose and another on its roof. */
const hullFor = (size: 'medium' | 'large'): Hull => {
  const [across, along] = size === 'medium' ? [5, 14] : [7, 22]
  const half = (across - 1) / 2
  return {
    wallMm: 10,
    tiles: blockRows([-half, -half, 0], [across, across, along]),
    hardpoints: [
      { id: 'nose', size, at: [0, 0, 0], side: 'front' },
      { id: 'roof', size, at: [0, half, along - 4], side: 'top' },
    ],
    thrusters: [{ id: 'thruster-1', part: 'thruster-150', at: [0, 0, along] }],
  }
}

const layoutFor = (size: 'medium' | 'large', lockRadar: string): Layout => {
  /** `behind` is the first layer of tiles that the rails leave free. */
  const [half, along, behind] = size === 'medium' ? [2, 14, 5] : [3, 22, 9]
  const reactor: PlacedPart =
    size === 'medium'
      ? { id: 'reactor-1', part: 'reactor-800', at: [-2, -2, 8], axes: 'xyz' }
      : { id: 'reactor-1', part: 'reactor-6000', at: [-2, -3, 14], axes: 'xyz' }
  return {
    parts: [
      { id: 'computer-1', part: 'computer-1', at: [-half, -half, behind], axes: 'xyz' },
      reactor,
      { id: 'gyro-1', part: 'gyro-200', at: [half - 1, -half, behind], axes: 'xyz' },
      { id: 'tank-1', part: 'tank-2', at: [half - 1, -half, along - 3], axes: 'xyz' },
      { id: 'coolant-1', part: 'coolant-40', at: [half, half, 2], axes: 'xyz' },
      { id: 'hold-1', part: 'cargo-6', at: [-half, half - 1, behind], axes: 'xyz' },
      { id: 'radar-1', part: 'radar-short', at: [-half, -half, along - 3], axes: 'xyz' },
    ],
    mounts: [
      { id: 'railgun-1', part: size === 'medium' ? 'railgun-30' : 'railgun-60', hardpoint: 'nose', turned: false },
      { id: 'lock-1', part: lockRadar, hardpoint: 'roof', turned: false },
    ],
  }
}

/** The plans of a ship with a railgun of either size. */
export function lancePlans(size: 'medium' | 'large' = 'medium', lockRadar = 'lock-radar-1'): Blueprint {
  const [hull, layout] = [hullFor(size), layoutFor(size, lockRadar)]
  return { id: `lance-${size}`, name: 'LANCE', hull, layout, config: defaultConfig(hull, layout) }
}

export const lance = (size: 'medium' | 'large' = 'medium', lockRadar?: string) =>
  buildDesign(lancePlans(size, lockRadar))
