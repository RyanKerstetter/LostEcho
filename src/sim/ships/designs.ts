import type { Body, Part } from '../components/kinds.ts'
import type { Vec3 } from '../math/vec3.ts'
import type { CoolantLine, StartState } from './blueprint.ts'
import type { Echo } from './echo.ts'
import type { TileRow } from './tiles.ts'

/** A component's place in a ship, and what it is connected to. */
export interface Slot {
  id: string
  label: string
  /** A part from components/parts.ts. */
  part: string
  /** Centre and size in the ship's own axes, in metres. The nose points along -z, up is +y, and right is +x. */
  position: Vec3
  size: Vec3
  /** Behind the walls of the hull, instead of on the outside. */
  inside: boolean
  /** For something on the outside of the hull: the way out from it. */
  outwards: Vec3 | null
  /** For something on a hardpoint: what of it reaches into the hull. */
  roots: readonly Body[]
  /** For a gun: the way it points when it has no target. */
  facing: Vec3
  /** For a thruster: the tank that feeds it. */
  feedSlot: string | null
  /** When there isn't enough electricity, higher numbers are fed first. */
  priority: number
  /** Whether it is switched on when the ship arrives. */
  startsOn: boolean
}

/** The hull of a ship: its tiles, and where they are. */
export interface HullShape {
  tiles: readonly TileRow[]
  /** Thickness of the walls of every tile that doesn't have its own, in millimetres. */
  wallMm: number
  /** Where the tile [0, 0, 0] begins, in the ship's own axes, in metres. */
  originM: Vec3
  /** Its own centre of mass. */
  centreM: Vec3
  /** The hull as a component, with numbers that follow from its tiles. */
  spec: Part<'hull'>
}

/**
 * A type of ship, ready to build ships from. It is worked out from a saved design (see blueprint.ts) by compile.ts, and never
 * changes after that. The middle of its axes is its centre of mass with full tanks.
 */
export interface ShipDesign {
  /** The id of the saved ship it was made from. */
  id: string
  label: string
  /** It has no thrusters and never moves. */
  station: boolean
  hull: HullShape
  /** Everything on the ship is nearer to its middle than this. */
  radiusM: number
  /** How big the ship looks to radar from each side. Smaller is harder to see. */
  radarCrossSectionM2: Echo
  slots: readonly Slot[]
  /** The coolant lines. A component uses the first one it is on that works. */
  lines: readonly CoolantLine[]
  start: StartState
}
