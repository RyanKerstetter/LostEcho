import { LARGEST_ROCK_M, LARGEST_SURFACE, type Rock, type RockField } from './belt.ts'
import { createRng } from './math/rng.ts'
import { distance, type Vec3 } from './math/vec3.ts'
import {
  ASTEROID_CLASSES,
  type AsteroidClass,
  type Chances,
  localMix,
  MINERALS,
  type Mix,
  randomClass,
  randomMix,
  spaceM3PerKg,
  USUAL_CHANCES,
  yieldAfter,
} from './minerals.ts'

/**
 * The asteroid belt. It has no end: it is divided into square cells, and the rocks in each follow from the seed of the belt and
 * the place of the cell, so they are always the same. Only cells near a ship are kept in memory. What has been mined is the
 * only thing that has to be saved. Asteroids never get smaller: they are far too big for that. What gets less is what is worth
 * having.
 *
 * Changing any number or formula that decides where rocks are, how big they are or what is in them, moves the rocks of every
 * belt that players have already been to.
 */

/** A rock with what the players have to find out about it. */
export interface Asteroid extends Rock {
  class: AsteroidClass
  massKg: number
  /** What it was made of before anyone mined it, and what comes off it now. */
  fresh: Mix
  mix: Mix
  /** What has been taken from it, and the measure for how long everything in it lasts. */
  takenKg: number
  reserveKg: number
}

const CELL_M = 50_000
/**
 * Rocks are only within this height above or below the middle of the belt. Their places are picked from a taller space, and those
 * outside are left out: the belt used to be that tall, and so all that are left are where they were, under the same names.
 */
const HIGHEST_M = 15_000
const TALL_M = 50_000
/** From one rock to the next in the thick of the belt, and in the open. */
const THICK_GAP_M = 23_000
const OPEN_GAP_M = 300_000
/** The start of the belt is in the thick of it for this far, and what it is like further out is left to chance. */
const HOME_M = 150_000
const HOME_ENDS_M = 400_000
/** No two rocks of a cell are nearer to each other than this share of the usual gap there. */
const LEAST_GAP = 0.75
const SMALLEST_M = 2
/** The higher, the rarer the large ones are. */
const STEEPNESS = 0.45
/**
 * The reserve of the smallest asteroids, and how much faster than their size it grows. At no more than this share of an asteroid
 * can lasers get.
 */
const SMALLEST_RESERVE_KG = 40_000
const RESERVE_GROWS = 1.3
const WITHIN_REACH = 0.6
/** The classes of asteroids change from region to region: how far that is, and how strongly one can lead over the others. */
const REGION_M = 700_000
const LEANING = 6

/**
 * Besides the usual rocks there are others, which make places differ. How many there are of those, how big they are and what is
 * in them changes smoothly from place to place: each follows a landscape of its own, which rolls on for ever. So one area just
 * happens to have large rocks and another one small ones, and nothing says where it ends.
 *
 * `overM` is how far it is from one hill of such a landscape to the next, for the wide ones and for the smaller ones on top.
 * `leaning` is how much a hill differs from a valley.
 */
const CROWDS = { overM: [110_000, 45_000], leaning: 8 } as const
const SIZES = { overM: [150_000, 60_000], leaning: 9 } as const
const LEADS = { overM: [120_000, 50_000], leaning: 7 } as const
/** Halfway up the hills there are this many of them for each of the usual rocks, and they are about this big. */
const MORE_HALFWAY = 0.4
const RADIUS_HALFWAY_M = 60
/** Small ones are closer together than large ones. This is how much, as a power of their size. */
const SMALL_ONES_CROWD = 0.25
/** How much they differ from their neighbours: about two thirds are within this factor (the power of e) of the typical size. */
const SIZES_DIFFER = 0.7
const LARGEST_RADIUS_M = 1900
/** There are never more of them than this for each usual rock. */
const MOST_MORE = 16
/** They keep this far from each other and from all the others, so that there is room to fly. */
const ROOM_M = 700
/** There are none right at the start, and all of them from here on. */
const START_ENDS_M = 20_000
const START_FADES_M = 60_000

/** Cells are loaded this far around every ship, counted in cells, and kept until they are further than this from all of them. */
const LOADS_CELLS = 14
const KEEPS_CELLS = 16
/** Every rock this near to a ship is certain to be loaded. */
export const LOADED_WITHIN_M = 600_000

/**
 * Radar finds large rocks much further away than that. Cells out there are made when somebody looks, this many at a time, and only
 * the rocks that can be found from so far are kept. They go again once nobody has looked for this many ticks.
 */
const DISTANT_CELLS_PER_TICK = 40
const DISTANT_LASTS_TICKS = 1200
/** So many can wait to be made. Whoever looks again asks for the rest. */
const MOST_WAITING = 4000
/** Coming nearer, smaller rocks can be found. A cell is made again each time that the smallest one is this many times smaller. */
const FINER = 1.5

/** The large rocks of a cell that nobody is near. */
interface DistantCell {
  /** It has all the rocks that are at least this large. */
  leastM: number
  rocks: Asteroid[]
  /** When somebody last looked at it. */
  usedAt: number
}

/** A part of the sky all around, in turns: from 0 to 1 is once round. */
export interface Slice {
  from: number
  to: number
}
/** Which way something is that is this far along x and z, in turns. */
export const turnTo = (x: number, z: number): number => (Math.atan2(z, x) / (2 * Math.PI) + 1) % 1
/** Seen from anywhere in a cell, a distant one is no further than this off from where it is seen from the middle. */
const CELL_TURNS = 0.03

/** Cells by how far they are from the one in the middle, the nearest first, as far out as anyone has needed them yet. */
let outwards: { x: number; z: number; cells: number; turn: number }[] = []
let outwardsTo = 0
function cellsOutTo(cells: number): typeof outwards {
  if (cells <= outwardsTo) return outwards
  outwardsTo = Math.ceil(cells * 1.2)
  outwards = []
  for (let x = -outwardsTo; x <= outwardsTo; x++)
    for (let z = -outwardsTo; z <= outwardsTo; z++) {
      const away = Math.hypot(x, z)
      if (away <= outwardsTo) outwards.push({ x, z, cells: away, turn: turnTo(x, z) })
    }
  outwards.sort((a, b) => a.cells - b.cells)
  return outwards
}

export const isOutsideBelt = ({ position }: Pick<Rock, 'position'>): boolean => Math.abs(position.y) > HIGHEST_M

const NEARBY: readonly [x: number, z: number][] = (() => {
  const cells: [number, number][] = []
  for (let x = -LOADS_CELLS; x <= LOADS_CELLS; x++)
    for (let z = -LOADS_CELLS; z <= LOADS_CELLS; z++) if (Math.hypot(x, z) <= LOADS_CELLS) cells.push([x, z])
  return cells
})()

const cellOf = (metres: number): number => Math.floor(metres / CELL_M)
const keyOf = (x: number, z: number): string => `${x},${z}`

/** Scrambles some whole numbers into one that looks random. */
function scramble(...numbers: number[]): number {
  let h = 2166136261
  for (const number of numbers) {
    h = Math.imul(h ^ (number | 0), 16777619)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
  }
  return (h ^ (h >>> 16)) >>> 0
}

/** Starts and ends gently on the way from 0 to 1. */
const ease = (t: number): number => t * t * (3 - 2 * t)

/** A value from 0 to 1 that changes smoothly from place to place, over distances of about 1. */
function smoothly(seed: number, x: number, z: number): number {
  const [left, top] = [Math.floor(x), Math.floor(z)]
  const [across, down] = [ease(x - left), ease(z - top)]
  const corner = (i: number, j: number) => scramble(seed, left + i, top + j) / 2 ** 32
  const upper = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * across
  const lower = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * across
  return upper + (lower - upper) * down
}

/** How high a landscape is at a place, from 0 to 1, and nearly always between 0.2 and 0.8. */
function heightAt(seed: number, { overM: [wide, small] }: { overM: readonly [number, number] }, x: number, z: number) {
  return 0.65 * smoothly(seed, x / wide, z / wide) + 0.35 * smoothly(seed + 7919, x / small, z / small)
}

/** What a place is like, as far as it differs from the usual. */
export interface Area {
  /** How many more rocks there are than usual, for each of the usual ones. */
  more: number
  /** How big those are, give or take. */
  typicalRadiusM: number
  /** How good their ore is, from 0 to 1. The best is where the most rocks are. */
  richness: number
}

export function areaAt(seed: number, { x, z }: Pick<Vec3, 'x' | 'z'>): Area {
  const size = SIZES.leaning * (heightAt(seed + 41, SIZES, x, z) - 0.5)
  const crowd = CROWDS.leaning * (heightAt(seed + 31, CROWDS, x, z) - 0.5)
  const far = ease(Math.max(0, Math.min(1, (Math.hypot(x, z) - START_ENDS_M) / (START_FADES_M - START_ENDS_M))))
  return {
    more: Math.min(MOST_MORE, far * MORE_HALFWAY * Math.exp(crowd - SMALL_ONES_CROWD * size)),
    typicalRadiusM: RADIUS_HALFWAY_M * Math.exp(size),
    richness: 1 / (1 + Math.exp(0.5 - 1.7 * crowd)),
  }
}

/** How far apart the usual rocks are around a place. */
function gapAt(seed: number, x: number, z: number): number {
  const chance = 0.6 * smoothly(seed + 1, x / 900_000, z / 900_000) + 0.4 * smoothly(seed + 2, x / 250_000, z / 250_000)
  const home = (HOME_ENDS_M - Math.hypot(x, z)) / (HOME_ENDS_M - HOME_M)
  const thickness = Math.max(0, Math.min(1, Math.max(home, (chance - 0.3) / 0.4)))
  return OPEN_GAP_M * (THICK_GAP_M / OPEN_GAP_M) ** thickness
}

/**
 * How likely each class of asteroid is around a place. Every class has regions of its own, where it is several times as common as
 * elsewhere. Around the start there is some of everything.
 */
export function chancesAt(seed: number, { x, z }: Pick<Vec3, 'x' | 'z'>): Chances {
  const away = Math.max(0, Math.min(1, (Math.hypot(x, z) - HOME_M) / (HOME_ENDS_M - HOME_M)))
  const chance = (of: AsteroidClass, i: number) => {
    const leaning = smoothly(seed + 11 + i, x / REGION_M, z / REGION_M) - 0.5
    return USUAL_CHANCES[of] * Math.exp(LEANING * away * leaning)
  }
  return Object.fromEntries(ASTEROID_CLASSES.map((of, i) => [of, chance(of, i)])) as Record<AsteroidClass, number>
}

/** How many of the usual rocks there are in a cell. */
const usualCount = (gapM: number): number => (CELL_M ** 2 * TALL_M) / (gapM ** 2 * Math.min(gapM, TALL_M))

function createCell(seed: number, x: number, z: number): Asteroid[] {
  const rng = createRng(scramble(seed, x, z))
  const chances = chancesAt(seed, { x: (x + 0.5) * CELL_M, z: (z + 0.5) * CELL_M })
  const gapM = gapAt(seed, (x + 0.5) * CELL_M, (z + 0.5) * CELL_M)
  const usual = usualCount(gapM)
  const count = Math.floor(usual) + (rng.next() < usual % 1 ? 1 : 0)
  const rocks: Asteroid[] = []
  for (let attempt = 0; attempt < 400 && rocks.length < count; attempt++) {
    const radiusM = SMALLEST_M * (1 - rng.next() * (1 - (SMALLEST_M / LARGEST_ROCK_M) ** STEEPNESS)) ** (-1 / STEEPNESS)
    // Rocks never reach into the next cell, so whatever a line touches is in one of the cells it goes through.
    const room = CELL_M - 2 * LARGEST_SURFACE * radiusM
    const position = {
      x: x * CELL_M + LARGEST_SURFACE * radiusM + rng.next() * room,
      y: (rng.next() - 0.5) * TALL_M,
      z: z * CELL_M + LARGEST_SURFACE * radiusM + rng.next() * room,
    }
    if (rocks.some((rock) => distance(rock.position, position) < LEAST_GAP * gapM)) continue
    const index = rocks.length
    // What it is made of has a seed of its own, because players are sent the one for its shape.
    const inside = createRng(scramble(seed, x, z, index, 77))
    const of = randomClass(chances, inside)
    rocks.push(createAsteroid(x, z, index, position, radiusM, of, randomMix(of, inside)))
  }
  // They come last, so that the usual ones are where they were before there were any others.
  addMore(seed, x, z, rocks)
  return rocks
}

function createAsteroid(
  x: number,
  z: number,
  index: number,
  position: Vec3,
  radiusM: number,
  of: AsteroidClass,
  mix: Mix,
): Asteroid {
  const massKg = ((4 / 3) * Math.PI * radiusM ** 3) / spaceM3PerKg(mix)
  const reserveKg = Math.min(WITHIN_REACH * massKg, SMALLEST_RESERVE_KG * (radiusM / SMALLEST_M) ** RESERVE_GROWS)
  return {
    ...{ id: `${keyOf(x, z)},${index}`, position, radiusM, seed: scramble(x, z, index, 5) >>> 1, class: of },
    ...{ massKg, fresh: mix, mix, takenKg: 0, reserveKg },
  }
}

/** Adds the rocks that make this place differ from others. Everything goes by the exact place of each, not by the cell. */
function addMore(seed: number, x: number, z: number, rocks: Asteroid[]): void {
  const rng = createRng(scramble(seed, x, z, 901))
  // As many as there could be at the very most. Then each is there with the chance that its place gives it.
  const most = MOST_MORE * usualCount(THICK_GAP_M)
  const tries = Math.floor(most) + (rng.next() < most % 1 ? 1 : 0)
  for (let i = 0; i < tries; i++) {
    const at = { x: (x + rng.next()) * CELL_M, y: (rng.next() - 0.5) * TALL_M, z: (z + rng.next()) * CELL_M }
    const isThere = rng.next() * most
    const [size, inside] = [rng.normal(), rng.next()]
    const { more, typicalRadiusM, richness } = areaAt(seed, at)
    if (isThere >= more * usualCount(THICK_GAP_M) || isThere >= more * usualCount(gapAt(seed, at.x, at.z))) continue
    const radiusM = Math.max(SMALLEST_M, Math.min(LARGEST_RADIUS_M, typicalRadiusM * Math.exp(SIZES_DIFFER * size)))
    const clearM = LARGEST_SURFACE * radiusM + ROOM_M / 2
    const isInCell = [at.x - x * CELL_M, at.z - z * CELL_M].every((off) => off > clearM && off < CELL_M - clearM)
    const room = ({ position, radiusM: otherM }: Asteroid) =>
      distance(position, at) - LARGEST_SURFACE * (radiusM + otherM)
    if (!isInCell || rocks.some((rock) => room(rock) < ROOM_M)) continue
    const makes = createRng(Math.floor(inside * 2 ** 32))
    const lead = (which: number) =>
      Math.exp(LEADS.leaning * (heightAt(seed + 1000 + 13 * which, LEADS, at.x, at.z) - 0.5))
    const usual = chancesAt(seed, at)
    const chances = Object.fromEntries(ASTEROID_CLASSES.map((each, k) => [each, usual[each] * lead(k)])) as Chances
    const of = randomClass(chances, makes)
    const mix = localMix(of, makes, (mineral) => lead(10 + MINERALS.indexOf(mineral)), richness)
    rocks.push(createAsteroid(x, z, rocks.length, at, radiusM, of, mix))
  }
}

export class OpenBelt implements RockField {
  readonly seed: number
  private readonly cells = new Map<string, Asteroid[]>()
  /** What was taken from every rock that somebody mined, in kilograms. */
  private readonly taken: Map<string, number>
  /** The cells that ships were in when the belt was last loaded. */
  private around = ''
  private readonly distantCells = new Map<string, DistantCell>()
  /** Distant cells that somebody looked for and that are still to be made, with the smallest rock that is needed. */
  private readonly waiting = new Map<string, { x: number; z: number; leastM: number }>()
  private ticks = 0

  constructor(seed: number, mined: Readonly<Record<string, number>> = {}) {
    this.seed = seed
    this.taken = new Map(Object.entries(mined))
  }

  *[Symbol.iterator](): Iterator<Asteroid> {
    for (const cell of this.cells.values()) yield* cell
  }

  get(id: string): Asteroid | undefined {
    return this.cells.get(id.slice(0, id.lastIndexOf(',')))?.find((rock) => rock.id === id)
  }

  /** A rock by its name, wherever it is. One that isn't loaded is made for the occasion. */
  find(id: string): Asteroid | undefined {
    const place = id.split(',').map(Number)
    if (place.length !== 3 || !place.every(Number.isSafeInteger)) return undefined
    const [x, z, index] = place
    return (this.cells.get(keyOf(x, z)) ?? this.load(x, z)).find((rock) => rock.id === `${keyOf(x, z)},${index}`)
  }

  /** Loads what is near these places, and lets go of what is far from all of them. */
  loadAround(places: readonly Vec3[]): void {
    const middles = places.map(({ x, z }): [number, number] => [cellOf(x), cellOf(z)])
    const around = middles.join(' ')
    if (around === this.around) return
    this.around = around
    for (const key of this.cells.keys()) {
      const [x, z] = key.split(',').map(Number)
      if (!middles.some((middle) => Math.hypot(x - middle[0], z - middle[1]) <= KEEPS_CELLS)) this.cells.delete(key)
    }
    for (const [middleX, middleZ] of middles)
      for (const [dx, dz] of NEARBY) {
        const [x, z] = [middleX + dx, middleZ + dz]
        const key = keyOf(x, z)
        if (!this.cells.has(key)) this.cells.set(key, this.load(x, z))
      }
  }

  /**
   * The rocks further than LOADED_WITHIN_M from a place that are large enough to be found from there: `leastM` gives the smallest
   * radius for a distance. What isn't loaded yet will be soon, if somebody keeps asking. A slice leaves out all other directions.
   */
  distant(
    place: Vec3,
    leastM: (rangeM: number) => number,
    withinM: number,
    slice: Slice = { from: 0, to: 1 },
  ): Asteroid[] {
    const found: Asteroid[] = []
    const [middle, half] = [(slice.from + slice.to) / 2, (slice.to - slice.from) / 2 + CELL_TURNS]
    const isInSlice = (rock: Rock) => {
      const turn = turnTo(rock.position.x - place.x, rock.position.z - place.z)
      return turn >= slice.from && turn < slice.to
    }
    const [middleX, middleZ] = [cellOf(place.x), cellOf(place.z)]
    for (const { x: dx, z: dz, cells, turn } of cellsOutTo(withinM / CELL_M + Math.SQRT2)) {
      // Nothing in the cell can be nearer than this, wherever in the middle one the place is.
      const nearestM = (cells - Math.SQRT2) * CELL_M
      if (nearestM > withinM) break
      if ((cells + Math.SQRT2) * CELL_M < LOADED_WITHIN_M) continue
      if (Math.abs(((turn - middle + 1.5) % 1) - 0.5) > half) continue
      const [x, z] = [middleX + dx, middleZ + dz]
      for (const rock of this.largeOnes(x, z, leastM(Math.max(LOADED_WITHIN_M, nearestM)))) {
        const range = distance(rock.position, place)
        if (range > LOADED_WITHIN_M && range <= withinM && rock.radiusM >= leastM(range) && isInSlice(rock))
          found.push(rock)
      }
    }
    return found
  }

  /** The rocks of a cell that are at least this large, as far as they are there. */
  private largeOnes(x: number, z: number, leastM: number): readonly Asteroid[] {
    const key = keyOf(x, z)
    const loaded = this.cells.get(key)
    if (loaded) return loaded
    const cell = this.distantCells.get(key)
    if (cell) cell.usedAt = this.ticks
    if ((!cell || cell.leastM > leastM) && this.waiting.size < MOST_WAITING) {
      const finerM = FINER ** Math.floor(Math.log(leastM) / Math.log(FINER))
      this.waiting.set(key, { x, z, leastM: Math.min(finerM, this.waiting.get(key)?.leastM ?? Infinity) })
    }
    return cell?.rocks ?? []
  }

  /** Makes some of the distant cells that somebody looked for. Call this once every tick. */
  loadDistant(): void {
    this.ticks++
    let left = DISTANT_CELLS_PER_TICK
    for (const [key, { x, z, leastM }] of this.waiting) {
      if (left-- === 0) break
      this.waiting.delete(key)
      const rocks = this.create(x, z).filter(({ radiusM }) => radiusM >= leastM)
      this.distantCells.set(key, { leastM, rocks, usedAt: this.ticks })
    }
    if (this.ticks % DISTANT_LASTS_TICKS !== 0) return
    for (const [key, { usedAt }] of this.distantCells)
      if (this.ticks - usedAt > DISTANT_LASTS_TICKS) this.distantCells.delete(key)
  }

  /** The rocks of a cell. One that somebody mined while the belt was still taller stays, because they may have a station there. */
  private create(x: number, z: number): Asteroid[] {
    return createCell(this.seed, x, z).filter((rock) => !isOutsideBelt(rock) || this.taken.has(rock.id))
  }

  private load(x: number, z: number): Asteroid[] {
    const rocks = this.create(x, z)
    for (const rock of rocks) take(rock, this.taken.get(rock.id) ?? 0)
    return rocks
  }

  along(from: Vec3, to: Vec3): Asteroid[] {
    const found: Asteroid[] = []
    let [x, z] = [cellOf(from.x), cellOf(from.z)]
    const [lastX, lastZ] = [cellOf(to.x), cellOf(to.z)]
    const [dx, dz] = [to.x - from.x, to.z - from.z]
    const [stepX, stepZ] = [Math.sign(dx), Math.sign(dz)]
    /** How far along the line, as a share of it, the next cell starts in each direction. */
    let nextX = stepX === 0 ? Infinity : ((x + (stepX > 0 ? 1 : 0)) * CELL_M - from.x) / dx
    let nextZ = stepZ === 0 ? Infinity : ((z + (stepZ > 0 ? 1 : 0)) * CELL_M - from.z) / dz
    for (let left = Math.abs(lastX - x) + Math.abs(lastZ - z); left >= 0; left--) {
      for (const rock of this.cells.get(keyOf(x, z)) ?? []) found.push(rock)
      if (nextX < nextZ) {
        x += stepX
        nextX += CELL_M / Math.abs(dx)
      } else {
        z += stepZ
        nextZ += CELL_M / Math.abs(dz)
      }
    }
    return found
  }

  near({ x, z }: Vec3, withinM: number): Asteroid[] {
    const found: Asteroid[] = []
    for (let i = cellOf(x - withinM); i <= cellOf(x + withinM); i++)
      for (let j = cellOf(z - withinM); j <= cellOf(z + withinM); j++)
        for (const rock of this.cells.get(keyOf(i, j)) ?? []) found.push(rock)
    return found
  }

  /** Takes ore off a rock, and gives back what it is made of. The next lot will be a little poorer. */
  mine(rock: Asteroid, kg: number): Mix {
    const halfway = yieldAfter(rock.fresh, rock.takenKg + kg / 2, rock.reserveKg)
    take(rock, rock.takenKg + kg)
    this.taken.set(rock.id, rock.takenKg)
    return halfway
  }

  /** Everything about the belt that doesn't follow from its seed: what was taken from each rock. */
  mined(): Record<string, number> {
    return Object.fromEntries(this.taken)
  }
}

function take(rock: Asteroid, inAllKg: number): void {
  rock.takenKg = inAllKg
  rock.mix = yieldAfter(rock.fresh, inAllKg, rock.reserveKg)
}
