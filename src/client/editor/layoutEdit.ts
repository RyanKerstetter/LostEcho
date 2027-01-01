import { getPart } from '../../sim/components/parts.ts'
import { distance, dot, scale, sub, type Vec3 } from '../../sim/math/vec3.ts'
import {
  ALL_AXES,
  type Axes,
  fitsOn,
  frameOf,
  hardpointBoxes,
  type Hull,
  type Layout,
  type Mount,
  partBox,
  type PlacedPart,
  rootsOf,
  turnedSize,
} from '../../sim/ships/blueprint.ts'
import { mountProblem, partProblem } from '../../sim/ships/checks.ts'
import { hullPart } from '../../sim/ships/compile.ts'
import { freeId } from '../../sim/ships/config.ts'
import { type Ammo, firstAmmo, itemMassKg } from '../../sim/systems/cargo.ts'
import { mostSolarW } from '../../sim/systems/solar.ts'
import {
  add,
  type Box,
  boxTiles,
  crossTiles,
  oppositeOf,
  placeOf,
  STEP,
  type TileAt,
  tileKey,
} from '../../sim/ships/tiles.ts'
import { against, nearestFit, type Put, turnedBox } from './hullEdit.ts'
import { type Axis, onPlane, pickBox, pointAt, type Ray, toArray } from './pick.ts'

/** Changes to a layout. Each gives a new layout, and leaves the old one as it was. */

export const EMPTY_LAYOUT: Layout = { parts: [], mounts: [] }

/** One layer of tiles, for when only that is shown. `up` says whether you look at it from the side of the higher numbers. */
export interface Layer {
  axis: Axis
  index: number
  up: boolean
}

/** Whether something is between you and the layer, and so doesn't show. */
export const isAbove = ({ min, size }: Box, { axis, index, up }: Layer): boolean =>
  up ? min[axis] >= index + 1 : min[axis] + size[axis] <= index

/** How far a component slides to find a place where it fits. */
const REACH = 2

/** The tiles of a hull that nothing is in yet, apart from the component that is being moved. */
function freeTiles(hull: Hull, layout: Layout, exceptId: string): Set<number> {
  const free = new Set(frameOf(hull).keys())
  for (const item of layout.parts)
    if (item.id !== exceptId) for (const at of boxTiles(partBox(item))) free.delete(tileKey(at))
  for (const mount of layout.mounts)
    for (const root of rootsOf(hull, mount)) for (const at of boxTiles(root)) free.delete(tileKey(at))
  return free
}

/** Every place in a hull where a box of some size fits. */
function roomFor(free: ReadonlySet<number>, size: TileAt): TileAt[] {
  // The keys of neighbours are always the same distance apart.
  const steps = boxTiles({ min: [0, 0, 0], size }).map((at) => tileKey(at) - tileKey([0, 0, 0]))
  return [...free].filter((key) => steps.every((step) => free.has(key + step))).map(placeOf)
}

/** How much further away a place counts if it is beside the line of sight than if it is in front of or behind what it goes through. */
const BESIDE = 4

/** The one of some places that is nearest to where the pointer points at. */
function nearestTo(places: TileAt[], size: TileAt, point: Vec3, { direction }: Ray): TileAt | null {
  let least = Infinity
  let nearest: TileAt | null = null
  for (const at of places) {
    const [x, y, z] = at.map((value, axis) => value + size[axis] / 2)
    const offset = sub({ x, y, z }, point)
    const along = dot(offset, direction)
    const far = BESIDE * distance(offset, scale(direction, along)) + Math.abs(along)
    if (far < least) [least, nearest] = [far, at]
  }
  return nearest
}

/**
 * Puts a component under the pointer: on the first one that is in the way, or else on the far wall of the hull. If there is no
 * room, it goes to the nearest place in the hull that has some, and is turned if it only fits another way. Gives null if the
 * pointer isn't on the hull at all.
 */
export function putPart(
  hull: Hull,
  layout: Layout,
  { part, axes, id = '' }: { part: string; axes: Axes; id?: string },
  ray: Ray,
  layer: Layer | null,
): Put<PlacedPart> | null {
  const size = turnedSize(getPart(part), axes)
  const place = (at: TileAt): PlacedPart => ({ id, part, at, axes })
  const problemOf = (item: PlacedPart) => partProblem(hull, layout, item)
  if (layer) {
    const { axis, index, up } = layer
    const point = onPlane(ray, axis, index + 0.5)
    if (!point) return null
    const [x, y, z] = toArray(point).map((value, i) => {
      if (i !== axis) return Math.round(value - size[i] / 2) + 0
      return up ? index : index + 1 - size[i]
    })
    const [a, b, c] = size.map((tiles, i) => (i === axis ? tiles - 1 : REACH))
    const found = nearestFit([x, y, z], [a, b, c], place, problemOf)
    return found.problem && !isNear(hull, [x, y, z], size) ? null : found
  }
  const [inside] = crossTiles(frameOf(hull), ray.from, ray.direction)
  if (!inside) return null
  const boxes = [
    ...layout.parts.filter((other) => other.id !== id).map(partBox),
    ...layout.mounts.flatMap((mount) => rootsOf(hull, mount)),
  ]
  const hits = boxes.flatMap((box) => {
    const hit = pickBox(box, ray)
    return hit && hit.distance < inside.exit ? [{ ...hit, box }] : []
  })
  const hit = hits.length > 0 ? hits.reduce((a, b) => (b.distance < a.distance ? b : a)) : null
  // The far wall is like the side of a tile outside the hull that looks inwards.
  const wall = {
    tile: inside.lastTile + STEP[inside.lastSide],
    side: oppositeOf(inside.lastSide),
    point: pointAt(ray, inside.exit),
  }
  const near = nearestFit(hit ? beside(hit, size) : against(wall, size), [REACH, REACH, REACH], place, problemOf)
  if (!near.problem) return near
  const free = freeTiles(hull, layout, id)
  for (const way of [axes, ...ALL_AXES]) {
    const turned = turnedSize(getPart(part), way)
    const at = nearestTo(roomFor(free, turned), turned, hit?.point ?? wall.point, ray)
    if (at) return { item: { id, part, at, axes: way }, problem: null }
  }
  const item = place(against(wall, size))
  return { item, problem: problemOf(item) }
}

/** The lowest corner of a box that stands against the side of another one. */
function beside({ box, side, point }: { box: Box; side: Parameters<typeof oppositeOf>[0]; point: Vec3 }, size: TileAt) {
  const step = STEP[side]
  const axis = step === STEP.left || step === STEP.right ? 0 : step === STEP.top || step === STEP.bottom ? 1 : 2
  const [x, y, z] = toArray(point).map((value, i) => {
    if (i !== axis) return Math.round(value - size[i] / 2) + 0
    return step > 0 ? box.min[i] + box.size[i] : box.min[i] - size[i]
  })
  return [x, y, z] as TileAt
}

/** Whether a box is on the hull or almost, so that it makes sense to show it there. */
function isNear(hull: Hull, at: TileAt, size: TileAt): boolean {
  return hull.tiles.some(
    ([x, y, z, count]) =>
      x >= at[0] - 1 &&
      x <= at[0] + size[0] &&
      y >= at[1] - 1 &&
      y <= at[1] + size[1] &&
      z + count > at[2] - 1 &&
      z <= at[2] + size[2],
  )
}

/** How far beside a hardpoint the pointer still counts as being on it, in tiles. */
const NEAR_HARDPOINT = 2.5

/** The hardpoint under the pointer, or the nearest one that this component fits on. */
export function hardpointUnder(hull: Hull, part: string, ray: Ray): string | null {
  const fitting = hull.hardpoints
    .filter(({ size }) => fitsOn(getPart(part), size))
    .map((hardpoint) => {
      const { space } = hardpointBoxes(hardpoint)
      const [x, y, z] = space.min.map((value, axis) => value + space.size[axis] / 2)
      const middle = { x, y, z }
      const along = dot(sub(middle, ray.from), ray.direction)
      return {
        id: hardpoint.id,
        hit: pickBox(space, ray)?.distance ?? Infinity,
        along,
        beside: along > 0 ? distance(pointAt(ray, along), middle) : Infinity,
      }
    })
  const hit = fitting.filter((one) => one.hit < Infinity).sort((a, b) => a.hit - b.hit)[0]
  // Of those that are about as near to the pointer, the one in front counts.
  const near = fitting
    .filter((one) => one.beside < NEAR_HARDPOINT)
    .sort((a, b) => (Math.abs(a.beside - b.beside) < 0.5 ? a.along - b.along : a.beside - b.beside))[0]
  return (hit ?? near)?.id ?? null
}

/** Puts a component on a hardpoint. If it doesn't fit the way it is, it is turned. */
export function putMount(
  hull: Hull,
  layout: Layout,
  { part, turned, id = '' }: { part: string; turned: boolean; id?: string },
  hardpoint: string,
): Put<Mount> {
  const way = (isTurned: boolean): Put<Mount> => {
    const item: Mount = { id, part, hardpoint, turned: isTurned }
    return { item, problem: mountProblem(hull, layout, item) }
  }
  const [wanted, other] = [way(turned), way(!turned)]
  return wanted.problem && !other.problem ? other : wanted
}

/** A name for a new component: 'reactor-2'. */
const nameFor = (layout: Layout, part: string): string =>
  freeId(
    part.replace(/-[^-]+$/, ''),
    [...layout.parts, ...layout.mounts].map(({ id }) => id),
  )

export function addPart(layout: Layout, item: PlacedPart): { layout: Layout; id: string } {
  const id = nameFor(layout, item.part)
  return { id, layout: { ...layout, parts: [...layout.parts, { ...item, id }] } }
}

export function addMount(layout: Layout, item: Mount): { layout: Layout; id: string } {
  const id = nameFor(layout, item.part)
  return { id, layout: { ...layout, mounts: [...layout.mounts, { ...item, id }] } }
}

export function moveParts(
  layout: Layout,
  ids: ReadonlySet<string>,
  by: TileAt,
  { copy }: { copy: boolean },
): { layout: Layout; ids: Set<string> } {
  const moved = layout.parts.filter(({ id }) => ids.has(id)).map((item) => ({ ...item, at: add(item.at, by) }))
  if (!copy) {
    const parts = layout.parts.map((item) => moved.find(({ id }) => id === item.id) ?? item)
    return { layout: { ...layout, parts }, ids: new Set(ids) }
  }
  let next = layout
  const copies = new Set<string>()
  for (const { label: _own, ...item } of moved) {
    const added = addPart(next, item)
    next = added.layout
    copies.add(added.id)
  }
  return { layout: next, ids: copies }
}

/** The way a part lies after a quarter turn: the two axes that it isn't turned around take each other's place. */
export function turnedAxes(axes: Axes, axis: Axis): Axes {
  const letters = [...axes]
  const [b, c] = [(axis + 1) % 3, (axis + 2) % 3]
  ;[letters[b], letters[c]] = [letters[c], letters[b]]
  return letters.join('') as Axes
}

/** Turns components a quarter round the middle of them all. Something on a hardpoint turns where it is. */
export function turnParts(layout: Layout, ids: ReadonlySet<string>, axis: Axis): Layout {
  const boxes = layout.parts.filter(({ id }) => ids.has(id)).map(partBox)
  const low = [0, 1, 2].map((i) => Math.min(...boxes.map(({ min }) => min[i])))
  const high = [0, 1, 2].map((i) => Math.max(...boxes.map(({ min, size }) => min[i] + size[i])))
  const around: Box = {
    min: [low[0], low[1], low[2]],
    size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]],
  }
  return {
    ...layout,
    parts: layout.parts.map((item) =>
      ids.has(item.id)
        ? { ...item, at: turnedBox(partBox(item), axis, around).min, axes: turnedAxes(item.axes, axis) }
        : item,
    ),
    mounts: layout.mounts.map((item) => (ids.has(item.id) ? { ...item, turned: !item.turned } : item)),
  }
}

export const removeParts = (layout: Layout, ids: ReadonlySet<string>): Layout => ({
  ...layout,
  parts: layout.parts.filter(({ id }) => !ids.has(id)),
  mounts: layout.mounts.filter(({ id }) => !ids.has(id)),
})

/** Gives a component the player's own name for it, or takes that away again. */
export function rename(layout: Layout, id: string, label: string): Layout {
  const named = <T extends PlacedPart | Mount>(item: T): T => {
    if (item.id !== id) return item
    const { label: _old, ...rest } = item
    return (label ? { ...rest, label } : rest) as T
  }
  return { ...layout, parts: layout.parts.map(named), mounts: layout.mounts.map(named) }
}

const tilesIn = ([x, y, z]: TileAt): number => x * y * z

export interface Numbers {
  /** With full tanks. */
  massKg: number
  thrustN: number
  /** How much it can change its speed by before the tanks are empty. */
  deltaVMps: number
  /** The space in its holds. */
  cargoM3: number
  /** What everything uses together while it all works, what the reactors make, and the solar panels if they all face the sun. */
  drawW: number
  outputW: number
  solarW: number
  freeTiles: number
}

/** The electricity a part uses when it is hard at work. */
export function drawOf(part: string): number {
  const spec = getPart(part)
  if ('transmitDrawW' in spec) return spec.transmitDrawW
  if ('cutDrawW' in spec) return spec.cutDrawW
  if ('workDrawW' in spec) return spec.workDrawW
  return 'scanDrawW' in spec ? spec.scanDrawW : spec.power.drawW
}

/** What a ship adds up to, with the ammunition that it takes along. */
export function numbersOf(hull: Hull, layout: Pick<Layout, 'parts' | 'mounts'> | null, ammo?: Ammo): Numbers {
  const numbers: Numbers = {
    massKg: hullPart(hull).spec.massKg,
    thrustN: 0,
    deltaVMps: 0,
    cargoM3: 0,
    drawW: 0,
    outputW: 0,
    solarW: 0,
    freeTiles: frameOf(hull).size,
  }
  const parts = [...hull.thrusters, ...(layout?.parts ?? []), ...(layout?.mounts ?? [])].map(({ part }) =>
    getPart(part),
  )
  for (const item of firstAmmo(parts, ammo)) numbers.massKg += itemMassKg(item)
  let fuelKg = 0
  let exhaustMps = Infinity
  for (const spec of parts) {
    numbers.massKg += spec.massKg
    numbers.drawW += drawOf(spec.id)
    if (spec.kind === 'tank' || spec.kind === 'coolant') numbers.massKg += spec.capacityKg
    if (spec.kind === 'tank') fuelKg += spec.capacityKg
    if (spec.kind === 'cargo') numbers.cargoM3 += spec.volumeM3
    if (spec.kind === 'thruster') {
      numbers.thrustN += spec.maxThrustN
      exhaustMps = Math.min(exhaustMps, spec.exhaustVelocityMps)
    }
    if (spec.kind === 'reactor') numbers.outputW += spec.maxOutputW
    if (spec.kind === 'solarPanel') numbers.solarW += mostSolarW(spec)
    if (spec.goes === 'inside') numbers.freeTiles -= tilesIn(spec.tiles)
  }
  for (const mount of layout?.mounts ?? [])
    for (const { size } of rootsOf(hull, mount)) numbers.freeTiles -= tilesIn(size)
  if (exhaustMps < Infinity) numbers.deltaVMps = exhaustMps * Math.log(numbers.massKg / (numbers.massKg - fuelKg))
  return numbers
}
