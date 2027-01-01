import type { GunKind } from '../../sim/components/kinds.ts'
import { getPart } from '../../sim/components/parts.ts'
import type { Config, CoolantLine, Layout, Shuts } from '../../sim/ships/blueprint.ts'
import { labelsOf } from '../../sim/ships/compile.ts'
import { canCool, defaultLines, valvesOf } from '../../sim/ships/config.ts'
import { stepFrom } from '../panels/autopilot.ts'
import { RANGES_M } from '../panels/weapons.ts'
import { roundsName } from '../panels/cargo.ts'
import { createStepper } from '../ui/checklist.ts'
import { h, key, setText } from '../ui/dom.ts'
import { distanceText, massText, powerText } from '../ui/format.ts'
import {
  addLine,
  ammoOf,
  changeLine,
  isSameValve,
  movePower,
  moveLine,
  powerList,
  removeLine,
  setStart,
  stepAmmo,
  toggleOff,
  useValve,
} from './configEdit.ts'
import { type ConfigMode, fittings, type Page } from './configMode.ts'
import { numbersOf } from './layoutEdit.ts'
import { createField, createFiller, createSelect, named } from './widgets.ts'
import type { Workspace } from './workspace.ts'

/** The pages below the ship while it is being configured: coolant lines, electricity, and how it starts. */

const PAGES: Record<Page, string> = { coolant: 'COOLANT', power: 'POWER', start: 'START' }
const NO_VALVE = 'none'
const SHUT_KEYS: { name: keyof Shuts; text: string }[] = [
  { name: 'onLeak', text: 'LEAK' },
  { name: 'onLowWater', text: 'LOW' },
  { name: 'onHotWater', text: 'HOT' },
]

export function createConfigPage(work: Workspace, mode: ConfigMode) {
  const tabs = (Object.keys(PAGES) as Page[]).map((page) => ({ page, item: key(PAGES[page], () => mode.show(page)) }))
  const body = h('div', { class: 'config-body' })
  const fill = createFiller(body)
  const change = (config: Config) => work.change({ config })
  return {
    element: h(
      'section',
      { class: 'config' },
      h('div', { class: 'tabs' }, ...tabs.map(({ item }) => item.element)),
      body,
    ),
    update(): void {
      for (const { page, item } of tabs) item.set({ lit: page === mode.page })
      const { layout, config } = work
      const names = labelsOf(work.hull, layout)
      const nameOf = (id: string) => names.get(id) ?? id
      fill([work.version, mode.page, mode.line, mode.picked].join(' '), () => {
        if (mode.page === 'coolant') return coolantPage(work, mode, layout, config, nameOf, change)
        if (mode.page === 'power') return powerPage(work, mode, layout, config, nameOf, change)
        return startPage(work, layout, config, nameOf, change)
      })
    },
  }
}

type NameOf = (id: string) => string
type Change = (config: Config) => void

const small = (text: string, onPress: () => void, name: string, disabled = false) => {
  const item = key(text, onPress, { class: 'small' })
  item.set({ disabled })
  return named(item.element, name)
}

function coolantPage(
  work: Workspace,
  mode: ConfigMode,
  layout: Layout,
  config: Config,
  nameOf: NameOf,
  change: Change,
) {
  const parts = fittings(work)
  const tanks = parts.filter(({ part }) => getPart(part).kind === 'coolant')
  const valves = valvesOf(layout)
  const valveName = ({ block, number }: NonNullable<CoolantLine['valve']>) => `${nameOf(block)}-${number}`

  const row = (line: CoolantLine, i: number) => {
    const edit = (changes: Partial<CoolantLine>) => change(changeLine(config, line.id, changes))
    const pick = key(String(i + 1), () => mode.pickLine(line.id))
    const isPicked = line.id === mode.line
    pick.set({ lit: isPicked, color: isPicked ? 'green' : 'cyan' })
    const open = key(line.open ? 'OPEN' : 'SHUT', () => edit({ open: !line.open }))
    open.set({ lit: line.open, color: line.open ? 'green' : 'cyan', disabled: !line.valve })
    const shuts = SHUT_KEYS.map(({ name, text }) => {
      const item = key(text, () => edit({ shuts: { ...line.shuts, [name]: !line.shuts[name] } }))
      item.set({ lit: line.shuts[name] && line.valve !== null, disabled: !line.valve })
      return named(item.element, `${line.id} ${name}`)
    })
    const tank = createSelect(
      `${line.id} tank`,
      tanks.map(({ id }) => ({ value: id, text: nameOf(id) })),
      line.tank,
      (id) => edit({ tank: id }),
    )
    const valve = createSelect(
      `${line.id} regulator`,
      [
        { value: NO_VALVE, text: 'NONE' },
        ...valves.map((item) => {
          const user = config.lines.findIndex((other) => isSameValve(other.valve, item))
          const isOthers = user >= 0 && user !== i
          return { value: valveName(item), text: `${valveName(item)}${isOthers ? ` (${user + 1})` : ''}` }
        }),
      ],
      line.valve ? valveName(line.valve) : NO_VALVE,
      (name) => change(useValve(config, line.id, valves.find((item) => valveName(item) === name) ?? null)),
    )
    return h(
      'tr',
      { class: isPicked ? 'picked' : '' },
      h('td', {}, named(pick.element, `${line.id} pick`)),
      h(
        'td',
        {},
        createField(`${line.id} name`, line.name, (name) => name.trim() && edit({ name: name.trim() })),
      ),
      h('td', {}, tank),
      h('td', {}, valve),
      h('td', {}, named(open.element, `${line.id} open`)),
      h('td', {}, h('div', { class: 'group' }, ...shuts)),
      h(
        'td',
        {},
        h(
          'div',
          { class: 'group' },
          small('\u25b2', () => change(moveLine(config, line.id, -1)), `${line.id} up`, i === 0),
          small('\u25bc', () => change(moveLine(config, line.id, 1)), `${line.id} down`, i === config.lines.length - 1),
          small('\u00d7', () => change(removeLine(config, line.id)), `${line.id} remove`),
        ),
      ),
    )
  }

  const add = key('+ LINE', () => {
    const picked = config.lines.find(({ id }) => id === mode.line)
    const added = addLine(config, layout, picked?.tank ?? tanks[0].id)
    change(added.config)
    mode.pickLine(added.id)
  })
  add.set({ disabled: tanks.length === 0 })
  const auto = key('AUTO', () => change({ ...config, lines: defaultLines(work.hull, layout) }))
  auto.set({ disabled: tanks.length === 0 })

  const coolable = parts.filter(({ part }) => canCool(part))
  const chips = coolable.map(({ id }) => {
    const on = config.lines.flatMap((line, i) => (line.parts.includes(id) ? [i + 1] : []))
    const isOn = config.lines.some((line) => line.id === mode.line && line.parts.includes(id))
    const chip = key('', () => mode.use(id), { class: 'chip' })
    chip.element.append(h('span', { text: nameOf(id) }), h('small', { text: on.join(' ') }))
    chip.set({ lit: isOn, color: isOn ? 'green' : on.length === 0 ? 'yellow' : 'cyan', disabled: !mode.line })
    return named(chip.element, `chip ${id}`)
  })
  const heads = ['', 'LINE', 'TANK', 'REGULATOR', 'START', 'SHUTS ON', '']
  return [
    h(
      'table',
      { class: 'coolant-lines' },
      h('thead', {}, h('tr', {}, ...heads.map((text) => h('th', { text })))),
      h('tbody', {}, ...config.lines.map(row)),
    ),
    h('div', { class: 'group' }, named(add.element, 'add'), named(auto.element, 'auto')),
    h('div', { class: 'chips' }, ...chips),
  ]
}

function powerPage(work: Workspace, mode: ConfigMode, layout: Layout, config: Config, nameOf: NameOf, change: Change) {
  const list = powerList(work.hull, layout, config)
  const { outputW } = numbersOf(work.hull, layout)
  const usedW = list.at(-1)?.totalW ?? 0
  let dragged: string | null = null
  /** How far to move something in the whole order, so that it ends up beside its neighbour in the list. */
  const stepsTo = (id: string, other: string) => config.powerOrder.indexOf(other) - config.powerOrder.indexOf(id)
  const rows = list.map(({ id, drawW, totalW, enough, on }, i) => {
    const swap = (by: number) => () => change(movePower(config, id, stepsTo(id, list[i + by].id)))
    const power = key(on ? 'ON' : 'OFF', () => change(toggleOff(config, id)))
    power.set({ lit: on, color: on ? 'green' : 'cyan' })
    // Pulling at any other part of the row scrolls the list.
    const grip = h('td', { class: 'grip', text: String(i + 1), color: 'grey' })
    const row = h(
      'tr',
      { class: id === mode.picked ? 'picked' : '', onclick: () => mode.use(id) },
      grip,
      h('td', { text: nameOf(id), color: on ? (enough ? 'white' : 'yellow') : 'grey' }),
      h('td', { text: powerText(drawW) }),
      h('td', { text: on ? powerText(totalW) : '--', color: enough ? 'white' : 'yellow' }),
      h('td', {}, named(power.element, `${id} power`)),
      h(
        'td',
        {},
        h(
          'div',
          { class: 'group' },
          small('\u25b2', swap(-1), `${id} up`, i === 0),
          small('\u25bc', swap(1), `${id} down`, i === list.length - 1),
        ),
      ),
    )
    grip.draggable = true
    grip.addEventListener('dragstart', (event) => {
      dragged = id
      event.dataTransfer?.setDragImage(row, 0, 0)
    })
    row.addEventListener('dragover', (event) => event.preventDefault())
    row.addEventListener('drop', () => dragged && change(movePower(config, dragged, stepsTo(dragged, id))))
    return row
  })
  const total = h('output', {
    text: `${powerText(usedW)} / ${powerText(outputW)}`,
    color: usedW > outputW ? 'yellow' : 'green',
  })
  const heads = ['', '', 'USES', 'TOTAL', 'START', '']
  return [
    h('div', { class: 'load' }, h('h3', { text: 'REACTOR' }), total),
    h(
      'table',
      { class: 'power-order' },
      h('thead', {}, h('tr', {}, ...heads.map((text) => h('th', { text })))),
      h('tbody', {}, ...rows),
    ),
  ]
}

function startPage(work: Workspace, layout: Layout, config: Config, nameOf: NameOf, change: Change) {
  const { start } = config
  const parts = fittings(work)
  const has = (...kinds: string[]) => parts.some(({ part }) => kinds.includes(getPart(part).kind))
  const either = (name: string, on: string, off: string, isOn: boolean, set: (isOn: boolean) => void) => {
    const [yes, no] = [key(on, () => set(true)), key(off, () => set(false))]
    yes.set({ lit: isOn, color: isOn ? 'green' : 'cyan' })
    no.set({ lit: !isOn })
    return h('div', { class: 'choices' }, named(yes.element, `${name} on`), named(no.element, `${name} off`))
  }
  const setting = (title: string, ...controls: HTMLElement[]) =>
    h('div', { class: 'setting' }, h('h3', { text: title }), ...controls)
  const gun = (kind: GunKind, title: string) => {
    const { weaponsFree, fireFromM } = start
    const step = (by: 1 | -1) => () =>
      change(setStart(config, { fireFromM: { ...fireFromM, [kind]: stepFrom(RANGES_M[kind], fireFromM[kind], by) } }))
    const range = createStepper(
      named(key('\u2212', step(-1)).element, `${kind} nearer`),
      named(key('+', step(1)).element, `${kind} further`),
    )
    const from = fireFromM[kind]
    setText(range.value, from === null ? 'AUTO' : distanceText(from))
    const free = either(kind, 'ON', 'OFF', weaponsFree[kind], (isOn) =>
      change(setStart(config, { weaponsFree: { ...weaponsFree, [kind]: isOn } })),
    )
    return setting(title, free, h('h3', { text: 'RANGE' }), range.element)
  }
  const tanks = layout.parts.filter(({ part }) => getPart(part).kind === 'tank')
  const feeds = work.hull.thrusters.map(({ id }) =>
    setting(
      nameOf(id),
      createSelect(
        `${id} tank`,
        tanks.map((tank) => ({ value: tank.id, text: nameOf(tank.id) })),
        config.feeds[id] ?? '',
        (tank) => change({ ...config, feeds: { ...config.feeds, [id]: tank } }),
      ),
    ),
  )
  const ammo = ammoOf(work.hull, layout, config).map(({ calibreMm, rounds, massKg, fits }) => {
    const step = (by: 1 | -1) => () => change(stepAmmo(work.hull, layout, config, calibreMm, by))
    const stepper = createStepper(
      named(key('\u2212', step(-1)).element, `${calibreMm} fewer`),
      named(key('+', step(1)).element, `${calibreMm} more`),
    )
    setText(stepper.value, String(rounds))
    const mass = h('output', { text: fits ? massText(massKg) : 'HOLD TOO SMALL', color: fits ? 'white' : 'yellow' })
    return setting(roundsName(calibreMm), stepper.element, mass)
  })
  return [
    has('radiator') &&
      setting(
        'RADIATORS',
        either('radiators', 'OUT', 'IN', start.radiatorsOut, (isOn) =>
          change(setStart(config, { radiatorsOut: isOn })),
        ),
      ),
    has('autocannon') && gun('autocannon', 'GUNS'),
    has('railgun') && gun('railgun', 'RAILGUN'),
    has('ciws') && gun('ciws', 'CIWS'),
    ...ammo,
    ...feeds,
  ]
}
