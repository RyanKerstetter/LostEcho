import { h } from './dom.ts'
import { createLabels, type Label } from './labels.ts'

export interface Drawing {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  /** Size of ordinary text, in pixels. */
  textSize: number
  /** Names things without writing one name over another. */
  label: Label
}

export const FONT = "'B612 Mono', monospace"

/** A canvas that always matches its size on the page, dot for dot, so that lines and text stay sharp. */
export function createCanvas(className: string) {
  const element = h('canvas', { class: className })
  const ctx = element.getContext('2d')!
  let width = 0
  let height = 0
  const resize = new ResizeObserver(([entry]) => {
    width = entry.contentRect.width
    height = entry.contentRect.height
  })
  resize.observe(element)
  return {
    element,
    /** Its size on the page, as it was last measured. */
    size: () => ({ width, height }),
    /** Clears the canvas and gives back what is needed to draw on it, or null while it has no size. */
    begin(): Drawing | null {
      if (width === 0 || height === 0) return null
      const ratio = window.devicePixelRatio || 1
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      if (element.width !== pixelWidth || element.height !== pixelHeight) {
        element.width = pixelWidth
        element.height = pixelHeight
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const textSize = Math.round(Math.max(10, Math.min(14, Math.min(width, height * 1.2) * 0.028)))
      ctx.font = `${textSize}px ${FONT}`
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 1
      return { ctx, width, height, textSize, label: createLabels(ctx, textSize) }
    },
    dispose: () => resize.disconnect(),
  }
}
