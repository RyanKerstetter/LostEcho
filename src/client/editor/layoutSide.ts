import { getPart } from '../../sim/components/parts.ts'
import { G0 } from '../../sim/physics.ts'
import type { Layout } from '../../sim/ships/blueprint.ts'
import { checklist, layoutProblems } from '../../sim/ships/checks.ts'
import { labelsOf } from '../../sim/ships/compile.ts'
import { shipEcho } from '../../sim/ships/echo.ts'
import { createChecklist, createReadings, createStepper } from '../ui/checklist.ts'
import { h, key, setText } from '../ui/dom.ts'
import { createFacts } from '../ui/facts.ts'
import { powerText, speedText, volumeText } from '../ui/format.ts'
import { createEcho } from './echo.ts'
import { createProblems } from './hullSide.ts'
import { numbersOf } from './layoutEdit.ts'
import type { LayoutMode } from './layoutMode.ts'
import { partName } from './palette.ts'
import { createField, createFiller } from './widgets.ts'
import type { Workspace } from './workspace.ts'

/** The numbers of the ship and of the component that is selected, beside a layout. */

const tonnes = (kg: number): string => `${(kg / 1000).toFixed(kg < 100_000 ? 1 : 0)} T`

export function createLayoutSide(work: Workspace, mode: LayoutMode) {
  const readings = createReadings({
    mass: 'MASS',
    free: 'FREE',
    thrust: 'THRUST',
    push: 'ACCEL',
    deltaV: 'ΔV',
    hold: 'HOLD',
    use: 'USES',
    makes: 'REACTORS',
    solar: 'SOLAR',
  })
  const echo = createEcho()
  /** A ship and a station need different things. */
  const lists = [false, true].map((station) => {
    const needed = checklist({ thrusters: [], station: station || undefined }, { parts: [], mounts: [] })
    return { station, ...createChecklist([...needed.map(({ label }) => label), 'AMMO HOLD']) }
  })
  const chosen = h('section', { class: 'chosen' })
  const fill = createFiller(chosen)
  const stepLayer = (by: 1 | -1) => () => mode.stepLayer(by)
  const layer = createStepper(key('\u2212', stepLayer(-1)).element, key('+', stepLayer(1)).element)
  // The axes are named like everywhere in the editor: X across, Y forwards and Z up.
  const turns = (
    [
      ['X', 0],
      ['Y', 2],
      ['Z', 1],
    ] as const
  ).map(([name, axis]) => key(name, () => mode.turn(axis)))
  const showAll = key('SHOW HIDDEN', () => mode.showAll())
  const problems = createProblems(
    (ids) => mode.select(ids),
    (id) => labelsOf(work.hull, mode.layout).get(id) ?? id.toUpperCase(),
  )
  const element = h(
    'aside',
    { class: 'side' },
    readings.element,
    echo.element,
    ...lists.map(({ element }) => element),
    h('section', {}, h('h3', { text: 'LAYER' }), layer.element, showAll.element),
    h('section', {}, h('h3', { text: 'TURN' }), h('div', { class: 'group' }, ...turns.map((item) => item.element))),
    chosen,
    problems.element,
  )

  const describe = (layout: Layout, id: string): HTMLElement[] => {
    const item = [...layout.parts, ...layout.mounts].find((other) => other.id === id)
    if (!item) return []
    const part = getPart(item.part)
    const usual = labelsOf(work.hull, { ...layout, parts: layout.parts.map(plain), mounts: layout.mounts.map(plain) })
    return [
      h('h3', { text: partName(part) }),
      createField('name', item.label ?? '', (label) => mode.rename(id, label.trim()), usual.get(id)),
      createFacts(part),
    ]
  }

  return {
    element,
    /** Puts the keyboard into the name of what is selected. */
    rename: () => chosen.querySelector('input')?.focus(),
    update(): void {
      const { layout, selection } = mode
      const numbers = numbersOf(work.hull, layout, work.config.start.ammo)
      readings.set('mass', tonnes(numbers.massKg))
      readings.set('free', `${numbers.freeTiles} TILES`)
      readings.set('thrust', `${Math.round(numbers.thrustN / 1000)} KN`)
      readings.set('push', `${(numbers.thrustN / numbers.massKg / G0).toFixed(2)} G`)
      readings.set('deltaV', speedText(numbers.deltaVMps))
      readings.set('hold', `${volumeText(numbers.cargoM3)} M\u00b3`)
      const isShort = numbers.drawW > numbers.outputW + numbers.solarW
      readings.set('use', powerText(numbers.drawW), isShort ? 'yellow' : 'white')
      readings.set('makes', powerText(numbers.outputW))
      readings.set('solar', powerText(numbers.solarW))
      // A station doesn't go anywhere.
      for (const name of ['thrust', 'push', 'deltaV'] as const) readings.show(name, !work.hull.station)
      readings.show('solar', numbers.solarW > 0)
      echo.set(shipEcho(work.hull, layout.mounts))
      const hasGuns = layout.mounts.some(({ part }) => 'calibreMm' in getPart(part))
      const done = [...checklist(work.hull, layout).map((item) => item.done), !hasGuns || numbers.cargoM3 > 0]
      for (const list of lists) {
        list.element.hidden = list.station !== (work.hull.station === true)
        if (!list.element.hidden) list.set(done)
      }
      for (const item of turns) item.set({ disabled: !mode.canTurn })
      setText(layer.value, mode.layerText)
      showAll.element.hidden = mode.hiddenCount === 0
      const [only] = selection
      const { placing } = mode
      fill(`${work.version} ${placing} ${[...selection].join(' ')}`, () => {
        if (placing) return [h('h3', { text: partName(getPart(placing)) }), createFacts(getPart(placing))]
        if (selection.size === 1) return describe(work.layout, only)
        return selection.size > 1 ? [h('h3', { text: `${selection.size} SELECTED` })] : []
      })
      chosen.hidden = selection.size === 0 && !placing
      problems.show(layoutProblems(work.hull, work.layout))
    },
  }
}

const plain = <T extends { label?: string }>(item: T): T => ({ ...item, label: undefined })
