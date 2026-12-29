import type { Vec3 } from './vec3.ts'

/** Random numbers that repeat exactly for the same seed, so a match can be replayed and tested. */
export interface Rng {
  /** 0 up to, but not including, 1. */
  next(): number
  range(low: number, high: number): number
  /** A whole number from 0 to count - 1. */
  index(count: number): number
  /** Bell curve: mean 0, spread (standard deviation) 1. */
  normal(): number
  /** A unit vector pointing anywhere. */
  direction(): Vec3
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0
  const next = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    range: (low, high) => low + (high - low) * next(),
    index: (count) => Math.floor(next() * count),
    normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
    direction: () => {
      const y = 2 * next() - 1
      const around = 2 * Math.PI * next()
      const r = Math.sqrt(1 - y * y)
      return { x: r * Math.cos(around), y, z: r * Math.sin(around) }
    },
  }
}

/** Puts a list in a random order, in place. */
export function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = rng.index(i + 1)
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}
