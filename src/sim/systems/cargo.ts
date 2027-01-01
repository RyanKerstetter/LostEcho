import type { Component, Part } from '../components/kinds.ts'
import { blend, DENSITY_KG_PER_M3, type Mineral, MINERALS, type Mix, spaceM3PerKg } from '../minerals.ts'

/** What comes out of a refinery: everything that is worth having, pure, and slag. And the uranium that reactors run on. */
export type Material = Exclude<Mineral, 'rock'> | 'slag' | 'uranium'
export const MATERIALS: readonly Material[] = [...MINERALS.filter((mineral) => mineral !== 'rock'), 'slag', 'uranium']
/** What the refinery makes of a mineral. */
export const refined = (mineral: Mineral): Material => (mineral === 'rock' ? 'slag' : mineral)

const materialKgPerM3 = (material: Material): number => {
  if (material === 'uranium') return 19_050
  // It has to be denser than rock, or there might be no room for what comes out of a refinery.
  return material === 'slag' ? 3000 : DENSITY_KG_PER_M3[material]
}

/**
 * What a ship carries in its holds: ammunition, which its guns are fed from, refined materials, and ore. Anything goes in until
 * the space is used up. How much it weighs is only a matter of how the ship flies. Rocket fuel is not in here: it only goes in
 * tanks.
 */
export type CargoItem =
  | { type: 'ammo'; calibreMm: number; rounds: number }
  | { type: 'material'; material: Material; kg: number }
  /** Everything mined from one asteroid stays together, because what it is worth depends on what it is made of. */
  | { type: 'ore'; rockId: string; mix: Mix; kg: number }

/** Rounds with their cases, and how many of them a ship takes along for each gun if the player doesn't say. */
interface Cartridge {
  massKg: number
  volumeM3: number
  perGun: number
  /** It has no powder in it. */
  slug?: true
}
const CARTRIDGES: Readonly<Record<number, Cartridge>> = {
  20: { massKg: 0.26, volumeM3: 0.0002, perGun: 6000 },
  40: { massKg: 2.5, volumeM3: 0.002, perGun: 600 },
  100: { massKg: 20, volumeM3: 0.02, perGun: 60 },
  // Slugs for railguns. They need no powder, only something light around them that the rails can push.
  30: { massKg: 0.2, volumeM3: 0.0001, perGun: 40, slug: true },
  60: { massKg: 0.6, volumeM3: 0.0003, perGun: 30, slug: true },
}

export const hasCartridge = (calibreMm: number): boolean => Object.hasOwn(CARTRIDGES, calibreMm)

export function cartridge(calibreMm: number): Cartridge {
  const found = CARTRIDGES[calibreMm]
  if (!found) throw new Error(`There are no ${calibreMm} mm rounds in cargo.ts`)
  return found
}

/** What is the same in two items that can be thrown together. */
export function itemKey(item: CargoItem): string {
  if (item.type === 'ammo') return `ammo-${item.calibreMm}`
  return item.type === 'material' ? `material-${item.material}` : `ore-${item.rockId}`
}
export const itemMassKg = (item: CargoItem): number =>
  item.type === 'ammo' ? item.rounds * cartridge(item.calibreMm).massKg : item.kg

/** The space that a kilogram of something takes up. */
export function itemM3PerKg(item: CargoItem): number {
  if (item.type === 'ammo') return cartridge(item.calibreMm).volumeM3 / cartridge(item.calibreMm).massKg
  if (item.type === 'ore') return spaceM3PerKg(item.mix)
  return 1 / materialKgPerM3(item.material)
}
export const itemVolumeM3 = (item: CargoItem): number => itemMassKg(item) * itemM3PerKg(item)

/** The same thing, but only so much of it. Rounds are never cut in half. */
export const lotOf = <T extends CargoItem>(item: T, kg: number): T =>
  item.type === 'ammo' ? { ...item, rounds: Math.floor(kg / cartridge(item.calibreMm).massKg + 1e-6) } : { ...item, kg }

type Hold = Component<'cargo'>
/** Anything with components in it, such as a ship. */
interface Carrier {
  components: readonly Component[]
}

const total = (items: readonly CargoItem[], of: (item: CargoItem) => number): number =>
  items.reduce((sum, item) => sum + of(item), 0)

export const cargoMassKg = ({ state }: Hold): number => total(state.items, itemMassKg)
const freeM3 = ({ spec, state }: Hold): number => Math.max(0, spec.volumeM3 - total(state.items, itemVolumeM3))

/** The holds that have not been shot to pieces. */
const holdsOf = ({ components }: Carrier): Hold[] =>
  components.filter((component): component is Hold => component.kind === 'cargo' && component.integrity > 0)

/** Puts more of the same thing to an item. */
function addTo(item: CargoItem, more: CargoItem): void {
  if (item.type === 'ammo' && more.type === 'ammo') item.rounds += more.rounds
  if (item.type === 'material' && more.type === 'material') item.kg += more.kg
  if (item.type !== 'ore' || more.type !== 'ore') return
  // The longer an asteroid is mined, the poorer its ore gets.
  item.mix = blend(item.mix, item.kg, more.mix, more.kg)
  item.kg += more.kg
}

/** Everything on board, as if all holds were one: ammunition first, then materials, and then ore in the order it was mined. */
export function contentsOf(ship: Carrier): CargoItem[] {
  const all = new Map<string, CargoItem>()
  for (const item of holdsOf(ship).flatMap(({ state }) => state.items)) {
    const same = all.get(itemKey(item))
    if (same) addTo(same, item)
    else all.set(itemKey(item), { ...item })
  }
  const items = [...all.values()]
  const place = ({ material }: { material: Material }) => MATERIALS.indexOf(material)
  return [
    ...items.filter((item) => item.type === 'ammo').sort((a, b) => a.calibreMm - b.calibreMm),
    ...items.filter((item) => item.type === 'material').sort((a, b) => place(a) - place(b)),
    ...items.filter((item) => item.type === 'ore'),
  ]
}

/** How full the holds are, all together. */
export function cargoOf(ship: Carrier): { usedM3: number; volumeM3: number; massKg: number } {
  const holds = holdsOf(ship)
  const items = holds.flatMap(({ state }) => state.items)
  return {
    usedM3: total(items, itemVolumeM3),
    volumeM3: holds.reduce((sum, { spec }) => sum + spec.volumeM3, 0),
    massKg: total(items, itemMassKg),
  }
}

export const roundsLeft = (ship: Carrier, calibreMm: number): number =>
  holdsOf(ship)
    .flatMap(({ state }) => state.items)
    .reduce((sum, item) => sum + (item.type === 'ammo' && item.calibreMm === calibreMm ? item.rounds : 0), 0)

/** Less than this is as good as nothing. */
const NOTHING_KG = 0.01

/** Puts something in the holds, as far as there is room for it, and gives back how many kilograms of it that were. */
export function store(ship: Carrier, item: CargoItem): number {
  const wantedKg = itemMassKg(item)
  let storedKg = 0
  for (const hold of holdsOf(ship)) {
    const lot = lotOf(item, Math.min(wantedKg - storedKg, freeM3(hold) / itemM3PerKg(item)))
    const kg = itemMassKg(lot)
    if (kg < NOTHING_KG) continue
    const same = hold.state.items.find((other) => itemKey(other) === itemKey(item))
    if (same) addTo(same, lot)
    else hold.state.items.push(lot)
    storedKg += kg
  }
  return storedKg
}

/** Takes up to so many kilograms of one thing out of the holds. Null if there is none of it. */
export function take(ship: Carrier, key: string, mostKg: number): CargoItem | null {
  let taken: CargoItem | null = null
  for (const hold of holdsOf(ship)) {
    const item = hold.state.items.find((other) => itemKey(other) === key)
    const leftKg: number = mostKg - (taken ? itemMassKg(taken) : 0)
    if (!item || leftKg <= 0) continue
    const lot: CargoItem = lotOf(item, Math.min(leftKg, itemMassKg(item)))
    if (itemMassKg(lot) <= 0) continue
    if (item.type === 'ammo' && lot.type === 'ammo') item.rounds -= lot.rounds
    else if (item.type !== 'ammo') item.kg -= itemMassKg(lot)
    if (itemMassKg(item) < NOTHING_KG) hold.state.items = hold.state.items.filter((other) => other !== item)
    if (taken) addTo(taken, lot)
    else taken = lot
  }
  return taken
}

/** Takes up to so many rounds out of the holds, and gives back how many there were. */
export function takeRounds(ship: Carrier, calibreMm: number, most: number): number {
  const taken = take(ship, `ammo-${calibreMm}`, most * cartridge(calibreMm).massKg)
  return taken?.type === 'ammo' ? taken.rounds : 0
}

/** Puts rounds in the holds, and gives back how many of them fit. */
export const loadRounds = (ship: Carrier, calibreMm: number, rounds: number): number =>
  Math.round(store(ship, { type: 'ammo', calibreMm, rounds }) / cartridge(calibreMm).massKg)

const freeM3In = (ship: Carrier): number => holdsOf(ship).reduce((sum, hold) => sum + freeM3(hold), 0)

/** How much ore of one kind still fits. */
export const roomForKg = (ship: Carrier, mix: Mix): number => freeM3In(ship) / spaceM3PerKg(mix)
/** The same for anything else. */
export const roomForItemKg = (ship: Carrier, item: CargoItem): number => freeM3In(ship) / itemM3PerKg(item)

/** Puts ore in the holds, and gives back how much of it fits. */
export const storeOre = (ship: Carrier, rockId: string, mix: Mix, kg: number): number =>
  store(ship, { type: 'ore', rockId, mix, kg })

/** How much there is of a material. */
export const materialKg = (ship: Carrier, material: Material): number =>
  holdsOf(ship)
    .flatMap(({ state }) => state.items)
    .reduce((sum, item) => sum + (item.type === 'material' && item.material === material ? item.kg : 0), 0)

/** Throws one thing overboard, all of it. Returns false if there is none. */
export function dumpCargo(ship: Carrier, key: string): boolean {
  let found = false
  for (const hold of holdsOf(ship)) {
    const kept = hold.state.items.filter((item) => itemKey(item) !== key)
    if (kept.length === hold.state.items.length) continue
    hold.state.items = kept
    found = true
  }
  return found
}

/** Rounds by the calibre they are for. */
export type Ammo = Readonly<Record<string, number>>

/** What a ship takes along for its guns, unless the player wants something else. */
export function usualAmmo(parts: readonly Part[]): Record<string, number> {
  const ammo: Record<string, number> = {}
  for (const part of parts)
    if ('calibreMm' in part) ammo[part.calibreMm] = (ammo[part.calibreMm] ?? 0) + cartridge(part.calibreMm).perGun
  return ammo
}

type Rounds = Extract<CargoItem, { type: 'ammo' }>

/** The ammunition of a new ship with these parts. If it doesn't all fit in its holds, there is less of everything. */
export function firstAmmo(parts: readonly Part[], wanted: Ammo = {}): Rounds[] {
  const ammo = Object.entries(usualAmmo(parts)).map(([calibre, usual]): Rounds => ({
    type: 'ammo',
    calibreMm: Number(calibre),
    rounds: wanted[calibre] ?? usual,
  }))
  const roomM3 = parts.reduce((sum, part) => sum + (part.kind === 'cargo' ? part.volumeM3 : 0), 0)
  const share = Math.min(1, roomM3 / Math.max(total(ammo, itemVolumeM3), 1e-9))
  return ammo.map((item) => ({ ...item, rounds: Math.floor(item.rounds * share) })).filter(({ rounds }) => rounds > 0)
}

export function loadAmmo(ship: Carrier, wanted?: Ammo): void {
  const parts = ship.components.map(({ spec }) => spec)
  for (const { calibreMm, rounds } of firstAmmo(parts, wanted)) loadRounds(ship, calibreMm, rounds)
}
