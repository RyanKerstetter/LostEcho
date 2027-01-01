import { rockName } from '../../sim/belt.ts'
import { type Mineral, MINERALS } from '../../sim/minerals.ts'
import type { Ship } from '../../sim/ship.ts'
import {
  cartridge,
  type CargoItem,
  cargoOf,
  contentsOf,
  itemKey,
  itemMassKg,
  itemVolumeM3,
} from '../../sim/systems/cargo.ts'
import { newSample } from '../docking.ts'
import type { Game } from '../game.ts'
import { isHoldFull } from '../mining.ts'
import { h, key, setColor, setText, setVariable } from '../ui/dom.ts'
import { makeupText, massText, volumeText } from '../ui/format.ts'
import type { Panel } from './panel.ts'

interface CargoRow {
  key: string
  name: string
  /** How many rounds there are, or what the ore is made of. */
  detail: string
  volumeM3: number
  massKg: number
}

/** Everything on board, one line for each kind of round and for the ore of each asteroid. */
export const cargoRows = (ship: Ship): CargoRow[] =>
  contentsOf(ship).map((item) => ({
    key: itemKey(item),
    ...describe(item),
    volumeM3: itemVolumeM3(item),
    massKg: itemMassKg(item),
  }))

/** A railgun fires plain slugs of metal. Everything else is a round, with powder in it. */
export const roundsName = (calibreMm: number): string =>
  `${calibreMm} MM ${cartridge(calibreMm).slug ? 'SLUGS' : 'ROUNDS'}`

export function describe(item: CargoItem): { name: string; detail: string } {
  if (item.type === 'ammo') return { name: roundsName(item.calibreMm), detail: String(item.rounds) }
  if (item.type === 'material') return { name: item.material.toUpperCase(), detail: 'REFINED' }
  return { name: rockName(item.rockId), detail: makeupText(item.mix) }
}

/** What rocket engines burn: liquid hydrogen and liquid oxygen, which is what you get if you split water. */
export const PROPELLANT = { name: 'HYDROLOX', detail: 'LH2 + LOX' }

/** What to call something by its key (see systems/cargo.ts), or fuel. */
export const nameOfItem = (item: string): string => {
  const sample = newSample(item)
  return (sample ? describe(sample) : PROPELLANT).name
}

/** How many kilograms of each mineral there are in all the ore. */
export function mineralsAboard(ship: Ship): Record<Mineral, number> {
  const ore = contentsOf(ship).filter((item) => item.type === 'ore')
  const kgOf = (mineral: Mineral) => ore.reduce((sum, { mix, kg }) => sum + kg * mix[mineral], 0)
  return Object.fromEntries(MINERALS.map((mineral) => [mineral, kgOf(mineral)])) as Record<Mineral, number>
}

/** A key that throws something overboard has to be pressed again within this time. */
const SURE_WITHIN_MS = 3000

/** How full the holds are, and with what. */
export function createCargoPanel(game: Game): Panel {
  const space = h('output')
  const bar = h('div', { class: 'bar flat' }, h('i'))
  const mass = h('output')
  const list = h('ul', { class: 'list' })
  const rows = new Map<string, ReturnType<typeof createRow>>()
  const minerals = MINERALS.map((mineral) => {
    const value = h('output')
    return { mineral, value, element: h('div', {}, h('span', { text: mineral }), value) }
  })

  const createRow = (item: string) => {
    let sureUntil = 0
    const [name, detail, volume, weight] = [h('span'), h('small'), h('output'), h('output')]
    const dump = key('DUMP', () => {
      if (performance.now() < sureUntil) game.order({ type: 'dump', item })
      sureUntil = performance.now() < sureUntil ? 0 : performance.now() + SURE_WITHIN_MS
      show()
    })
    const show = () => {
      const sure = performance.now() < sureUntil
      dump.set({ text: sure ? 'SURE' : 'DUMP', color: sure ? 'red' : 'cyan', disabled: game.piloted.destroyed })
    }
    return {
      element: h('li', {}, name, volume, weight, dump.element, detail),
      update(row: CargoRow) {
        setText(name, row.name)
        setText(detail, row.detail)
        setText(volume, `${volumeText(row.volumeM3)} M\u00b3`)
        setText(weight, massText(row.massKg))
        show()
      },
    }
  }

  return {
    element: h(
      'div',
      { class: 'cargo' },
      h(
        'div',
        { class: 'summary' },
        h('div', {}, h('span', { text: 'HOLD' }), space, bar),
        h('div', {}, h('span', { text: 'MASS' }), mass),
      ),
      list,
      h('div', { class: 'summary' }, ...minerals.map(({ element }) => element)),
    ),
    update() {
      const ship = game.piloted
      const { usedM3, volumeM3, massKg } = cargoOf(ship)
      setText(space, volumeM3 > 0 ? `${volumeText(usedM3)} / ${volumeText(volumeM3)} M\u00b3` : 'NONE')
      const color = isHoldFull(ship) ? 'yellow' : 'green'
      setColor(space, volumeM3 > 0 ? 'white' : 'grey')
      setColor(bar, color)
      setVariable(bar, '--fill', String(volumeM3 > 0 ? usedM3 / volumeM3 : 0))
      setText(mass, massText(massKg))
      const aboard = cargoRows(ship)
      for (const known of rows.keys()) if (!aboard.some((row) => row.key === known)) rows.delete(known)
      const elements = aboard.map((item) => {
        let row = rows.get(item.key)
        if (!row) rows.set(item.key, (row = createRow(item.key)))
        row.update(item)
        return row.element
      })
      if (elements.length !== list.children.length || elements.some((element, i) => element !== list.children[i]))
        list.replaceChildren(...elements)
      const kg = mineralsAboard(ship)
      for (const { mineral, value, element } of minerals) {
        element.hidden = kg[mineral] < 0.5
        setText(value, massText(kg[mineral]))
      }
    },
  }
}
