import { placeOf, STEP, type TileAt, tileKey, type Tiles } from '../../sim/ships/tiles.ts'

/** The steps back along the two axes across each axis. */
const BACK = [
  [STEP.bottom, STEP.front],
  [STEP.front, STEP.left],
  [STEP.left, STEP.bottom],
]

/** The edges of a hull, where its walls meet at an angle, as pairs of points in tiles. They show its shape when it is glass. */
export function creases(tiles: Tiles): number[] {
  const seen = new Set<number>()
  const points: number[] = []
  for (const key of tiles.keys()) {
    for (const axis of [0, 1, 2]) {
      const [stepB, stepC] = BACK[axis]
      for (const corner of [key, key - stepB, key - stepC, key - stepB - stepC]) {
        const name = corner * 3 + axis
        if (seen.has(name)) continue
        seen.add(name)
        // The four tiles that share this edge.
        const [one, b, c, opposite] = [corner, corner + stepB, corner + stepC, corner + stepB + stepC].map((tile) =>
          tiles.has(tile),
        )
        const filled = Number(one) + Number(b) + Number(c) + Number(opposite)
        if (filled === 4 || (filled === 2 && one !== opposite)) continue
        const start = placeOf(corner)
        const end: TileAt = [
          start[0] + Number(axis === 0),
          start[1] + Number(axis === 1),
          start[2] + Number(axis === 2),
        ]
        points.push(...start, ...end)
      }
    }
  }
  return points
}

/** The outlines of single tiles in one layer, as pairs of points. */
export function cellLines(cells: readonly TileAt[], axis: 0 | 1 | 2, height: number): number[] {
  const seen = new Set<number>()
  const points: number[] = []
  const [b, c] = [(axis + 1) % 3, (axis + 2) % 3]
  for (const cell of cells) {
    for (const [along, other] of [
      [b, c],
      [c, b],
    ])
      for (const side of [0, 1]) {
        const start = [cell[0], cell[1], cell[2]]
        start[axis] = 0
        start[other] += side
        const name = tileKey([start[0], start[1], start[2]]) * 3 + along
        if (seen.has(name)) continue
        seen.add(name)
        start[axis] = height
        const end = start.map((value, i) => value + Number(i === along))
        points.push(...start, ...end)
      }
  }
  return points
}
