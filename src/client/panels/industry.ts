import { performance } from '../../sim/components/condition.ts'
import type { Component, MachineKind } from '../../sim/components/kinds.ts'
import { rockName } from '../../sim/belt.ts'
import type { Ship } from '../../sim/ship.ts'
import { type CargoItem, contentsOf, itemKey, itemMassKg } from '../../sim/systems/cargo.ts'
import { roomForFuelKg } from '../../sim/systems/fuel.ts'
import { ANY_ORE, freeLanes, type Job, lanesOf, type Recipe, RECIPES } from '../../sim/systems/industry.ts'
import type { Game } from '../game.ts'
import { createChoice, createRows, createStepper } from '../ui/checklist.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, key, setColor, setText, setVariable } from '../ui/dom.ts'
import { massText, powerText } from '../ui/format.ts'
import type { Panel } from './panel.ts'

const MACHINES: [kind: MachineKind, name: string][] = [
  ['refinery', 'REFINERY'],
  ['assembler', 'ASSEMBLER'],
]
const RECIPE_NAMES: Record<Recipe, string> = { refine: 'REFINE', fuel: 'HYDROLOX' }

interface MachineRow {
  kind: MachineKind
  name: string
  /** Each machine that works is one lane. */
  lanes: number
  free: number
  /** What they are using at the moment. */
  drawW: number
}

export const machineRows = (ship: Ship): MachineRow[] =>
  MACHINES.map(([kind, name]) => {
    const lanes = lanesOf(ship, kind)
    const drawW = lanes.reduce((sum, { powerUsedW }) => sum + powerUsedW, 0)
    return { kind, name, lanes: lanes.length, free: freeLanes(ship, kind), drawW }
  })

interface Input {
  item: string
  name: string
  kg: number
}

const inputName = (item: Pick<CargoItem, 'type'> & Partial<{ rockId: string; material: string }>): string =>
  item.type === 'ore' ? rockName(item.rockId!) : item.material!.toUpperCase()

/** What there is in the holds for a kind of job. */
export function inputsFor(ship: Ship, recipe: Recipe): Input[] {
  const aboard = contentsOf(ship)
  if (recipe === 'fuel') {
    return aboard
      .filter((item) => item.type === 'material' && item.material === 'ice')
      .map((item) => ({ item: itemKey(item), name: inputName(item), kg: itemMassKg(item) }))
  }
  const ore = aboard
    .filter((item) => item.type === 'ore')
    .map((item) => ({ item: itemKey(item), name: inputName(item), kg: itemMassKg(item) }))
  const kg = ore.reduce((sum, item) => sum + item.kg, 0)
  return ore.length > 0 ? [{ item: ANY_ORE, name: 'ALL ORE', kg }, ...ore] : []
}

interface JobRow {
  id: number
  name: string
  input: string
  lanes: number
  /** What is left to do, and the share that is done. */
  leftKg: number
  share: number
  kgPerS: number
  state: [text: string, color: ColorName]
}

export const jobRows = (ship: Ship): JobRow[] =>
  ship.jobs.map((job) => {
    const machines = lanesOf(ship, RECIPES[job.recipe].machine).filter(({ state }) => state.job === job.id)
    const working = machines.filter(({ state, energized }) => state.working && energized)
    const kgPerS = working.reduce(
      (sum, lane) => sum + (lane.kind === 'refinery' ? lane.spec.kgPerS * performance(lane as Component) : 0),
      0,
    )
    const there = inputsFor(ship, job.recipe).find(({ item }) => item === job.input)
    const leftKg = Math.min(there?.kg ?? 0, job.leftKg ?? Infinity)
    return {
      id: job.id,
      name: RECIPE_NAMES[job.recipe],
      input: there?.name ?? '',
      lanes: job.lanes,
      leftKg,
      share: job.doneKg / Math.max(1, job.doneKg + leftKg),
      kgPerS,
      state: stateOf(ship, job, working.length, machines.length),
    }
  })

function stateOf(ship: Ship, { recipe }: Job, working: number, machines: number): JobRow['state'] {
  if (recipe === 'fuel' && roomForFuelKg(ship) < 1) return ['TANKS FULL', 'yellow']
  if (working > 0) return ['WORKING', 'green']
  return machines > 0 ? ['NO POWER', 'red'] : ['WAITING', 'yellow']
}

const AMOUNTS: [kg: number | null, text: string][] = [
  [10_000, '10 T'],
  [100_000, '100 T'],
  [1_000_000, '1 KT'],
  [null, 'ALL'],
]

/** The machines of the piloted station, what they are working on, and new jobs for them. */
export function createIndustryPanel(game: Game): Panel {
  const machines = MACHINES.map(([kind, name]) => {
    const [lanes, draw] = [h('output'), h('small')]
    return { kind, lanes, draw, element: h('div', {}, h('span', { text: name }), lanes, draw) }
  })
  const list = h('ul', { class: 'list' })
  const showJobs = createRows(list, ({ id }: JobRow) => String(id), createJobRow(game))

  const recipe = createChoice<Recipe>(Object.entries(RECIPE_NAMES) as [Recipe, string][], 'refine', () => update())
  const input = h('select')
  input.setAttribute('aria-label', 'Input')
  input.addEventListener('change', () => input.blur())
  const amount = createChoice(AMOUNTS, null)
  let lanes = 1
  const change = (by: number) => () => {
    lanes += by
    update()
  }
  const [fewer, more] = [key('\u2212', change(-1)), key('+', change(1))]
  const stepper = createStepper(fewer.element, more.element)
  const start = key('START', () => {
    game.order({ type: 'job', recipe: recipe.chosen(), input: input.value, lanes, kg: amount.chosen() })
  })

  let offered = ''
  const showInputs = (inputs: readonly Input[]) => {
    const now = inputs.map(({ item, name, kg }) => `${item} ${name} ${massText(kg)}`).join()
    if (now === offered) return
    offered = now
    const before = input.value
    input.replaceChildren(
      ...inputs.map(({ item, name, kg }) => {
        const option = h('option', { text: `${name}  ${massText(kg)}` })
        option.value = item
        return option
      }),
    )
    input.value = inputs.some(({ item }) => item === before) ? before : (inputs[0]?.item ?? '')
  }

  const update = () => {
    const ship = game.piloted
    const rows = machineRows(ship)
    machines.forEach(({ lanes: value, draw }, i) => {
      const { lanes: all, free, drawW } = rows[i]
      setText(value, all > 0 ? `${all - free} / ${all}` : '--')
      setColor(value, all === 0 ? 'grey' : free < all ? 'green' : 'white')
      setText(draw, all > 0 ? powerText(drawW) : '')
    })
    showJobs(jobRows(ship))
    const inputs = inputsFor(ship, recipe.chosen())
    // A list that is open would close if it changed.
    if (document.activeElement !== input) showInputs(inputs)
    const free = rows.find(({ kind }) => kind === RECIPES[recipe.chosen()].machine)!.free
    lanes = Math.max(1, Math.min(lanes, free))
    setText(stepper.value, `${lanes} ${lanes === 1 ? 'LANE' : 'LANES'}`)
    fewer.set({ disabled: lanes <= 1 })
    more.set({ disabled: lanes >= free })
    start.set({ disabled: free < 1 || inputs.length === 0 || ship.destroyed })
  }
  return {
    element: h(
      'div',
      { class: 'industry' },
      h('div', { class: 'summary' }, ...machines.map(({ element }) => element)),
      list,
      h('div', { class: 'keys' }, recipe.element, input, amount.element, stepper.element, start.element),
    ),
    update,
  }
}

const createJobRow =
  (game: Game) =>
  ({ id }: JobRow) => {
    let shown: JobRow
    const [name, what, state, left] = [h('span'), h('small'), h('output'), h('output')]
    const bar = h('div', { class: 'bar flat', color: 'green' }, h('i'))
    const change = (by: number) => () => game.order({ type: 'jobLanes', jobId: id, lanes: shown.lanes + by })
    const [fewer, more] = [key('\u2212', change(-1)), key('+', change(1))]
    const lanes = createStepper(fewer.element, more.element)
    const cancel = key('\u00d7', () => game.order({ type: 'jobLanes', jobId: id, lanes: 0 }), { class: 'remove' })
    cancel.element.setAttribute('aria-label', 'Cancel')
    return {
      element: h('li', {}, name, what, state, left, bar, lanes.element, cancel.element),
      update(job: JobRow) {
        shown = job
        setText(name, job.name)
        setText(what, job.input)
        setText(state, job.kgPerS > 0 ? `${massText(job.kgPerS)}/S` : job.state[0])
        setColor(state, job.state[1])
        setText(left, `${massText(job.leftKg)} LEFT`)
        setVariable(bar, '--fill', String(job.share))
        setText(lanes.value, `${job.lanes} ${job.lanes === 1 ? 'LANE' : 'LANES'}`)
        fewer.set({ disabled: job.lanes <= 1 })
        more.set({ disabled: freeLanes(game.piloted, 'refinery') < 1 })
      },
    }
  }
