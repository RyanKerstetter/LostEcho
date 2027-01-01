import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createRng } from '../../src/sim/math/rng.ts'
import {
  type AsteroidClass,
  ASTEROID_CLASSES,
  blend,
  type Mineral,
  MINERALS,
  type Mix,
  mixOf,
  randomClass,
  randomMix,
  resourcesIn,
  USUAL_CHANCES,
  yieldAfter,
} from '../../src/sim/minerals.ts'

const total = (mix: Mix) => MINERALS.reduce((sum, mineral) => sum + mix[mineral], 0)
const many = (of: AsteroidClass, count = 400): Mix[] => {
  const rng = createRng(5)
  return Array.from({ length: count }, () => randomMix(of, rng))
}
const average = (mixes: Mix[], mineral: Mineral) => mixes.reduce((sum, mix) => sum + mix[mineral], 0) / mixes.length

describe('the classes of asteroids', () => {
  it('each have one resource that all of them have, and one more, in rock', () => {
    const first = { C: 'carbon', S: 'silicon', M: 'iron', I: 'ice' }
    for (const of of ASTEROID_CLASSES)
      for (const mix of many(of)) {
        assert.ok(Math.abs(total(mix) - 1) < 1e-9)
        assert.ok(MINERALS.every((mineral) => mix[mineral] >= 0))
        assert.ok(mix.rock > 0)
        const has = resourcesIn(mix)
        assert.equal(has.length, 2, has.join(' '))
        assert.equal(has[0], first[of], 'there is most of that')
      }
    assert.ok(many('I').every((mix) => mix.ice > 0.5))
  })

  it('have everything between them', () => {
    const found = new Set(ASTEROID_CLASSES.flatMap((of) => many(of).flatMap(resourcesIn)))
    assert.deepEqual([...found].sort(), MINERALS.filter((mineral) => mineral !== 'rock').sort())
  })

  it('have precious metals only in the metallic ones, and only some of those are rich', () => {
    const precious: Mineral[] = ['gold', 'silver', 'platinum', 'tungsten']
    for (const poor of ['C', 'S', 'I'] as const)
      assert.ok(many(poor).every((mix) => precious.every((mineral) => mix[mineral] === 0)))
    const gold = many('M').flatMap((mix) => (mix.gold > 0 ? [mix.gold] : []))
    assert.ok(gold.length > 20 && gold.length < 100, `${gold.length} of 400 have gold`)
    assert.ok(Math.max(...gold) > 4 * Math.min(...gold))
    assert.ok(Math.min(...gold) >= 0.001, 'enough to be worth showing')
    assert.ok(average(many('M'), 'gold') < average(many('M'), 'silver'))
  })

  it('come up as often as their chances say', () => {
    const rng = createRng(2)
    const picked = Array.from({ length: 4000 }, () => randomClass({ C: 1, S: 2, M: 0, I: 1 }, rng))
    const share = (of: AsteroidClass) => picked.filter((each) => each === of).length / picked.length
    assert.ok(Math.abs(share('S') - 0.5) < 0.04)
    assert.equal(share('M'), 0)
    assert.ok(USUAL_CHANCES.M < USUAL_CHANCES.S && USUAL_CHANCES.I > 0.1)
  })
})

describe('what an asteroid still yields', () => {
  const RESERVE = 100_000
  const mix = mixOf({ iron: 0.4, gold: 0.001, silver: 0.002, ice: 0.2, rock: 0.397 })
  const left = (mineral: Mineral, takenKg: number) => yieldAfter(mix, takenKg, RESERVE)[mineral] / mix[mineral]

  it('turns into more and more rock', () => {
    assert.deepEqual(yieldAfter(mix, 0, RESERVE), mix)
    let before = mix.rock
    for (const takenKg of [2e4, 1e5, 3e5, 1e6]) {
      const now = yieldAfter(mix, takenKg, RESERVE)
      assert.ok(Math.abs(total(now) - 1) < 1e-9)
      assert.ok(now.rock > before)
      before = now.rock
    }
    assert.ok(before > 0.97)
  })

  it('loses gold and silver first, and ice last', () => {
    assert.ok(left('gold', 50_000) < 0.3)
    assert.ok(left('silver', 50_000) < 0.35)
    assert.ok(left('iron', 50_000) > 0.6)
    assert.ok(left('ice', 50_000) > 0.95)
    assert.ok(left('ice', 200_000) > 2 * left('iron', 200_000))
    assert.ok(left('ice', 600_000) < 0.2)
  })
})

describe('what is worth having in a mix', () => {
  it('is everything but the rock, the most first', () => {
    assert.deepEqual(resourcesIn(mixOf({ gold: 0.01, iron: 0.6, rock: 0.39 })), ['iron', 'gold'])
    assert.deepEqual(resourcesIn(mixOf({ rock: 1 })), [])
  })
})

describe('two lots of ore put together', () => {
  it('have what was in both', () => {
    const both = blend(mixOf({ iron: 1 }), 300, mixOf({ iron: 0.5, gold: 0.5 }), 100)
    assert.deepEqual(both, mixOf({ iron: 0.875, gold: 0.125 }))
  })
})
