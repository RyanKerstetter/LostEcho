import type { ComponentKind, Part } from '../../sim/components/kinds.ts'
import { PARTS } from '../../sim/components/parts.ts'
import { h } from '../ui/dom.ts'
import { sizeText } from './gestures.ts'
import type { LayoutMode } from './layoutMode.ts'
import { colorOfPart } from './picture.ts'

/** All components to build with, in a list that folds up by what they are for. */

const GROUPS: readonly { title: string; kinds: readonly ComponentKind[] }[] = [
  { title: 'THRUSTERS', kinds: ['thruster'] },
  { title: 'POWER', kinds: ['reactor', 'battery', 'solarPanel'] },
  { title: 'COOLING', kinds: ['coolant', 'radiator', 'regulator'] },
  { title: 'HYDROLOX', kinds: ['tank'] },
  { title: 'CARGO', kinds: ['cargo'] },
  { title: 'CONTROL', kinds: ['computer', 'gyro'] },
  { title: 'SENSORS', kinds: ['radar', 'lockRadar', 'passiveRadar', 'infrared', 'spectrometer'] },
  { title: 'WEAPONS', kinds: ['autocannon', 'ciws', 'railgun'] },
  { title: 'MINING', kinds: ['miningLaser'] },
  { title: 'DOCKING', kinds: ['dock'] },
  { title: 'INDUSTRY', kinds: ['refinery', 'assembler'] },
  { title: 'ARMOUR', kinds: ['armour'] },
]

/** The groups with everything that is in each. A station has no use for thrusters. */
export const partGroups = (station: boolean): { title: string; parts: readonly Part[] }[] =>
  GROUPS.filter(({ title }) => !station || title !== 'THRUSTERS').map(({ title, kinds }) => ({
    title,
    parts: kinds.flatMap((kind) => PARTS.filter((part) => part.kind === kind && !part.retired)),
  }))

export const partName = ({ label, model }: Part): string => `${label} ${model}`.trim()

/** Where something goes, or how much room it takes: 'S' is a small hardpoint. */
const placeOf = ({ goes, tiles }: Part): string =>
  goes === 'inside' || goes === 'thruster' ? sizeText(tiles) : goes[0].toUpperCase()

interface Choices {
  /** Thrusters are part of the hull, so they are placed there. */
  drawThruster(part: string): void
  onPick?(): void
}

/** The titles that are open, in every list there is. They stay open when another ship is opened. */
const open = new Set<string>()

export function createPalette(mode: LayoutMode, { drawThruster, onPick }: Choices) {
  const element = h('nav', { class: 'palette' })
  let items = new Map<string, HTMLButtonElement>()
  let shown: boolean | null = null

  const createItem = (part: Part): HTMLButtonElement => {
    const chip = h('i')
    chip.style.background = `#${colorOfPart(part.id).toString(16).padStart(6, '0')}`
    const pick = () => {
      if (part.goes === 'thruster') drawThruster(part.id)
      else mode.place(mode.placing === part.id ? null : part.id)
      item.blur()
      onPick?.()
    }
    const item = h(
      'button',
      { onclick: pick },
      chip,
      h('span', { text: partName(part) }),
      h('small', { text: placeOf(part) }),
    )
    item.type = 'button'
    items.set(part.id, item)
    return item
  }

  const createGroup = ({ title, parts }: ReturnType<typeof partGroups>[number]): HTMLElement => {
    const summary = h('summary', { text: title })
    const group = h('details', {}, summary, ...parts.map(createItem))
    group.open = open.has(title)
    group.addEventListener('toggle', () => (group.open ? open.add(title) : open.delete(title)))
    // Otherwise the space bar would fold it up again.
    summary.addEventListener('click', () => setTimeout(() => summary.blur()))
    return group
  }

  return {
    element,
    update(station: boolean): void {
      if (station !== shown) {
        shown = station
        items = new Map()
        element.replaceChildren(...partGroups(station).map(createGroup))
      }
      for (const [id, item] of items) item.classList.toggle('lit', mode.placing === id)
    },
  }
}
