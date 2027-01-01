import type { Vec3 } from '../../sim/math/vec3.ts'
import type { Box, Side, TileAt } from '../../sim/ships/tiles.ts'
import { alongAxis, type Axis, onPlane, type Ray, toArray } from './pick.ts'

/** What the tools of the editor have in common: where the pointer is, how far it has gone, and what is typed on the way. */

export interface Pointer {
  ray: Ray
  /** How far up the screen it is, in tiles. */
  height: number
  /** The axis you look along most, and whether you are on its side of the higher numbers. */
  view: { axis: Axis; up: boolean }
  shift: boolean
  ctrl: boolean
}

/** The keys that are held down with another one. */
export interface Held {
  shift?: boolean
  ctrl?: boolean
  alt?: boolean
}

/** A frame that was drawn on the screen to select what is inside. */
export interface Frame {
  has(point: Vec3): boolean
  /** The line of sight to a point. */
  rayTo(point: Vec3): Ray
  /** The side of the ship that you see most of. */
  facing: Side
  /** Whether to keep what was selected before. */
  isMore: boolean
}

/** What the picture of the ship needs from the tools of a step. They know nothing about the screen. */
export interface Tools {
  /** Goes up with every change to what is shown. */
  readonly version: number
  /** Whether something is being done that takes the next click. */
  readonly isBusy: boolean
  /** Whether a click selects something, instead of making something. */
  readonly isSelecting: boolean
  /** Whether everything on the way of the pointer counts, and not only where it ends up. */
  readonly isStroking: boolean
  /** What is being done, in a few words. */
  readonly readout: string
  move(pointer: Pointer): void
  leave(): void
  down(pointer: Pointer): void
  up(pointer: Pointer): void
  /** The pointer was pressed on something and is being dragged away. Returns whether that goes along. */
  grab(pointer: Pointer): boolean
  doubleClick(pointer: Pointer): void
  selectWithin(frame: Frame): void
  /** Returns whether the key meant anything. */
  key(key: string, held?: Held): boolean
  cancel(): boolean
  /** The space around what is selected, or null if nothing is. */
  readonly selectedBox: Box | null
}

/** The smallest box around some others. */
export function boxAroundAll(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null
  const low = [0, 1, 2].map((axis) => Math.min(...boxes.map(({ min }) => min[axis])))
  const high = [0, 1, 2].map((axis) => Math.max(...boxes.map(({ min, size }) => min[axis] + size[axis])))
  return { min: [low[0], low[1], low[2]], size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]] }
}

export const middleOf = ({ min, size }: Box): Vec3 => ({
  x: min[0] + size[0] / 2,
  y: min[1] + size[1] / 2,
  z: min[2] + size[2] / 2,
})

interface Point {
  x: number
  y: number
}

/** The places on the way from one point to another, none further than `most` from the one before. */
export function stepsTo(from: Point, to: Point, most: number): Point[] {
  const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / most))
  const part = (i: number, a: number, b: number) => (i === count ? b : a + ((b - a) * i) / count)
  return Array.from({ length: count }, (_, i) => ({ x: part(i + 1, from.x, to.x), y: part(i + 1, from.y, to.y) }))
}

/** Before the pointer has been anywhere, it is as if you looked straight down. */
export const NOWHERE: Pointer = {
  ray: { from: { x: 0, y: 100, z: 0 }, direction: { x: 0, y: -1, z: 0 } },
  height: 0,
  view: { axis: 1, up: true },
  shift: false,
  ctrl: false,
}

const onAxis = (axis: Axis, value: number): TileAt => [
  axis === 0 ? value : 0,
  axis === 1 ? value : 0,
  axis === 2 ? value : 0,
]

/** How far the pointer has gone along an axis, in whole tiles. `middle` is the place that it holds. */
export function along(from: Pointer, now: Pointer, middle: Vec3, axis: Axis): number {
  const [a, b] = [alongAxis(from.ray, middle, axis), alongAxis(now.ray, middle, axis)]
  if (a !== null && b !== null) return Math.round(b - a) + 0
  // Straight towards you or away from you nothing seems to move, so up and down on the screen have to do.
  return Math.round((now.height - from.height) * (now.view.up ? 1 : -1)) + 0
}

/** How far the pointer has gone in the plane across an axis, in whole tiles. */
export function across(from: Pointer, now: Pointer, middle: Vec3, axis: Axis): TileAt {
  const height = toArray(middle)[axis]
  const [a, b] = [onPlane(from.ray, axis, height), onPlane(now.ray, axis, height)]
  if (!a || !b) return [0, 0, 0]
  const start = toArray(a)
  const [x, y, z] = toArray(b).map((value, i) => (i === axis ? 0 : Math.round(value - start[i]) + 0))
  return [x, y, z]
}

/** The keys and names of the axes, as in other 3D programs: X across, Y forwards, and Z up. */
const AXES = {
  x: { axis: 0, way: 1 },
  y: { axis: 2, way: -1 },
  z: { axis: 1, way: 1 },
} as const
/** A size as X, Y and Z: across, along and up. */
export const sizeText = ([x, y, z]: Readonly<TileAt>): string => [x, z, y].join('\u00d7')

type AxisName = keyof typeof AXES
const AXIS_NAMES = Object.keys(AXES) as AxisName[]
const isAxisName = (key: string): key is AxisName => key in AXES

/** What is typed while something moves: the axis it keeps to, and how far it goes. */
export class Typed {
  /** The axis it keeps to, or the one it stays off. */
  axis: { name: AxisName; only: boolean } | null = null
  text = ''

  /** Returns whether the key was meant for this. */
  key(key: string, { shift = false }: Held = {}): boolean {
    if (isAxisName(key)) {
      const isSame = this.axis?.name === key && this.axis.only === !shift
      this.axis = isSame ? null : { name: key, only: !shift }
    } else if (/^\d$/.test(key)) this.text = (this.text + key).slice(0, 4)
    else if (key === '-') this.text = this.text.startsWith('-') ? this.text.slice(1) : `-${this.text}`
    else if (key === 'Backspace') this.text = this.text.slice(0, -1)
    else return false
    return true
  }

  get number(): number | null {
    return /\d/.test(this.text) ? Number(this.text) : null
  }

  /** How far something goes: as far as was typed, or else as far as the pointer went. */
  move(from: Pointer, now: Pointer, middle: Vec3): TileAt {
    const { axis, way } = AXES[this.axis?.name ?? 'x']
    if (this.number !== null) return onAxis(axis, this.number * way + 0)
    if (!this.axis) return across(from, now, middle, now.view.axis)
    return this.axis.only ? onAxis(axis, along(from, now, middle, axis)) : across(from, now, middle, axis)
  }

  /** The same in words: 'X 2  Y 3'. */
  describe(by: TileAt): string {
    const { axis, number } = this
    const names = AXIS_NAMES.filter((name) => {
      if (number !== null) return name === (axis?.name ?? 'x')
      return !axis || (axis.name === name) === axis.only
    })
    return names.map((name) => `${name.toUpperCase()} ${by[AXES[name].axis] * AXES[name].way + 0}`).join('  ')
  }
}
