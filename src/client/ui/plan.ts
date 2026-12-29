import type { ShipDesign, Slot } from '../../sim/ships/designs.ts'
import type { Drawing } from './canvas.ts'
import { COLORS, type ColorName, fade } from './colors.ts'

/** How one component is drawn on the plan. */
interface Look {
  color: ColorName
  /** Damaged parts are filled in more strongly. */
  strong: boolean
  picked: boolean
}

/** Draws a ship from above and from the side, nose up, with every component in its place. */
export function drawPlan(
  { ctx, width, height }: Drawing,
  { slots, sizeM }: ShipDesign,
  lookOf: (slot: Slot) => Look,
): void {
  const halfWidth = (axis: 'x' | 'y') =>
    Math.max(...slots.map(({ position, size }) => Math.abs(position[axis]) + size[axis] / 2))
  const [wide, tall] = [halfWidth('x'), halfWidth('y')]
  // Both views share one scale, with a gap between them as wide as the ones at the sides.
  const gap = 14
  const scale = Math.min((width - 3 * gap) / (2 * wide + 2 * tall), (height - 26) / sizeM.z)
  const spare = (width - scale * (2 * wide + 2 * tall)) / 3
  const views = [
    { title: 'ABOVE', x: spare + wide * scale, axis: 'x' as const },
    { title: 'SIDE', x: 2 * spare + (2 * wide + tall) * scale, axis: 'y' as const },
  ]
  ctx.textAlign = 'center'
  for (const { title, x, axis } of views) {
    ctx.fillStyle = COLORS.white
    ctx.fillText(title, x, 7)
    for (const slot of slots) {
      const { strong, picked, ...look } = lookOf(slot)
      const color = COLORS[look.color]
      const isHull = slot.id === 'hull'
      const w = Math.max(2, slot.size[axis] * scale)
      const d = slot.size.z * scale
      const left = x + slot.position[axis] * scale - w / 2
      const top = 20 + (slot.position.z + sizeM.z / 2) * scale - d / 2
      ctx.strokeStyle = picked ? COLORS.white : isHull ? fade(color, 0.55) : color
      if (!isHull) {
        ctx.fillStyle = picked ? fade(COLORS.white, 0.6) : fade(color, strong ? 0.5 : 0.16)
        ctx.fillRect(left, top, w, d)
      }
      ctx.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, Math.round(w), Math.round(d))
    }
  }
  ctx.textAlign = 'left'
}
