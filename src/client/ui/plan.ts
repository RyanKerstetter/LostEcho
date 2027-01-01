import type { Vec3 } from '../../sim/math/vec3.ts'
import { tilesOf } from '../../sim/ships/blueprint.ts'
import type { HullShape, Slot } from '../../sim/ships/designs.ts'
import { placeOf, tileKey, TILE_M, type Tiles } from '../../sim/ships/tiles.ts'
import type { Drawing } from './canvas.ts'
import { COLORS, type ColorName, fade } from './colors.ts'

/** How one component is drawn on the plan. */
interface Look {
  color: ColorName
  /** Damaged parts are filled in more strongly. */
  strong: boolean
  picked: boolean
}

type PlanPart = Pick<Slot, 'id' | 'position' | 'size'>
/** From one end to the other: how far across, and how far along the ship. */
type Line = [across: number, along: number, across: number, along: number]

/** The edges of a hull as you see them from above ('x') or from the side ('y'), in tiles. */
export function outlineOf(tiles: Tiles, axis: 'x' | 'y'): Line[] {
  const cells = new Set<number>()
  for (const key of tiles.keys()) {
    const [x, y, z] = placeOf(key)
    cells.add(tileKey([axis === 'x' ? x : y, 0, z]))
  }
  // Edges that run along the ship, by how far across they are, and the other way round. Each is one tile long.
  const lengthways = new Map<number, number[]>()
  const crossways = new Map<number, number[]>()
  const addEdge = (edges: Map<number, number[]>, line: number, from: number) => {
    const known = edges.get(line)
    if (known) known.push(from)
    else edges.set(line, [from])
  }
  for (const key of cells) {
    const [across, , along] = placeOf(key)
    const isOpen = (a: number, z: number) => !cells.has(tileKey([a, 0, z]))
    if (isOpen(across - 1, along)) addEdge(lengthways, across, along)
    if (isOpen(across + 1, along)) addEdge(lengthways, across + 1, along)
    if (isOpen(across, along - 1)) addEdge(crossways, along, across)
    if (isOpen(across, along + 1)) addEdge(crossways, along + 1, across)
  }
  return [
    ...joined(lengthways).map(([line, from, to]): Line => [line, from, line, to]),
    ...joined(crossways).map(([line, from, to]): Line => [from, line, to, line]),
  ]
}

/** Joins edges that follow on from each other. */
function joined(edges: Map<number, number[]>): [line: number, from: number, to: number][] {
  return [...edges].flatMap(([line, starts]) => {
    const runs: [number, number, number][] = []
    for (const start of starts.sort((a, b) => a - b)) {
      const last = runs.at(-1)
      if (last?.[2] === start) last[2]++
      else runs.push([line, start, start + 1])
    }
    return runs
  })
}

const outlines = new WeakMap<HullShape, Record<'x' | 'y', Line[]>>()

/** The outlines of a hull in metres, worked out once. */
function outlinesOf(hull: HullShape): Record<'x' | 'y', Line[]> {
  let known = outlines.get(hull)
  if (!known) {
    const tiles = tilesOf(hull)
    const inMetres = (axis: 'x' | 'y') =>
      outlineOf(tiles, axis).map((line) =>
        line.map((value, i) => hull.originM[i % 2 === 0 ? axis : 'z'] + value * TILE_M),
      ) as Line[]
    outlines.set(hull, (known = { x: inMetres('x'), y: inMetres('y') }))
  }
  return known
}

/** Draws a ship from above and from the side, nose up, with these components in their places. */
export function drawPlan(
  { ctx, width, height }: Drawing,
  hull: HullShape,
  parts: readonly PlanPart[],
  lookOf: (id: string) => Look,
): void {
  const outline = outlinesOf(hull)
  const span = (axis: keyof Vec3) => {
    const edges = outline[axis === 'z' ? 'x' : axis].flatMap((line) =>
      axis === 'z' ? [line[1], line[3]] : [line[0], line[2]],
    )
    const low = Math.min(...edges, ...parts.map(({ position, size }) => position[axis] - size[axis] / 2))
    const high = Math.max(...edges, ...parts.map(({ position, size }) => position[axis] + size[axis] / 2))
    return { low, size: high - low }
  }
  const [across, up, along] = [span('x'), span('y'), span('z')]
  // Both views share one scale, with a gap between them as wide as the ones at the sides.
  const gap = 14
  const scale = Math.min((width - 3 * gap) / (across.size + up.size), (height - 26) / along.size)
  const spare = (width - scale * (across.size + up.size)) / 3
  const views = [
    { title: 'ABOVE', left: spare, axis: 'x' as const, span: across },
    { title: 'SIDE', left: 2 * spare + across.size * scale, axis: 'y' as const, span: up },
  ]
  ctx.textAlign = 'center'
  for (const { title, left, axis, span } of views) {
    const toX = (metres: number) => left + (metres - span.low) * scale
    const toY = (metres: number) => 20 + (metres - along.low) * scale
    ctx.fillStyle = COLORS.white
    ctx.fillText(title, left + (span.size * scale) / 2, 7)

    ctx.strokeStyle = fade(COLORS[lookOf('hull').color], 0.55)
    ctx.beginPath()
    for (const [x1, z1, x2, z2] of outline[axis]) {
      ctx.moveTo(Math.round(toX(x1)) + 0.5, Math.round(toY(z1)) + 0.5)
      ctx.lineTo(Math.round(toX(x2)) + 0.5, Math.round(toY(z2)) + 0.5)
    }
    ctx.stroke()

    for (const { id, position, size } of parts) {
      const { strong, picked, ...look } = lookOf(id)
      const color = COLORS[look.color]
      const w = Math.max(2, size[axis] * scale)
      const d = size.z * scale
      const x = toX(position[axis]) - w / 2
      const y = toY(position.z) - d / 2
      ctx.strokeStyle = picked ? COLORS.white : color
      ctx.fillStyle = picked ? fade(COLORS.white, 0.6) : fade(color, strong ? 0.5 : 0.16)
      ctx.fillRect(x, y, w, d)
      ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(d))
    }
  }
  ctx.textAlign = 'left'
}
