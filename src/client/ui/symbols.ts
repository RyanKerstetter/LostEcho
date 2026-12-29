/** Symbols that mean the same on the map and in the view outside. */

/** A position that was measured, or a waypoint. */
export function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.lineTo(x + r, y)
  ctx.lineTo(x, y + r)
  ctx.lineTo(x - r, y)
  ctx.closePath()
  ctx.stroke()
}

/** Marks the target: only the corners of a square, or the whole square once there is a lock. */
export function brackets(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, closed: boolean): void {
  const [left, top] = [Math.round(x) - half, Math.round(y) - half]
  if (closed) {
    ctx.strokeRect(left, top, 2 * half, 2 * half)
    return
  }
  const arm = half * 0.6
  ctx.beginPath()
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      const [cornerX, cornerY] = [left + half + sx * half, top + half + sy * half]
      ctx.moveTo(cornerX, cornerY - sy * arm)
      ctx.lineTo(cornerX, cornerY)
      ctx.lineTo(cornerX - sx * arm, cornerY)
    }
  ctx.stroke()
}
