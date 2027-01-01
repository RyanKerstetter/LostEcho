/** Writes a name beside something on a picture. Returns the height it ended up at. */
export type Label = (text: string, x: number, y: number) => number

/** Labels for one picture. One that would cover an earlier one is written below it instead. */
export function createLabels(ctx: CanvasRenderingContext2D, textSize: number): Label {
  const lineHeight = Math.ceil(textSize * 1.2)
  const gap = textSize / 2
  const written: { left: number; right: number; y: number }[] = []
  return (text, x, y) => {
    const left = Math.round(x)
    const right = left + ctx.measureText(text).width
    let free = Math.round(y)
    // From top to bottom, so that a label pushed down by one is still checked against those further down.
    for (const other of written.sort((a, b) => a.y - b.y)) {
      const beside = left > other.right + gap || right < other.left - gap
      if (!beside && Math.abs(free - other.y) < lineHeight) free = other.y + lineHeight
    }
    written.push({ left, right, y: free })
    ctx.textAlign = 'left'
    ctx.fillText(text, left, free)
    return free
  }
}

const GAP_PX = 5

/** Of names that belong right where they are, those that have room. The first ones go first. `x` is their middle. */
export function withRoom<T extends { x: number; y: number; width: number }>(names: readonly T[], height: number): T[] {
  const written: T[] = []
  for (const name of names) {
    const isCovered = written.some(
      ({ x, y, width }) =>
        Math.abs(x - name.x) < (width + name.width) / 2 + GAP_PX - 1 && Math.abs(y - name.y) < height,
    )
    if (!isCovered) written.push(name)
  }
  return written
}
