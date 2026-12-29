import type { Drawing } from '../../src/client/ui/canvas.ts'
import { createLabels } from '../../src/client/ui/labels.ts'

interface Written {
  text: string
  left: number
  right: number
  y: number
}

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/** A picture that only remembers the words written on it and the shapes filled in, and where. */
export function recordDrawing(width: number, height: number, textSize = 10) {
  const written: Written[] = []
  const shapes: Box[] = []
  let corners: { x: number; y: number }[] = []
  const widthOf = (text: string) => text.length * textSize * 0.6
  const corner = (x: number, y: number) => void corners.push({ x, y })
  const pen = {
    textAlign: 'left',
    measureText: (text: string) => ({ width: widthOf(text) }),
    beginPath: () => void (corners = []),
    moveTo: corner,
    lineTo: corner,
    fill() {
      const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)]
      shapes.push({ left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) })
    },
    fillText(text: string, x: number, y: number) {
      const across = widthOf(text)
      const left = pen.textAlign === 'left' ? x : pen.textAlign === 'right' ? x - across : x - across / 2
      written.push({ text, left, right: left + across, y })
    },
  }
  const ctx = new Proxy(pen, {
    get: (known, key) => Reflect.get(known, key) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D
  const drawing: Drawing = { ctx, width, height, textSize, label: createLabels(ctx, textSize) }
  /** The labels of signals: those that start with a name such as S01. */
  const names = () => written.filter(({ text }) => /^S\d/.test(text))
  /** Every two labels of signals that are written over each other. */
  const clashes = () =>
    names().flatMap((a, i) =>
      names()
        .slice(i + 1)
        .filter((b) => a.left < b.right && b.left < a.right && Math.abs(a.y - b.y) < textSize)
        .map((b) => `${a.text} / ${b.text}`),
    )
  /** Whether something is drawn over the label of a signal. */
  const covered = () =>
    names().some((name) =>
      shapes.some(
        (shape) =>
          shape.left < name.right &&
          shape.right > name.left &&
          shape.top < name.y + textSize / 2 &&
          shape.bottom > name.y - textSize / 2,
      ),
    )
  const texts = () => written.map(({ text }) => text)
  return { drawing, texts, names, clashes, covered, fills: () => shapes.length }
}
