import { faultTotal, performance } from '../components/condition.ts'
import type { Component, Valve } from '../components/kinds.ts'
import { findComponent, type Ship } from '../ship.ts'
import type { CoolantLine } from '../ships/blueprint.ts'

/**
 * Coolant runs in lines. Each goes from a tank to some components and back, and may pass through a regulator, which can shut
 * it. Water that leaks out of a line comes from its tank, so a leak on one line slowly takes the coolant of every other line of
 * that tank too, unless its regulator is shut.
 */

/** Heat that warms one kilogram of water by one kelvin, and heat that turns it into steam at the pressure in the pipes. */
const WATER_J_PER_KG_K = 4186
const BOIL_J_PER_KG = 1.2e6

/** A line pumping at least this well is good enough. Below it, a component looks for a better one. */
const ENOUGH_FLOW = 0.5
/** What still gets through to a component whose pipe is leaking. */
const LEAKING_FLOW = 0.25

/** A regulator set to save water shuts when its tank is less full than this. By then the pump is about to suck in steam. */
export const LOW_WATER = 0.5
/** A regulator set to keep the water from boiling shuts when it is this close to it, in kelvin. */
export const HOT_WATER_K = 10

/** The water a component is being cooled by. */
export interface Pipe {
  line: CoolantLine
  tank: Component<'coolant'>
  /** How much gets through, from 0 to 1. */
  flow: number
}

type Components = Pick<Ship, 'components'>

/** How well a coolant tank pumps, from 0 to 1. Once it is half empty the pump starts sucking in steam. */
export const pumpFlow = (tank: Component<'coolant'>): number =>
  performance(tank) * Math.min(1, (2 * tank.state.waterKg) / tank.spec.capacityKg)

export function tankOf(ship: Components, line: CoolantLine): Component<'coolant'> | null {
  const tank = findComponent(ship, line.tank)
  return tank?.kind === 'coolant' ? tank : null
}

/** The regulator of a line, or null if it has none. */
export function valveOf(
  ship: Components,
  { valve }: CoolantLine,
): { block: Component<'regulator'>; valve: Valve } | null {
  const block = valve && findComponent(ship, valve.block)
  return block?.kind === 'regulator' ? { block, valve: block.state.valves[valve!.number - 1] } : null
}

/** Whether water can get through a line. Nothing gets through a regulator that is destroyed. */
export function isOpen(ship: Components, line: CoolantLine): boolean {
  const regulator = valveOf(ship, line)
  return regulator === null || (regulator.valve.open && regulator.block.integrity > 0)
}

/** Whether a regulator can still be opened and shut. */
export const canTurn = (block: Component<'regulator'>): boolean =>
  block.integrity > 0 && !block.faults.includes('stuck-valves')

/** Opens or shuts the regulator of a line. Returns false if that can't be done. */
export function turnValve(ship: Ship, lineId: string, open: boolean): boolean {
  const line = ship.design.lines.find(({ id }) => id === lineId)
  const regulator = line && valveOf(ship, line)
  if (!regulator || !canTurn(regulator.block)) return false
  // Whoever opens a line that wants to be shut has a reason to, so it stays open from then on.
  const wantsShut = open && reasonToShut(ship, line) !== null
  Object.assign(regulator.valve, { open, tripped: false, held: wantsShut })
  return true
}

/** The components that a line is losing water through. */
export const leaksOf = (ship: Components, line: CoolantLine): Component[] =>
  ship.components.filter((component) => component.leaksFrom === line.id && faultTotal(component, 'pipeLeakKgPerS') > 0)

export const isLeaking = (ship: Components, line: CoolantLine): boolean => leaksOf(ship, line).length > 0

/**
 * Finds the line cooling a component: the first it is on that works well enough, or else the best there is. A component with a
 * broken pipe looks for another line, but that doesn't stop the leak.
 */
export function pipeFor(ship: Components, component: Component): Pipe | null {
  if (component.integrity <= 0) return null
  let best: Pipe | null = null
  for (const line of component.lines) {
    const tank = tankOf(ship, line)
    if (!tank || !isOpen(ship, line)) continue
    const broken = component.leaksFrom === line.id && faultTotal(component, 'pipeLeakKgPerS') > 0
    const pipe = { line, tank, flow: pumpFlow(tank) * (broken ? LEAKING_FLOW : 1) }
    if (pipe.flow >= ENOUGH_FLOW) return pipe
    if (pipe.flow > (best?.flow ?? 0)) best = pipe
  }
  return best
}

/** Loses water, through holes in tanks and pipes and as steam once it is too hot, and lets regulators shut themselves. */
export function runCoolant(ship: Ship, dt: number): void {
  switchPumps(ship)
  for (const component of ship.components) {
    if (component.kind !== 'coolant') continue
    lose(component, faultTotal(component, 'leakKgPerS') * dt)
    boil(component)
  }
  for (const line of ship.design.lines) {
    shutIfNeeded(ship, line)
    const leaks = leaksOf(ship, line)
    if (leaks.length === 0 || !isOpen(ship, line)) continue
    const tank = tankOf(ship, line)
    if (!tank || pumpFlow(tank) === 0) continue
    for (const component of leaks) lose(tank, faultTotal(component, 'pipeLeakKgPerS') * dt)
  }
}

/** Lets the pump of every tank rest that nothing is being cooled by, such as one that is only a backup. */
export function switchPumps(ship: Components): void {
  const used = new Set(ship.components.map((component) => pipeFor(ship, component)?.tank))
  for (const tank of ship.components) if (tank.kind === 'coolant') tank.state.pumping = used.has(tank)
}

export type ShutReason = 'leak' | 'low' | 'hot'

/** Why a line would shut itself right now, if it is set to do that. */
function reasonToShut(ship: Components, line: CoolantLine): ShutReason | null {
  const { onLeak, onLowWater, onHotWater } = line.shuts
  if (onLeak && isLeaking(ship, line)) return 'leak'
  const tank = tankOf(ship, line)
  if (!tank) return null
  if (onLowWater && tank.state.waterKg < tank.spec.capacityKg * LOW_WATER) return 'low'
  return onHotWater && tank.temperatureK > tank.spec.heat.maxTempK - HOT_WATER_K ? 'hot' : null
}

function shutIfNeeded(ship: Ship, line: CoolantLine): void {
  const regulator = valveOf(ship, line)
  if (!regulator || !regulator.valve.open || regulator.valve.held || !canTurn(regulator.block)) return
  if (reasonToShut(ship, line) !== null) Object.assign(regulator.valve, { open: false, tripped: true })
}

function lose(tank: Component<'coolant'>, kg: number): void {
  tank.state.waterKg = Math.max(0, tank.state.waterKg - kg)
}

/** Turning to steam takes up the heat above boiling point, so the water stays at that temperature until it is all gone. */
function boil(tank: Component<'coolant'>): void {
  const tooHotByK = tank.temperatureK - tank.spec.heat.maxTempK
  if (tooHotByK <= 0 || tank.state.waterKg <= 0) return
  const capacity = heatCapacityOf(tank)
  const boiledKg = Math.min(tank.state.waterKg, (tooHotByK * capacity) / BOIL_J_PER_KG)
  tank.temperatureK -= (boiledKg * BOIL_J_PER_KG) / capacity
  lose(tank, boiledKg)
}

/** Heat that warms a component by one kelvin, counting the water in it. */
export const heatCapacityOf = (component: Component): number =>
  component.spec.heat.capacityJPerK + (component.kind === 'coolant' ? component.state.waterKg * WATER_J_PER_KG_K : 0)
