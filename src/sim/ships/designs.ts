import type { Vec3 } from '../math/vec3.ts'
import { brawler } from './brawler.ts'

/** A place in a ship where a part is fitted. */
export interface Slot {
  id: string
  label: string
  /** A part from components/parts.ts. */
  part: string
  /** Centre and size in the ship's own axes, in metres. The nose points along -z, up is +y, and right is +x. */
  position: Vec3
  size: Vec3
  /** For a thruster: the slot of the tank that feeds it. */
  feedSlot?: string
  /**
   * The coolant tanks it is piped to, best first. It uses the first that works, so any after that are backups. Pipe radiators
   * to every loop that should lose heat to space. A loop with no radiators still works, as a store of cold water.
   */
  coolant?: string[]
  /** For a gun: the way it points when it has no target. Straight ahead unless this says otherwise. */
  facing?: Vec3
}

/** A type of ship: plain data, so a ship designer can make more of them later. */
export interface ShipDesign {
  id: string
  label: string
  /** Outside size, used for hits and collisions. */
  sizeM: Vec3
  /** Armour thickness on each side, in millimetres of steel. */
  armourMm: { front: number; side: number; rear: number }
  /** How big the ship looks to radar from each side. Smaller is harder to see. */
  radarCrossSectionM2: { front: number; side: number; rear: number }
  slots: Slot[]
}

export const DESIGNS = { brawler } satisfies Record<string, ShipDesign>

export type DesignId = keyof typeof DESIGNS
