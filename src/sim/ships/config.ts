import { type ComponentKind, forGuns, GUN_KINDS, hasSwitch } from '../components/kinds.ts'
import { getPart } from '../components/parts.ts'
import type { Config, CoolantLine, Hull, Layout, Shuts, StartState } from './blueprint.ts'

/** Configurations: a sensible one for a new ship, and keeping one in step with a ship that has changed. */

type Fitted = { id: string; part: string }
type HullParts = Pick<Hull, 'thrusters'>
type LayoutParts = Pick<Layout, 'parts' | 'mounts'>

const everything = (hull: HullParts, layout: LayoutParts): Fitted[] => [
  ...hull.thrusters,
  ...layout.parts,
  ...layout.mounts,
]
const ofKind = (all: Fitted[], ...kinds: ComponentKind[]): Fitted[] =>
  all.filter(({ part }) => kinds.includes(getPart(part).kind))

/** Whether a part can be on a coolant line. The tanks themselves can't: they are where lines start. */
export const canCool = (part: string): boolean =>
  getPart(part).kind !== 'coolant' && getPart(part).heat.coolantLinkWPerK > 0

/** Whether a part ever uses electricity, so that it has a place in the queue for it. */
export const usesPower = (part: string): boolean => {
  const { kind, power } = getPart(part)
  return power.drawW > 0 || kind === 'reactor' || kind === 'battery'
}

/** The groups that get a coolant line each, most important first. */
const GROUPS: { name: string; kinds: ComponentKind[] }[] = [
  { name: 'REACTOR', kinds: ['reactor'] },
  { name: 'RADIATORS', kinds: ['radiator'] },
  { name: 'SYSTEMS', kinds: ['computer', 'gyro', 'battery', 'thruster'] },
  { name: 'SENSORS', kinds: ['radar', 'lockRadar', 'passiveRadar', 'infrared', 'spectrometer'] },
  { name: 'WEAPONS', kinds: [...GUN_KINDS] },
  { name: 'MINING', kinds: ['miningLaser'] },
]
/** What a backup tank is for: keeping the reactor from melting. */
const BACKED_UP = 2

export const SHUTS_ON_LEAK: Shuts = { onLeak: true, onLowWater: false, onHotWater: false }

export const DEFAULT_START: StartState = {
  radiatorsOut: true,
  weaponsFree: forGuns(true),
  fireFromM: forGuns(null),
}

/** The regulators of a layout, one after the other. */
export const valvesOf = (layout: Pick<Layout, 'parts'>): { block: string; number: number }[] =>
  layout.parts.flatMap(({ id, part }) => {
    const spec = getPart(part)
    return spec.kind === 'regulator'
      ? Array.from({ length: spec.valves }, (_, i) => ({ block: id, number: i + 1 }))
      : []
  })

/** The first name of the form 'line-3' that isn't taken. */
export function freeId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  let number = 1
  while (used.has(`${prefix}-${number}`)) number++
  return `${prefix}-${number}`
}

/** A working configuration for a layout, for the player to change. */
export function defaultConfig(hull: HullParts, layout: LayoutParts): Config {
  const start: Config = {
    powerOrder: [],
    off: [],
    lines: defaultLines(hull, layout),
    feeds: {},
    start: DEFAULT_START,
  }
  return fitConfig(hull, layout, start)
}

/** Coolant lines from every tank: one for each group of components, or a single one if there are no regulators to part them. */
export function defaultLines(hull: HullParts, layout: LayoutParts): CoolantLine[] {
  const all = everything(hull, layout)
  const tanks = ofKind(all, 'coolant').sort((a, b) => capacityOf(b.part) - capacityOf(a.part))
  const valves = valvesOf(layout)
  const groups = GROUPS.map(({ name, kinds }) => ({
    name,
    parts: ofKind(all, ...kinds).flatMap(({ id, part }) => (canCool(part) ? [id] : [])),
  }))
  const lines: CoolantLine[] = []
  tanks.forEach((tank, i) => {
    let own = groups.slice(0, i === 0 ? GROUPS.length : BACKED_UP)
    if (valves.length === 0) own = [{ name: i === 0 ? 'ALL' : 'BACKUP', parts: own.flatMap(({ parts }) => parts) }]
    for (const { name, parts } of own) {
      if (parts.length === 0) continue
      lines.push({
        id: `line-${lines.length + 1}`,
        name: i > 0 && valves.length > 0 ? `${name} ${i + 1}` : name,
        tank: tank.id,
        valve: valves[lines.length] ?? null,
        open: true,
        shuts: SHUTS_ON_LEAK,
        parts,
      })
    }
  })
  return lines
}

function capacityOf(part: string): number {
  const spec = getPart(part)
  return spec.kind === 'coolant' ? spec.capacityKg : 0
}

/** The order in which a layout's components get electricity unless the player changes it. */
function usualOrder(hull: HullParts, layout: LayoutParts): string[] {
  return everything(hull, layout)
    .filter(({ part }) => usesPower(part))
    .sort((a, b) => getPart(b.part).power.priority - getPart(a.part).power.priority)
    .map(({ id }) => id)
}

/**
 * A configuration as it applies to a layout: without the components that are no longer there, and with a place for new ones. A
 * new component isn't put on any coolant line, so that the player decides that.
 */
export function fitConfig(hull: HullParts, layout: LayoutParts, config: Config): Config {
  const all = everything(hull, layout)
  const partOf = new Map(all.map(({ id, part }) => [id, part]))
  const isKind = (id: string, kind: ComponentKind) => partOf.has(id) && getPart(partOf.get(id)!).kind === kind

  const usual = usualOrder(hull, layout)
  const powerOrder = [...new Set(config.powerOrder)].filter((id) => usual.includes(id))
  usual.forEach((id, i) => {
    if (powerOrder.includes(id)) return
    const before = usual.slice(0, i).findLast((other) => powerOrder.includes(other))
    powerOrder.splice(before === undefined ? 0 : powerOrder.indexOf(before) + 1, 0, id)
  })

  const free = new Set(valvesOf(layout).map(({ block, number }) => `${block} ${number}`))
  const lines = config.lines
    .filter(({ tank }) => isKind(tank, 'coolant'))
    .map((line): CoolantLine => ({
      ...line,
      valve: line.valve && free.delete(`${line.valve.block} ${line.valve.number}`) ? line.valve : null,
      parts: [...new Set(line.parts)].filter((id) => partOf.has(id) && canCool(partOf.get(id)!)),
    }))

  const tanks = ofKind(all, 'tank').map(({ id }) => id)
  const feeds: Record<string, string> = {}
  for (const { id } of hull.thrusters) if (tanks.includes(config.feeds[id])) feeds[id] = config.feeds[id]
  for (const { id } of hull.thrusters) {
    if (feeds[id] || tanks.length === 0) continue
    const feedsHowMany = (tank: string) => Object.values(feeds).filter((other) => other === tank).length
    feeds[id] = tanks.reduce((a, b) => (feedsHowMany(b) < feedsHowMany(a) ? b : a))
  }

  const off = [...new Set(config.off)].filter((id) => partOf.has(id) && hasSwitch(getPart(partOf.get(id)!)))
  return { ...config, powerOrder, off, lines, feeds }
}
