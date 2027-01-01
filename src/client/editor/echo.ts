import type { Echo } from '../../sim/ships/echo.ts'
import { createReadings } from '../ui/checklist.ts'
import { h } from '../ui/dom.ts'
import { areaText } from '../ui/format.ts'

/** How well a radar sees the ship that is being built, from each side. */

/** Sides that are alike are given once. */
export function echoTexts({ left, right, bottom, top, front, back }: Echo) {
  const both = (one: number, other: number): string => {
    const [first, last] = [areaText(one), areaText(other)]
    return first === last ? first : `${first.split(' ')[0]} / ${last}`
  }
  return { front: areaText(front), back: areaText(back), sides: both(left, right), top: both(top, bottom) }
}

export function createEcho() {
  const readings = createReadings({ front: 'FRONT', sides: 'SIDES', back: 'BACK', top: 'TOP' })
  return {
    element: h('section', {}, h('h3', { text: 'RADAR ECHO' }), readings.element),
    set(echo: Echo): void {
      const texts = echoTexts(echo)
      for (const name of ['front', 'sides', 'back', 'top'] as const) readings.set(name, texts[name])
    },
  }
}
