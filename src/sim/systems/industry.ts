import { performance } from '../components/condition.ts'
import type { Component, MachineKind } from '../components/kinds.ts'
import { MINERALS } from '../minerals.ts'
import { componentsOf, type Ship } from '../ship.ts'
import { contentsOf, itemKey, itemMassKg, refined, store, take } from './cargo.ts'
import { roomForFuelKg, storeFuel } from './fuel.ts'

/**
 * Machines and their jobs. Each machine is one lane. A job takes what it needs from the holds, and puts what it makes back in
 * them. With more lanes it goes that much faster. Assemblers have no jobs yet.
 */

export type Recipe = 'refine' | 'fuel'

/** Which machine each kind of job is for. */
export const RECIPES: Readonly<Record<Recipe, { machine: MachineKind }>> = {
  /** Ore becomes the metals and the ice that are in it. The rock becomes slag. */
  refine: { machine: 'refinery' },
  /** Water is split into hydrogen and oxygen, which go in the tanks. */
  fuel: { machine: 'refinery' },
}

/** Whatever ore there is. */
export const ANY_ORE = 'ore'
const ICE = 'material-ice'

export interface Job {
  id: number
  recipe: Recipe
  /** What goes in: the key of something in the holds, or any ore. */
  input: string
  /** The most machines that may work on it. */
  lanes: number
  /** How much is left to do. Null for all there is. */
  leftKg: number | null
  doneKg: number
}

type Machine = Component<MachineKind>

/** How often the machines take something out of the holds. */
const WORKS_EVERY_S = 0.5
const NOTHING_KG = 0.01

const isUsable = ({ integrity, enabled }: Machine): boolean => integrity > 0 && enabled
export const lanesOf = (ship: Pick<Ship, 'components'>, kind: MachineKind): Machine[] =>
  (componentsOf(ship, kind) as Machine[]).filter(isUsable)

const kindOf = ({ recipe }: Pick<Job, 'recipe'>): MachineKind => RECIPES[recipe].machine

/** Lanes that no job has asked for yet. */
export const freeLanes = (ship: Pick<Ship, 'components' | 'jobs'>, kind: MachineKind): number =>
  lanesOf(ship, kind).length - ship.jobs.reduce((sum, job) => sum + (kindOf(job) === kind ? job.lanes : 0), 0)

/** The key of what a job would take next. */
function nextInput(ship: Ship, { input }: Pick<Job, 'input'>): string | null {
  const item = contentsOf(ship).find((each) => (input === ANY_ORE ? each.type === 'ore' : itemKey(each) === input))
  return item && itemMassKg(item) >= NOTHING_KG ? itemKey(item) : null
}

const isInputFor = (recipe: Recipe, input: string): boolean =>
  recipe === 'fuel' ? input === ICE : input === ANY_ORE || input.startsWith('ore-')

/** Starts a job, with as many lanes as are free. Returns false if there are none, or if there is nothing to work on. */
export function startJob(ship: Ship, recipe: Recipe, input: string, lanes: number, kg: number | null): boolean {
  const given = Math.min(lanes, freeLanes(ship, RECIPES[recipe].machine))
  if (given < 1 || !isInputFor(recipe, input) || nextInput(ship, { input }) === null) return false
  const id = 1 + Math.max(0, ...ship.jobs.map((job) => job.id))
  ship.jobs = [...ship.jobs, { id, recipe, input, lanes: given, leftKg: kg, doneKg: 0 }]
  return true
}

/** Gives a job more or fewer lanes, or calls it off with 0. */
export function changeLanes(ship: Ship, jobId: number, lanes: number): boolean {
  const job = ship.jobs.find(({ id }) => id === jobId)
  if (!job) return false
  if (lanes < 1) ship.jobs = ship.jobs.filter((other) => other !== job)
  else job.lanes = Math.min(lanes, job.lanes + freeLanes(ship, kindOf(job)))
  return true
}

/** Lets every machine work. They ask for electricity first, and start as soon as they get it. */
export function runIndustry(ships: readonly Ship[], time: number, dt: number): void {
  if (Math.floor(time / WORKS_EVERY_S) === Math.floor((time - dt) / WORKS_EVERY_S)) return
  for (const ship of ships) {
    const machines = (['refinery', 'assembler'] as const).flatMap((kind) => lanesOf(ship, kind))
    if (machines.length === 0) continue
    shareOut(ship, machines)
    for (const job of [...ship.jobs]) {
      const lanes = machines.filter(({ state }) => state.job === job.id)
      const canWork = nextInput(ship, job) !== null && (job.recipe !== 'fuel' || roomForFuelKg(ship) > NOTHING_KG)
      for (const lane of lanes) {
        if (canWork && lane.state.working) work(ship, job, lane, WORKS_EVERY_S)
        lane.state.working = canWork
      }
      const isDone = nextInput(ship, job) === null || (job.leftKg !== null && job.leftKg < NOTHING_KG)
      if (!isDone) continue
      ship.jobs = ship.jobs.filter((other) => other !== job)
      for (const { state } of lanes) Object.assign(state, { job: null, working: false })
    }
  }
}

/** Puts the machines to work on the jobs, as many on each as it may have. */
function shareOut(ship: Ship, machines: readonly Machine[]): void {
  for (const { state } of machines)
    if (!ship.jobs.some(({ id }) => id === state.job)) Object.assign(state, { job: null, working: false })
  for (const job of ship.jobs) {
    const own = machines.filter(({ state }) => state.job === job.id)
    for (const { state } of own.slice(job.lanes)) Object.assign(state, { job: null, working: false })
    const idle = machines.filter(({ kind, state }) => kind === kindOf(job) && state.job === null)
    for (const { state } of idle.slice(0, Math.max(0, job.lanes - own.length))) state.job = job.id
  }
}

function work(ship: Ship, job: Job, lane: Machine, seconds: number): void {
  if (lane.kind !== 'refinery') return
  const input = nextInput(ship, job)
  const wantedKg = Math.min(lane.spec.kgPerS * performance(lane as Component) * seconds, job.leftKg ?? Infinity)
  const kg = job.recipe === 'fuel' ? Math.min(wantedKg, roomForFuelKg(ship)) : wantedKg
  const taken = input !== null && kg > 0 ? take(ship, input, kg) : null
  if (!taken) return
  const takenKg = itemMassKg(taken)
  if (taken.type === 'ore') {
    // It takes up less space than before, so it always fits.
    for (const mineral of MINERALS)
      if (taken.mix[mineral] > 0)
        store(ship, { type: 'material', material: refined(mineral), kg: taken.mix[mineral] * takenKg })
  } else storeFuel(ship, takenKg)
  job.doneKg += takenKg
  if (job.leftKg !== null) job.leftKg -= takenKg
}
