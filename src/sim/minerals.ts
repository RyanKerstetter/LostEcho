import type { Rng } from './math/rng.ts'

/** What asteroids are made of, in the order it is listed. 'platinum' stands for the whole platinum group. */
export const MINERALS = [
  'iron',
  'nickel',
  'cobalt',
  'silicon',
  'carbon',
  'magnesium',
  'aluminum',
  'titanium',
  'tungsten',
  'silver',
  'gold',
  'platinum',
  'ice',
  'rock',
] as const
export type Mineral = (typeof MINERALS)[number]

/** The share of each in something, by weight. Together they make 1. */
export type Mix = Readonly<Record<Mineral, number>>

const fill = (of: (mineral: Mineral) => number): Mix =>
  Object.fromEntries(MINERALS.map((mineral) => [mineral, of(mineral)])) as unknown as Mix

/** A mix of only these. */
export const mixOf = (shares: Partial<Mix>): Mix => fill((mineral) => shares[mineral] ?? 0)

export const DENSITY_KG_PER_M3: Mix = {
  iron: 7870,
  nickel: 8900,
  cobalt: 8900,
  silicon: 2330,
  carbon: 2260,
  magnesium: 1740,
  aluminum: 2700,
  titanium: 4510,
  tungsten: 19_250,
  silver: 10_490,
  gold: 19_300,
  platinum: 21_450,
  ice: 920,
  rock: 2800,
}

/** The space that a kilogram of a mix takes up. */
export const spaceM3PerKg = (mix: Mix): number =>
  MINERALS.reduce((sum, mineral) => sum + mix[mineral] / DENSITY_KG_PER_M3[mineral], 0)

/** What two lots are made of once they are thrown together. */
export const blend = (a: Mix, aKg: number, b: Mix, bKg: number): Mix =>
  fill((mineral) => (a[mineral] * aKg + b[mineral] * bKg) / (aKg + bKg))

/** Carbonaceous, silicaceous, metallic and icy. The letters are those that astronomers use, except for the last. */
export const ASTEROID_CLASSES = ['C', 'S', 'M', 'I'] as const
export type AsteroidClass = (typeof ASTEROID_CLASSES)[number]

/** How likely each class is, compared with the others. */
export type Chances = Readonly<Record<AsteroidClass, number>>
export const USUAL_CHANCES: Chances = { C: 0.4, S: 0.3, M: 0.12, I: 0.18 }

/** How much of something there is in an asteroid, in percent. */
type Range = readonly [low: number, high: number]

/**
 * Every asteroid has two resources, and the rest of it is rock: the one that its class is known for, and one of a few others.
 * Two are easy to keep apart in a hold and on the market. `chance` is how likely each of the others is, compared with the rest.
 */
interface Makeup {
  first: readonly [Mineral, Range]
  second: readonly (readonly [Mineral, chance: number, Range])[]
}
const MAKEUP: Record<AsteroidClass, Makeup> = {
  C: {
    first: ['carbon', [28, 45]],
    second: [
      ['ice', 0.3, [14, 27]],
      ['magnesium', 0.25, [10, 25]],
      ['iron', 0.2, [12, 27]],
      ['nickel', 0.15, [2, 6]],
      ['cobalt', 0.1, [0.5, 2]],
    ],
  },
  S: {
    first: ['silicon', [32, 50]],
    second: [
      ['magnesium', 0.3, [14, 30]],
      ['aluminum', 0.3, [10, 28]],
      ['iron', 0.2, [15, 31]],
      ['titanium', 0.2, [3, 12]],
    ],
  },
  M: {
    first: ['iron', [56, 76]],
    second: [
      ['nickel', 0.3, [9, 23]],
      ['cobalt', 0.17, [4, 12]],
      ['tungsten', 0.14, [4, 12]],
      ['silver', 0.15, [1.5, 6]],
      ['gold', 0.13, [0.15, 1.3]],
      ['platinum', 0.11, [0.12, 1.1]],
    ],
  },
  I: {
    first: ['ice', [62, 84]],
    second: [
      ['carbon', 0.4, [4, 14]],
      ['silicon', 0.3, [4, 14]],
      ['magnesium', 0.3, [3, 12]],
    ],
  },
}
export const RESOURCES_EACH = 2

export function randomClass(chances: Chances, rng: Rng): AsteroidClass {
  let pick = rng.next() * ASTEROID_CLASSES.reduce((sum, each) => sum + chances[each], 0)
  return ASTEROID_CLASSES.find((each) => (pick -= chances[each]) < 0) ?? 'C'
}

/** The order of the draws matters: with another one, every asteroid of every belt would be made of something else. */
export function randomMix(of: AsteroidClass, rng: Rng): Mix {
  const main = rng.next()
  const second = randomSecond(of, rng)
  return mixAt(of, second, main, rng.next())
}

/**
 * What an asteroid is made of in a place that differs from others. `lead` is how much more common than usual a second resource
 * is there, and `richness` says how much more there is of both, from 0 to 1.
 */
export function localMix(of: AsteroidClass, rng: Rng, lead: (mineral: Mineral) => number, richness: number): Mix {
  const second = randomSecond(of, rng, lead)
  const share = () => 1 - (1 - rng.next()) ** (1 + 2 * richness)
  return mixAt(of, second, share(), share())
}

type Second = Makeup['second'][number]
function randomSecond(of: AsteroidClass, rng: Rng, lead: (mineral: Mineral) => number = () => 1): Second {
  const chances = MAKEUP[of].second.map((each) => [each, each[1] * lead(each[0])] as const)
  let pick = rng.next() * chances.reduce((sum, [, chance]) => sum + chance, 0)
  return (chances.find(([, chance]) => (pick -= chance) < 0) ?? chances[0])[0]
}

/** `main` and `more` say where in their range the two shares are, from 0 to 1. */
function mixAt(of: AsteroidClass, [other, , [least, most]]: Second, main: number, more: number): Mix {
  const [first, [low, high]] = MAKEUP[of].first
  const share = (low + (high - low) * main) / 100
  // Rich ones are rarer than poor ones.
  const rest = (least * (most / least) ** more) / 100
  return mixOf({ [first]: share, [other]: rest, rock: 1 - share - rest })
}

/** What is worth having in a mix, the most first. */
export const resourcesIn = (mix: Mix): Mineral[] =>
  MINERALS.filter((mineral) => mineral !== 'rock' && mix[mineral] > 0).sort((a, b) => mix[b] - mix[a])

/** A mix with only the resources that there is most of. The others count as rock. */
export function onlyResources(mix: Mix, count = RESOURCES_EACH): Mix {
  const kept = resourcesIn(mix).slice(0, count)
  const shares = kept.map((mineral) => [mineral, mix[mineral]] as const)
  return mixOf({ ...Object.fromEntries(shares), rock: 1 - shares.reduce((sum, [, share]) => sum + share, 0) })
}

/**
 * How each mineral runs out. After `lasts` times the reserve of an asteroid has been taken, about a third of it is left. The
 * higher `bend` is, the longer it stays as good as new, and the quicker it is gone after that. The rock never ends.
 */
const RUNS_OUT: Record<Exclude<Mineral, 'rock'>, { lasts: number; bend: number }> = {
  gold: { lasts: 0.3, bend: 1 },
  platinum: { lasts: 0.3, bend: 1 },
  silver: { lasts: 0.36, bend: 1 },
  tungsten: { lasts: 0.45, bend: 1 },
  cobalt: { lasts: 0.6, bend: 1 },
  titanium: { lasts: 0.7, bend: 1.1 },
  nickel: { lasts: 0.9, bend: 1.2 },
  aluminum: { lasts: 1, bend: 1.2 },
  magnesium: { lasts: 1.1, bend: 1.2 },
  carbon: { lasts: 1.3, bend: 1.3 },
  silicon: { lasts: 1.4, bend: 1.3 },
  iron: { lasts: 1.5, bend: 1.3 },
  ice: { lasts: 3.5, bend: 2 },
}

/** What comes off an asteroid after so much has been taken from it. Whatever has run out is made up for by rock. */
export function yieldAfter(fresh: Mix, takenKg: number, reserveKg: number): Mix {
  if (takenKg <= 0) return fresh
  let others = 0
  const now = fill((mineral) => {
    if (mineral === 'rock') return 0
    const { lasts, bend } = RUNS_OUT[mineral]
    const share = fresh[mineral] * Math.exp(-((takenKg / (reserveKg * lasts)) ** bend))
    others += share
    return share
  })
  return { ...now, rock: 1 - others }
}
