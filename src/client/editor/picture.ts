import type { ComponentKind } from '../../sim/components/kinds.ts'
import { getPart } from '../../sim/components/parts.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'
import {
  frameOf,
  hardpointBoxes,
  type Hull,
  type Layout,
  partBox,
  rootBoxes,
  rootsOf,
  slagOf,
  thrusterBox,
  tilesOf,
  wallAt,
  WALLS_MM,
} from '../../sim/ships/blueprint.ts'
import { labelsOf, placeAll, type Placed } from '../../sim/ships/compile.ts'
import { canCool } from '../../sim/ships/config.ts'
import {
  add,
  axisOf,
  type Box,
  boxAround,
  boxesOf,
  faceKey,
  facesOf,
  placeOf,
  type Side,
  sideOfFace,
  SIDES,
  type TileAt,
  tileKey,
  tileOfFace,
} from '../../sim/ships/tiles.ts'
import { outlineOfFace } from '../flight/hullSurface.ts'
import { COLORS, type ColorName } from '../ui/colors.ts'
import { powerList } from './configEdit.ts'
import { type ConfigMode, fittings } from './configMode.ts'
import { cellLines } from './creases.ts'
import { middleOf } from './gestures.ts'
import type { Mirror } from './hullEdit.ts'
import { isAbove } from './layoutEdit.ts'
import { facesHeld, type HullGhost, type HullMode, padOf, plateAt } from './hullMode.ts'
import { boxOfMount, isWrong, type LayoutMode } from './layoutMode.ts'
import type { Workspace } from './workspace.ts'

/** What the editor shows, as plain data. The scene draws it without knowing what any of it means. Everything is in tiles. */
export interface Picture {
  hull: Hull
  /** Glass shows what is inside. */
  glass: boolean
  /** The colours of walls that don't look like plain metal, by their keys. */
  paint: ReadonlyMap<number, number>
  /** Flat plates and solid blocks. */
  plates: { box: Box; color: number }[]
  blocks: Block[]
  /** Components on the outside, which look like they do in flight. */
  fixtures: Placed[]
  /** Outlines of boxes. `fill` is how solid their sides are, from 0 to 1. */
  wires: { box: Box; color: number; fill: number }[]
  /** Loose lines, as pairs of points. */
  lines: { points: number[]; color: number }[]
  /** The handle that pulls tiles out of the hull. */
  handle: { box: Box; side: Side } | null
  /** Names, and whether one comes before the others if there isn't room for all. */
  texts: { text: string; at: Vec3; color: ColorName; first?: boolean }[]
  /** The height of the ground, and where the mirror stands on it. */
  ground: { height: number; mirror: Mirror } | null
}

export interface Block {
  id: string
  box: Box
  color: number
}

const hex = (name: ColorName): number => Number.parseInt(COLORS[name].slice(1), 16)

/** What colours mean here. */
export const TONE = {
  good: hex('green'),
  bad: hex('red'),
  picked: hex('white'),
  selected: 0x4fc3e8,
  space: 0x5d6a73,
  plate: 0x3c464d,
  free: hex('cyan'),
  slag: 0x8a6f5c,
  /** For components: on the line, where its coolant comes from, on no line at all, and everything else. */
  on: 0x18b04c,
  source: 0x4f86d9,
  missing: 0xc9ae12,
  off: 0x4a5359,
}

/** Components of one kind have one colour, so that they are easy to find. */
const KIND_COLOR: Partial<Record<ComponentKind, number>> = {
  computer: 0x5f9e8f,
  reactor: 0xc07038,
  battery: 0xb09a3c,
  coolant: 0x4a7fc0,
  regulator: 0x7ba6d6,
  tank: 0x858d93,
  thruster: 0x6f7980,
  gyro: 0x6d9560,
  armour: 0x555e65,
  cargo: 0xa38a62,
  miningLaser: 0xc4553f,
  autocannon: 0x9a6a6a,
  ciws: 0x9a6a6a,
  railgun: 0x9a6a6a,
  radiator: 0x9aa5ab,
  solarPanel: 0x4159b5,
  dock: 0xc27a2c,
  refinery: 0xc9942f,
  assembler: 0x4f9f97,
}
const SENSOR_COLOR = 0x9476b5
export const colorOfPart = (part: string): number => KIND_COLOR[getPart(part).kind] ?? SENSOR_COLOR

const empty = (hull: Hull): Picture => ({
  hull,
  glass: true,
  paint: new Map(),
  plates: [],
  blocks: [],
  fixtures: [],
  wires: [],
  lines: [],
  handle: null,
  texts: [],
  ground: null,
})

/** Says which end of the hull is the front. */
function frontOf(hull: Hull): Picture['texts'][number] {
  const { min, size } = boxAround(tilesOf(hull))
  const isEmpty = hull.tiles.length === 0
  const at = isEmpty ? { x: 0.5, y: 0, z: -8 } : { x: min[0] + size[0] / 2, y: min[1], z: min[2] - 2 }
  return { text: 'FRONT', at, color: 'grey' }
}

/** Thin walls are pale, and the thicker they are the redder. */
export function wallColor(wallMm: number): number {
  const share = Math.log(Math.max(1, wallMm)) / Math.log(WALLS_MM[WALLS_MM.length - 1])
  const mix = (thin: number, thick: number) => Math.round(thin + (thick - thin) * share)
  return (mix(0xf2, 0xd0) << 16) | (mix(0xf0, 0x38) << 8) | mix(0xea, 0x10)
}

const thrustersOf = (hull: Hull): Placed[] => placeAll({ ...hull, hardpoints: [] }, { parts: [], mounts: [] })
/** What is on the hardpoints, standing on top of the armour. */
const mountsOf = (hull: Hull, mounts: Layout['mounts']): Placed[] =>
  placeAll({ ...hull, thrusters: [] }, { parts: [], mounts }).map((item) => {
    const under = hull.hardpoints.find(({ id }) => id === mounts.find((mount) => mount.id === item.id)?.hardpoint)
    if (!under) return item
    return { ...item, centre: add(item.centre, SIDES[under.side], plateAt(hull, tileKey(under.at), under.side)) }
  })

/** One side of a tile, on top of its armour, as a box without any thickness. */
function faceOf(hull: Hull, tile: number, side: Side): Box {
  const axis = axisOf(side)
  const place = placeOf(tile)
  const out = plateAt(hull, tile, side)
  const at = place.map((value, i) => (i === axis ? (SIDES[side][axis] > 0 ? value + 1 + out : value - out) : value))
  return {
    min: [at[0], at[1], at[2]],
    size: [axis === 0 ? 0 : 1, axis === 1 ? 0 : 1, axis === 2 ? 0 : 1],
  }
}

/** Slag takes up the inside of its tiles, so it shows in a hull of glass. */
const slagIn = (hull: Hull): Picture['wires'] =>
  boxesOf(slagOf(hull)).map((box) => ({ box, color: TONE.slag, fill: 0.3 }))

const paints = new WeakMap<object, ReadonlyMap<number, number>>()
/** The same map for the same tiles, so that the scene can tell that nothing has changed. */
function painted(of: object, make: () => ReadonlyMap<number, number>): ReadonlyMap<number, number> {
  let paint = paints.get(of)
  if (!paint) paints.set(of, (paint = make()))
  return paint
}

export function hullPicture(mode: HullMode): Picture {
  const { hull, selection, tool, hovered } = mode
  const picture = empty(hull)
  picture.glass = mode.xray
  if (mode.xray) picture.wires.push(...slagIn(hull))
  picture.ground = { height: mode.ground, mirror: mode.mirror }
  picture.fixtures = thrustersOf(hull)
  picture.handle = mode.handle
  picture.texts.push(frontOf(hull))
  picture.paint =
    tool === 'wall'
      ? painted(hull, () => {
          const walls = [...facesOf(frameOf(hull).keys())]
          return new Map(walls.map((face) => [face, wallColor(wallAt(hull, tileOfFace(face), sideOfFace(face)))]))
        })
      : painted(selection.tiles, () => new Map([...facesOf(selection.tiles)].map((face) => [face, TONE.selected])))
  for (const item of hull.hardpoints) {
    const isSelected = selection.ids.has(item.id)
    picture.plates.push({ box: padOf(hull, item), color: isSelected ? TONE.selected : TONE.plate })
    picture.wires.push({ box: hardpointBoxes(item).space, color: isSelected ? TONE.selected : TONE.space, fill: 0 })
  }
  for (const item of hull.thrusters)
    if (selection.ids.has(item.id)) picture.wires.push({ box: thrusterBox(item), color: TONE.selected, fill: 0 })
  for (const ghost of mode.ghosts) addGhost(picture, ghost)
  if (hovered && 'tile' in hovered) {
    const face = faceOf(hull, hovered.tile, hovered.side)
    const points = outlineOfFace(tilesOf(hull), hull.wallMm, faceKey(hovered.tile, hovered.side), facesHeld(hull))
    picture.lines.push({ points, color: TONE.picked })
    if (tool === 'wall')
      picture.texts.push({
        text: slagOf(hull).has(hovered.tile) ? 'SLAG' : `${wallAt(hull, hovered.tile, hovered.side)} MM`,
        at: middleOf(face),
        color: 'white',
      })
  } else if (hovered) {
    const hardpoint = hull.hardpoints.find(({ id }) => id === hovered.id)
    const thruster = hull.thrusters.find(({ id }) => id === hovered.id)
    if (hardpoint) picture.wires.push({ box: padOf(hull, hardpoint), color: TONE.picked, fill: 0 })
    if (thruster) picture.wires.push({ box: thrusterBox(thruster), color: TONE.picked, fill: 0 })
  }
  return picture
}

function addGhost(picture: Picture, ghost: HullGhost): void {
  const color = ghost.ok && !(ghost.type === 'box' && ghost.cuts) ? TONE.good : TONE.bad
  if (ghost.type === 'box') picture.wires.push({ box: ghost.box, color, fill: 0.22 })
  else if (ghost.type === 'hardpoint') {
    picture.plates.push({ box: padOf(picture.hull, ghost.item), color })
    picture.wires.push({ box: hardpointBoxes(ghost.item).space, color, fill: 0.12 })
    for (const box of rootBoxes(ghost.item, ghost.item.size)) picture.wires.push({ box, color, fill: 0.12 })
  } else {
    picture.wires.push({ box: thrusterBox(ghost.item), color, fill: ghost.ok ? 0 : 0.25 })
    if (ghost.ok)
      picture.fixtures.push(...thrustersOf({ ...picture.hull, thrusters: [{ ...ghost.item, id: 'ghost' }] }))
  }
}

export function layoutPicture(work: Workspace, mode: LayoutMode): Picture {
  const { hull } = work
  const { layout, selection, hovered, layer, fitting } = mode
  const picture = empty(hull)
  picture.wires.push(...slagIn(hull))
  const labels = labelsOf(hull, layout)
  const isShown = (id: string) => mode.isShown(id)
  const name = (id: string, part: string, box: Box) => {
    const isBad = isWrong(hull, layout, id)
    const first = id === hovered || selection.has(id)
    // There can be a hundred armour blocks, which would leave no room for the other names.
    if (getPart(part).kind === 'armour' && !first && !isBad) return
    picture.texts.push({ text: labels.get(id) ?? '', at: middleOf(box), color: isBad ? 'red' : 'white', first })
  }
  for (const item of layout.parts.filter(({ id }) => isShown(id))) {
    const box = partBox(item)
    picture.blocks.push({ id: item.id, box, color: isWrong(hull, layout, item.id) ? TONE.bad : colorOfPart(item.part) })
    name(item.id, item.part, box)
  }
  for (const { id, part, box } of mode.roots())
    picture.blocks.push({ id, box, color: isWrong(hull, layout, id) ? TONE.bad : colorOfPart(part) })
  picture.fixtures = [
    ...thrustersOf(hull),
    ...mountsOf(
      hull,
      layout.mounts.filter(({ id }) => isShown(id)),
    ),
  ]
  for (const item of layout.mounts.filter(({ id }) => isShown(id))) {
    const box = boxOfMount(hull, item)
    if (!box) continue
    if (isWrong(hull, layout, item.id)) picture.wires.push({ box, color: TONE.bad, fill: 0.25 })
    name(item.id, item.part, box)
  }
  const boxOf = (id: string): Box | null => {
    const part = layout.parts.find((item) => item.id === id)
    const mount = layout.mounts.find((item) => item.id === id)
    return part ? partBox(part) : mount ? boxOfMount(hull, mount) : null
  }
  const outline = (id: string, color: number) => {
    const box = boxOf(id)
    if (box) picture.wires.push({ box, color, fill: 0 })
  }
  // What is hidden is still in the way.
  for (const { id } of [...layout.parts, ...layout.mounts]) if (mode.isHidden(id)) outline(id, TONE.space)
  for (const mount of layout.mounts.filter(({ id }) => mode.isHidden(id)))
    for (const box of rootsOf(hull, mount)) picture.wires.push({ box, color: TONE.space, fill: 0 })
  for (const id of selection) outline(id, TONE.picked)
  if (hovered && !selection.has(hovered)) outline(hovered, TONE.space)

  for (const item of hull.hardpoints) {
    const isTaken = layout.mounts.some(({ hardpoint }) => hardpoint === item.id)
    const pad = padOf(hull, item)
    if (fitting.has(item.id)) picture.plates.push({ box: pad, color: TONE.free })
    else if (!isTaken && !(layer && isAbove(pad, layer))) picture.plates.push({ box: pad, color: TONE.plate })
  }
  for (const ghost of mode.ghosts) {
    const color = ghost.ok ? TONE.good : TONE.bad
    if (ghost.type === 'part') {
      const box = partBox(ghost.item)
      if (ghost.ok) picture.blocks.push({ id: 'ghost', box, color: colorOfPart(ghost.item.part) })
      picture.wires.push({ box, color, fill: ghost.ok ? 0 : 0.25 })
    } else {
      const box = boxOfMount(hull, ghost.item)
      if (box) picture.wires.push({ box, color, fill: ghost.ok ? 0 : 0.25 })
      for (const root of rootsOf(hull, ghost.item)) {
        if (ghost.ok) picture.blocks.push({ id: 'ghost', box: root, color: colorOfPart(ghost.item.part) })
        picture.wires.push({ box: root, color, fill: ghost.ok ? 0 : 0.25 })
      }
      if (ghost.ok) picture.fixtures.push(...mountsOf(hull, [ghost.item]))
    }
  }
  if (layer) {
    const cells = [...frameOf(hull).keys()].map(placeOf).filter((at: TileAt) => at[layer.axis] === layer.index)
    const height = layer.up ? layer.index : layer.index + 1
    picture.lines.push({ points: cellLines(cells, layer.axis, height), color: TONE.free })
  }
  picture.texts.push(frontOf(hull))
  return picture
}

export function configPicture(work: Workspace, mode: ConfigMode): Picture {
  const { hull, layout, config } = work
  const picture = empty(hull)
  picture.wires.push(...slagIn(hull))
  if (!layout || !config) return picture
  const labels = labelsOf(hull, layout)
  const line = config.lines.find(({ id }) => id === mode.line)
  const power = new Map(powerList(hull, layout, config).map((item) => [item.id, item]))

  const coolantColor = (id: string, part: string): number => {
    if (line?.tank === id || line?.valve?.block === id) return TONE.source
    if (line?.parts.includes(id)) return TONE.on
    return canCool(part) && !config.lines.some(({ parts }) => parts.includes(id)) ? TONE.missing : TONE.off
  }
  const powerColor = (id: string, part: string): number => {
    if (getPart(part).kind === 'reactor') return TONE.source
    const use = power.get(id)
    if (!use?.on) return TONE.off
    return use.enough ? TONE.on : TONE.missing
  }
  for (const { id, part, box } of fittings(work)) {
    const color =
      mode.page === 'coolant'
        ? coolantColor(id, part)
        : mode.page === 'power'
          ? powerColor(id, part)
          : colorOfPart(part)
    const first = id === mode.hovered || id === mode.picked
    picture.blocks.push({ id, box, color })
    if (first) picture.wires.push({ box, color: id === mode.picked ? TONE.picked : TONE.space, fill: 0 })
    if (first || color !== TONE.off)
      picture.texts.push({ text: labels.get(id) ?? '', at: middleOf(box), color: 'white', first })
  }
  picture.texts.push(frontOf(hull))
  return picture
}
