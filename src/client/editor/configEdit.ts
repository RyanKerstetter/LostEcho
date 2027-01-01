import { getPart } from '../../sim/components/parts.ts'
import type { Config, CoolantLine, Hull, Layout, StartState } from '../../sim/ships/blueprint.ts'
import { freeId, SHUTS_ON_LEAK, valvesOf } from '../../sim/ships/config.ts'
import { cartridge, itemVolumeM3, usualAmmo } from '../../sim/systems/cargo.ts'
import { drawOf } from './layoutEdit.ts'

/** Changes to a configuration. Each gives a new one, and leaves the old one as it was. */

type Valve = NonNullable<CoolantLine['valve']>
type LayoutParts = Pick<Layout, 'parts' | 'mounts'>

export const isSameValve = (a: Valve | null, b: Valve | null): boolean =>
  a !== null && b !== null && a.block === b.block && a.number === b.number

/** The regulators that aren't on any line yet. */
export const freeValves = (layout: LayoutParts, config: Config): Valve[] =>
  valvesOf(layout).filter((valve) => !config.lines.some((line) => isSameValve(line.valve, valve)))

export function addLine(config: Config, layout: LayoutParts, tank: string): { config: Config; id: string } {
  const id = freeId(
    'line',
    config.lines.map((line) => line.id),
  )
  const line: CoolantLine = {
    id,
    name: id.replace('line-', 'LINE '),
    tank,
    valve: freeValves(layout, config)[0] ?? null,
    open: true,
    shuts: SHUTS_ON_LEAK,
    parts: [],
  }
  return { id, config: { ...config, lines: [...config.lines, line] } }
}

export const changeLine = (config: Config, id: string, change: Partial<CoolantLine>): Config => ({
  ...config,
  lines: config.lines.map((line) => (line.id === id ? { ...line, ...change } : line)),
})

export const removeLine = (config: Config, id: string): Config => ({
  ...config,
  lines: config.lines.filter((line) => line.id !== id),
})

/** Moves something up or down a list, as far as that goes. Gives the same list if that is nowhere. */
function shifted<T>(items: readonly T[], from: number, by: number): readonly T[] {
  const to = Math.max(0, Math.min(items.length - 1, from + by))
  if (from < 0 || to === from) return items
  const next = items.toSpliced(from, 1)
  next.splice(to, 0, items[from])
  return next
}

/** A component uses the first of its lines that works, so the order of the lines matters. */
export function moveLine(config: Config, id: string, by: number): Config {
  const lines = shifted(
    config.lines,
    config.lines.findIndex((line) => line.id === id),
    by,
  )
  return lines === config.lines ? config : { ...config, lines }
}

/** 1 if this is the line that a component uses, 2 if it is its first backup, and so on. Null if it isn't on it. */
export function placeOn(config: Config, lineId: string, part: string): number | null {
  const place = config.lines.filter(({ parts }) => parts.includes(part)).findIndex(({ id }) => id === lineId)
  return place < 0 ? null : place + 1
}

export function togglePart(config: Config, lineId: string, part: string): Config {
  const parts = config.lines.find(({ id }) => id === lineId)?.parts ?? []
  return changeLine(config, lineId, {
    parts: parts.includes(part) ? parts.filter((id) => id !== part) : [...parts, part],
  })
}

/** Puts a line on another regulator, or on none. A line that already had that one gets the old one in return. */
export function useValve(config: Config, lineId: string, valve: Valve | null): Config {
  const old = config.lines.find(({ id }) => id === lineId)?.valve ?? null
  const lines = config.lines.map((line) => {
    if (line.id === lineId) return { ...line, valve }
    return isSameValve(line.valve, valve) ? { ...line, valve: old } : line
  })
  return { ...config, lines }
}

export function movePower(config: Config, id: string, by: number): Config {
  const powerOrder = shifted(config.powerOrder, config.powerOrder.indexOf(id), by)
  return powerOrder === config.powerOrder ? config : { ...config, powerOrder }
}

export const toggleOff = (config: Config, id: string): Config => ({
  ...config,
  off: config.off.includes(id) ? config.off.filter((other) => other !== id) : [...config.off, id],
})

export interface Consumer {
  id: string
  drawW: number
  /** What it and everything before it use together. */
  totalW: number
  /** Whether the reactors make that much. */
  enough: boolean
  on: boolean
}

/** Everything that uses electricity, in the order in which it is handed out. */
export function powerList(hull: Pick<Hull, 'thrusters'>, layout: LayoutParts, config: Config): Consumer[] {
  const all = [...hull.thrusters, ...layout.parts, ...layout.mounts]
  const outputW = all.reduce((sum, { part }) => {
    const spec = getPart(part)
    return sum + (spec.kind === 'reactor' ? spec.maxOutputW : 0)
  }, 0)
  let totalW = 0
  return config.powerOrder.flatMap((id) => {
    const part = all.find((one) => one.id === id)?.part
    if (!part || drawOf(part) === 0) return []
    const on = !config.off.includes(id)
    if (on) totalW += drawOf(part)
    return [{ id, drawW: drawOf(part), totalW, enough: totalW <= outputW, on }]
  })
}

export const setStart = (config: Config, change: Partial<StartState>): Config => ({
  ...config,
  start: { ...config.start, ...change },
})

/** Ammunition is stepped by this share of what a ship usually takes, up to so many times as much. */
const AMMO_STEP = 0.25
const MOST_AMMO = 10

export interface AmmoChoice {
  calibreMm: number
  rounds: number
  massKg: number
  /** Whether everything that was asked for fits into the holds. */
  fits: boolean
}

/** The rounds that a ship takes along for each calibre of its guns. */
export function ammoOf(hull: Pick<Hull, 'thrusters'>, layout: LayoutParts, config: Config): AmmoChoice[] {
  const parts = [...hull.thrusters, ...layout.parts, ...layout.mounts].map(({ part }) => getPart(part))
  const roomM3 = parts.reduce((sum, part) => sum + (part.kind === 'cargo' ? part.volumeM3 : 0), 0)
  const wanted = Object.entries(usualAmmo(parts)).map(([calibre, usual]) => ({
    calibreMm: Number(calibre),
    rounds: config.start.ammo?.[calibre] ?? usual,
  }))
  const neededM3 = wanted.reduce((sum, item) => sum + itemVolumeM3({ type: 'ammo', ...item }), 0)
  return wanted.map((item) => ({
    ...item,
    massKg: item.rounds * cartridge(item.calibreMm).massKg,
    fits: neededM3 <= roomM3 || item.rounds === 0,
  }))
}

/** Takes some more or fewer rounds of one calibre along. */
export function stepAmmo(
  hull: Pick<Hull, 'thrusters'>,
  layout: LayoutParts,
  config: Config,
  calibreMm: number,
  by: 1 | -1,
): Config {
  const parts = [...hull.thrusters, ...layout.parts, ...layout.mounts].map(({ part }) => getPart(part))
  const usual = usualAmmo(parts)[calibreMm] ?? 0
  const step = usual * AMMO_STEP
  const ammo = Object.fromEntries(
    ammoOf(hull, layout, config).map((item) => {
      if (item.calibreMm !== calibreMm) return [item.calibreMm, item.rounds]
      const next = (Math.round(item.rounds / step) + by) * step
      return [calibreMm, Math.round(Math.max(0, Math.min(MOST_AMMO * usual, next)))]
    }),
  )
  return setStart(config, { ammo })
}
