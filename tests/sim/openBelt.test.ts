import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { blockingRock, type Rock, rockName, secondsToImpact } from '../../src/sim/belt.ts'
import { Chart } from '../../src/sim/computer/chart.ts'
import { chartRock } from '../../src/sim/fleet.ts'
import { createSandbox } from '../../src/sim/sandbox.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { add, distance, scale, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import {
  type AsteroidClass,
  ASTEROID_CLASSES,
  DENSITY_KG_PER_M3,
  type Mineral,
  MINERALS,
  resourcesIn,
  USUAL_CHANCES,
} from '../../src/sim/minerals.ts'
import { areaAt, type Asteroid, chancesAt, LOADED_WITHIN_M, OpenBelt } from '../../src/sim/openBelt.ts'

const KM = 1000
const beltAt = (seed: number, ...places: Vec3[]): OpenBelt => {
  const belt = new OpenBelt(seed)
  belt.loadAround(places)
  return belt
}
const flat = ({ position: a }: Rock, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z)
/** How far it is from each rock to the next, for those whose neighbours are all there. */
const gaps = (belt: OpenBelt, middle: Vec3, withinM: number): number[] => {
  const all = [...belt]
  return all
    .filter((rock) => flat(rock, middle) < withinM)
    .map((rock) => Math.min(...all.filter((other) => other !== rock).map((b) => distance(rock.position, b.position))))
    .sort((a, b) => a - b)
}
const middleOf = (sorted: number[]) => sorted[sorted.length >> 1]
const byId = (belt: OpenBelt) => new Map([...belt].map((rock) => [rock.id, rock]))

describe('the endless belt', () => {
  it('is the same wherever you come from', () => {
    const straight = beltAt(5, vec3(900 * KM, 0, 0))
    const around = beltAt(5, vec3(0, 0, 0))
    for (const x of [300, 600, 900]) around.loadAround([vec3(x * KM, 0, x === 900 ? 0 : 200 * KM)])
    const [a, b] = [byId(straight), byId(around)]
    assert.ok(a.size > 20)
    for (const [id, rock] of a)
      if (flat(rock, vec3(900 * KM, 0, 0)) < LOADED_WITHIN_M) assert.deepEqual(b.get(id), rock)
    assert.notDeepEqual([...beltAt(6, vec3(0, 0, 0))][0], [...beltAt(5, vec3(0, 0, 0))][0])
  })

  it('has the rocks that players already know where they have always been', () => {
    const belt = beltAt(5, vec3(0, 0, 0))
    const known: [string, Vec3, radiusM: number, rock: number, AsteroidClass][] = [
      ['0,0,4', vec3(7690.444, -13_300.909, 9130.85), 19.704, 0.299, 'S'],
      ['-3,2,1', vec3(-132_213.293, 12_259.584, 103_260.311), 3.451, 0.24, 'I'],
      ['7,-9,3', vec3(373_213.626, -9845.675, -422_557.509), 31.098, 0.498, 'C'],
      ['2,3,0', vec3(138_824.934, 1924.506, 174_281.911), 4.895, 0.173, 'I'],
    ]
    for (const [id, position, radiusM, share, of] of known) {
      const rock = belt.get(id)!
      assert.ok(distance(rock.position, position) < 0.01 && Math.abs(rock.radiusM - radiusM) < 0.001, id)
      assert.ok(Math.abs(rock.mix.rock - share) < 0.001 && rock.class === of, id)
    }
  })

  it('is thick at the start, with about 10 km from most rocks to the next', () => {
    for (const seed of [1, 2, 3, 4]) {
      const near = gaps(beltAt(seed, vec3(0, 0, 0)), vec3(0, 0, 0), 150 * KM)
      assert.ok(near.length > 60, `${near.length} rocks`)
      const typical = middleOf(near)
      assert.ok(typical > 6 * KM && typical < 20 * KM, `${typical} m apart`)
    }
  })

  it('is thick in some places and thin in others, where rocks are hundreds of kilometres apart', () => {
    const counts: number[] = []
    let widest = 0
    for (let i = 0; i < 40; i++) {
      const place = vec3(i * 1700 * KM, 0, 20_000 * KM)
      const belt = beltAt(3, place)
      counts.push([...belt].filter((rock) => flat(rock, place) < 250 * KM).length)
      widest = Math.max(widest, ...gaps(belt, place, 250 * KM))
    }
    counts.sort((a, b) => a - b)
    assert.ok(counts[4] < 12, `few rocks in the open: ${counts[4]}`)
    assert.ok(counts[35] > 200, `many in the thick of it: ${counts[35]}`)
    assert.ok(widest > 150 * KM, `${widest} m`)
  })

  it('has rocks of every size, most of them small', () => {
    const radii = [...beltAt(2, vec3(0, 0, 0))].map(({ radiusM }) => radiusM)
    const share = (low: number, high: number) => radii.filter((r) => r >= low && r < high).length / radii.length
    assert.ok(Math.min(...radii) >= 2 && Math.max(...radii) <= 2200)
    assert.ok(share(2, 8) > 0.35, 'some that a few loads use up')
    assert.ok(share(8, 100) > 0.2)
    assert.ok(share(300, 2200) > 0.03, 'some to hide behind')
  })

  it('has everything within 600 km of every ship, and lets go of what is far from all of them', () => {
    const [here, there] = [vec3(0, 0, 0), vec3(3000 * KM, 0, 400 * KM)]
    const both = beltAt(4, here, there)
    for (const place of [here, there]) {
      // From somewhere else, everything around that place is there too.
      const other = beltAt(4, vec3(place.x + 600 * KM, 0, place.z), vec3(place.x - 600 * KM, 0, place.z), place)
      const near = [...other].filter((rock) => flat(rock, place) < LOADED_WITHIN_M)
      assert.ok(LOADED_WITHIN_M >= 500 * KM && near.length > 0)
      const ids = byId(both)
      assert.ok(near.every(({ id }) => ids.has(id)))
    }
    both.loadAround([there])
    assert.ok([...both].every((rock) => flat(rock, there) < 900 * KM))
    assert.equal(both.get([...beltAt(4, here)][0].id), undefined)
  })

  it('works just as well at the far end of the real belt', () => {
    const far = vec3(-4.5e11, 0, 3e11)
    let rocks = 0
    for (let i = 0; i < 12; i++) rocks += [...beltAt(1, vec3(far.x + i * 1500 * KM, 0, far.z))].length
    assert.ok(rocks > 200)
    const [rock] = beltAt(1, far)
    assert.ok(rock === undefined || flat(rock, far) < 900 * KM)
  })
})

describe('what the belt is like from place to place', () => {
  const start = vec3(0, 0, 0)
  const seeds = [1, 2, 3, 4, 5, 6]
  /** Places all over the thick of the belt round the start. */
  const places = (everyM: number, withinM: number): Vec3[] => {
    const found: Vec3[] = []
    for (let x = -withinM; x <= withinM; x += everyM)
      for (let z = -withinM; z <= withinM; z += everyM) if (Math.hypot(x, z) <= withinM) found.push(vec3(x, 0, z))
    return found
  }
  const around = (rocks: Asteroid[], place: Vec3, fromM: number, toM: number) =>
    rocks.filter((rock) => flat(rock, place) >= fromM && flat(rock, place) < toM)
  const typical = (rocks: Asteroid[]) => middleOf(rocks.map(({ radiusM }) => radiusM).sort((a, b) => a - b))

  it('changes smoothly: nowhere is there an edge where it suddenly becomes different', () => {
    for (const seed of seeds)
      for (let i = 0; i < 4000; i++) {
        const at = (x: number) => areaAt(seed, vec3(x, 0, 0.37 * x - 90 * KM))
        const [here, next] = [at((i - 2000) * 200), at((i - 1999) * 200)]
        assert.ok(Math.abs(Math.log(next.typicalRadiusM / here.typicalRadiusM)) < 0.05)
        assert.ok(Math.abs(next.more - here.more) < 0.05 * (0.05 + here.more), `${here.more} and ${next.more}`)
        assert.ok(Math.abs(next.richness - here.richness) < 0.03)
      }
  })

  it('has places with large rocks and places with small ones, and crowded places of both sorts within reach', () => {
    const within = places(15 * KM, 300 * KM)
    const shares: number[] = []
    let both = 0
    for (let seed = 1; seed <= 60; seed++) {
      const crowded = within.map((place) => areaAt(seed, place)).filter(({ more }) => more > 1.5)
      shares.push(crowded.length / within.length)
      const sizes = crowded.map(({ typicalRadiusM }) => typicalRadiusM)
      if (Math.min(...sizes) < 30 && Math.max(...sizes) > 150) both++
    }
    shares.sort((a, b) => a - b)
    // Chance decides, so there may be a belt or two without.
    assert.ok(both >= 55, `${both} of 60 belts have both`)
    assert.ok(
      shares[5] > 0.05 && middleOf(shares) > 0.1 && middleOf(shares) < 0.3 && shares[59] < 0.5,
      shares.join(' '),
    )
  })

  it('shows in the rocks that are there', () => {
    const [large, small]: Asteroid[][] = [[], []]
    let [more, fewer] = [0, 0]
    for (const seed of seeds) {
      const all = [...beltAt(seed, start)]
      const here = places(30 * KM, 300 * KM).map((place) => ({
        ...areaAt(seed, place),
        rocks: around(all, place, 0, 15 * KM),
      }))
      const crowded = here.filter((area) => area.more > 1.5)
      small.push(...crowded.filter((area) => area.typicalRadiusM < 40).flatMap(({ rocks }) => rocks))
      large.push(...crowded.filter((area) => area.typicalRadiusM > 120).flatMap(({ rocks }) => rocks))
      here.sort((a, b) => a.more - b.more)
      const third = Math.floor(here.length / 3)
      for (const { rocks } of here.slice(0, third)) fewer += rocks.length
      for (const { rocks } of here.slice(-third)) more += rocks.length
    }
    const sizes = `${typical(small)} m where they are small, ${typical(large)} m where they are large`
    assert.ok(typical(large) > 4 * typical(small), sizes)
    assert.ok(more > 3 * fewer, `${fewer} where they are few, ${more} where they are many`)
  })

  it('thins out gradually around the most crowded places, which are no clumps with an end', () => {
    let rings = [0, 0, 0, 0]
    for (const seed of seeds) {
      const all = [...beltAt(seed, start)].filter((rock) => flat(rock, start) < 260 * KM)
      const counted = places(8 * KM, 200 * KM).map((place) => ({
        place,
        count: around(all, place, 0, 12 * KM).length,
      }))
      const { place } = counted.reduce((best, each) => (each.count > best.count ? each : best))
      rings = rings.map((sum, i) => {
        const [fromM, toM] = [i * 12 * KM, (i + 1) * 12 * KM]
        // For each square of 10 km.
        return sum + around(all, place, fromM, toM).length / ((Math.PI * (toM ** 2 - fromM ** 2)) / 1e8)
      })
    }
    const text = rings.map((count) => count.toFixed(1)).join(', ')
    assert.ok(rings[1] > 0.45 * rings[0] && rings[2] > 0.4 * rings[1] && rings[3] < rings[0] / 2, text)
  })

  it('makes neighbours alike where there are many: in size, and in what they are made of', () => {
    let [near, far, sameNear, sameFar, count] = [0, 0, 0, 0, 0]
    for (const seed of seeds) {
      const all = [...beltAt(seed, start)].filter(
        (rock) => flat(rock, start) < 400 * KM && areaAt(seed, rock.position).more > 1.5,
      )
      const unlike = (a: Asteroid, b: Asteroid) => Math.abs(Math.log(a.radiusM / b.radiusM))
      all.forEach((rock, i) => {
        const next = all.reduce(
          (best, other) =>
            other !== rock &&
            (best === rock || distance(other.position, rock.position) < distance(best.position, rock.position))
              ? other
              : best,
          rock,
        )
        const other = all[(i + (all.length >> 1)) % all.length]
        near += unlike(rock, next)
        far += unlike(rock, other)
        if (rock.class === next.class) sameNear++
        if (rock.class === other.class) sameFar++
        count++
      })
    }
    // The usual rocks are there as well, and those are of any size.
    assert.ok(near < 0.88 * far, `${near / count} and ${far / count}`)
    assert.ok(sameNear > 1.25 * sameFar, `${sameNear} and ${sameFar} of ${count}`)
  })

  it('has richer ore where there are more rocks', () => {
    let [poor, rich] = [[] as number[], [] as number[]]
    for (const seed of seeds)
      for (const rock of beltAt(seed, start)) {
        if (rock.class !== 'C' && rock.class !== 'S') continue
        const { richness } = areaAt(seed, rock.position)
        const share = rock.fresh[resourcesIn(rock.fresh)[0]]
        if (richness < 0.3) poor.push(share)
        if (richness > 0.7) rich.push(share)
      }
    poor = poor.sort((a, b) => a - b)
    rich = rich.sort((a, b) => a - b)
    assert.ok(rich.length > 100 && poor.length > 100)
    assert.ok(middleOf(rich) > 1.04 * middleOf(poor), `${middleOf(poor)} and ${middleOf(rich)}`)
  })

  it('leaves room to fly between the rocks, and to start', () => {
    for (const seed of [1, 2, 3]) {
      const belt = beltAt(seed, start)
      for (const place of places(5 * KM, 20 * KM)) assert.equal(areaAt(seed, place).more, 0)
      for (const rock of belt) {
        for (const other of belt.near(rock.position, 7 * KM)) {
          const room = distance(rock.position, other.position) - 1.4 * (rock.radiusM + other.radiusM)
          assert.ok(rock === other || room > 300, `${rock.id} and ${other.id}: ${room} m`)
        }
      }
    }
  })

  it('has next to nothing more where the belt is thin', () => {
    const counts: number[] = []
    for (let i = 0; i < 40; i++) {
      const place = vec3(i * 1700 * KM, 0, 20_000 * KM)
      counts.push(around([...beltAt(3, place)], place, 0, 250 * KM).length)
    }
    counts.sort((a, b) => a - b)
    assert.ok(counts[4] < 12 && counts[36] > 300, counts.join(' '))
  })
})

describe('finding rocks by where they are', () => {
  const belt = beltAt(7, vec3(0, 0, 0))
  const all = [...belt]
  const rng = createRng(3)
  const place = (): Vec3 => vec3(rng.range(-300, 300) * KM, rng.range(-25, 25) * KM, rng.range(-300, 300) * KM)

  it('misses none that a line could touch', () => {
    let hits = 0
    for (let i = 0; i < 400; i++) {
      const from = place()
      // Past the edge of a rock, or right through it.
      const big = all[rng.index(all.length)]
      const through = add(big.position, scale(rng.direction(), big.radiusM * rng.range(0, 1.6)))
      const to = add(through, scale(add(through, scale(from, -1)), rng.range(0, 0.4)))
      const expected = blockingRock(all, from, to)
      if (expected) hits++
      assert.equal(blockingRock(belt, from, to) !== null, expected !== null)
    }
    assert.ok(hits > 100)
  })

  it('misses none that are near', () => {
    for (let i = 0; i < 100; i++) {
      const [at, within] = [place(), rng.range(1, 90) * KM]
      const found = new Set(belt.near(at, within))
      for (const rock of all) if (distance(rock.position, at) < within) assert.ok(found.has(rock))
    }
  })

  it('knows when something in flight will hit one', () => {
    const [big] = all.filter(({ radiusM }) => radiusM > 500)
    const from = add(big.position, vec3(9 * KM, 0, 0))
    const seconds = secondsToImpact(belt, from, vec3(-1000, 0, 0), 60)
    assert.ok(seconds !== null && seconds > 5 && seconds < 9)
    assert.equal(seconds, secondsToImpact(all, from, vec3(-1000, 0, 0), 60))
    assert.equal(secondsToImpact(belt, from, vec3(1000, 0, 0), 5), null)
  })
})

describe('what a rock is made of', () => {
  const all = [...beltAt(8, vec3(0, 0, 0))]

  it('adds up to all of it, and gives it its weight', () => {
    for (const { mix, radiusM, massKg } of all) {
      const total = MINERALS.reduce((sum, mineral) => sum + mix[mineral], 0)
      assert.ok(Math.abs(total - 1) < 1e-9)
      assert.ok(MINERALS.every((mineral) => mix[mineral] >= 0))
      const density = massKg / ((4 / 3) * Math.PI * radiusM ** 3)
      assert.ok(density > DENSITY_KG_PER_M3.ice && density < DENSITY_KG_PER_M3.nickel, `${density}`)
    }
  })

  it('differs from class to class: some are nearly all metal, some mostly ice, most of them stone', () => {
    const share = (of: (rock: Asteroid) => boolean) => all.filter(of).length / all.length
    assert.ok(share(({ mix }) => mix.iron > 0.5) > 0.05)
    assert.ok(share(({ mix }) => mix.ice > 0.5) > 0.05)
    assert.ok(share(({ mix }) => mix.iron < 0.5 && mix.ice < 0.5) > 0.5)
    for (const { class: of, mix } of all) assert.equal(of === 'I', mix.ice > 0.5)
  })

  it('has some of every class near the start, whichever belt it is', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const near = [...beltAt(seed, vec3(0, 0, 0))].filter((rock) => flat(rock, vec3(0, 0, 0)) < 150 * KM)
      for (const of of ASTEROID_CLASSES)
        assert.ok(near.filter((rock) => rock.class === of).length >= 3, `${seed} ${of}`)
    }
  })

  it('depends on the region: each class has places where it is far more common than elsewhere', () => {
    const lead = { C: 0, S: 0, M: 0, I: 0 }
    for (let x = -20; x <= 20; x++)
      for (let z = -20; z <= 20; z++) {
        const chances = chancesAt(8, vec3(x * 300 * KM, 0, z * 300 * KM))
        const total = ASTEROID_CLASSES.reduce((sum, of) => sum + chances[of], 0)
        for (const of of ASTEROID_CLASSES) lead[of] = Math.max(lead[of], chances[of] / total)
      }
    assert.ok(lead.C > 0.75 && lead.S > 0.7 && lead.M > 0.45 && lead.I > 0.55, JSON.stringify(lead))
    const near = chancesAt(8, vec3(3 * KM, 0, 5 * KM))
    assert.deepEqual(near, USUAL_CHANCES)
  })
})

describe('the height of the belt', () => {
  it('is 15 km above and below the middle, near and far', () => {
    const belt = beltAt(4, vec3(0, 0, 0), vec3(3000 * KM, 0, 0))
    const heights = [...belt].map(({ position }) => position.y)
    assert.ok(heights.every((y) => Math.abs(y) <= 15 * KM))
    assert.ok(Math.min(...heights) < -14 * KM && Math.max(...heights) > 14 * KM)
  })

  it('leaves every rock in it with the name that it always had', () => {
    const belt = beltAt(9, vec3(0, 0, 0))
    // From before there were none higher up. The names are places in a list that had those as well.
    for (const rock of belt) assert.deepEqual(belt.find(rock.id), rock)
    const cells = new Map<string, number[]>()
    for (const { id } of belt) {
      const [cell, index] = [id.slice(0, id.lastIndexOf(',')), Number(id.slice(id.lastIndexOf(',') + 1))]
      cells.set(cell, [...(cells.get(cell) ?? []), index])
    }
    assert.ok(
      [...cells.values()].some((all) => Math.max(...all) >= all.length),
      'some numbers are left out',
    )
  })
})

describe('a rock that was mined when the belt was still taller', () => {
  it('stays, and stays on the chart, while others up there are gone', () => {
    const [mined, other] = ['-2,0,3', '-2,0,14']
    const world = createSandbox(9, { [mined]: 5000 })
    const belt = world.rocks as OpenBelt
    belt.loadAround([vec3(0, 0, 0)])
    const { position, radiusM, seed } = belt.get(mined)!
    assert.ok(position.y < -20 * KM)
    assert.equal(belt.get(other), undefined)
    const chart = new Chart()
    for (const id of [mined, other]) chartRock(world, chart, { id, position, radiusM, seed, survey: null, saved: true })
    assert.deepEqual([chart.has(mined), chart.has(other)], [true, false])
  })
})

describe('rocks far away', () => {
  /** What a radar could find from the start of the belt: the further away, the bigger it has to be. */
  const least = (rangeM: number) => 80 * (rangeM / LOADED_WITHIN_M) ** 2
  const reachM = 2000 * KM
  const farFrom = (belt: OpenBelt, place: Vec3) => belt.distant(place, least, reachM)
  const wait = (belt: OpenBelt, place: Vec3, ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      if (i % 40 === 0) farFrom(belt, place)
      belt.loadDistant()
    }
  }
  const start = vec3(0, 0, 0)

  it('are loaded bit by bit once somebody looks, the nearest first', () => {
    const belt = beltAt(9, start)
    const farthest = () => Math.max(...farFrom(belt, start).map((rock) => flat(rock, start)))
    assert.ok(farthest() < 850 * KM)
    wait(belt, start, 40)
    const before = farthest()
    assert.ok(before > 850 * KM && before < reachM, `${before / KM} km`)
    wait(belt, start, 400)
    assert.ok(farthest() > before + 200 * KM)
  })

  it('are the same as from near by, and none that is large enough is left out', () => {
    const belt = beltAt(9, start)
    wait(belt, start, 400)
    const place = vec3(1200 * KM, 0, 0)
    const there = [...beltAt(9, place)].filter((rock) => {
      const range = distance(rock.position, start)
      return (
        range > LOADED_WITHIN_M && range < 1500 * KM && rock.radiusM >= least(range) && flat(rock, place) < 500 * KM
      )
    })
    const found = new Map(farFrom(belt, start).map((rock) => [rock.id, rock]))
    assert.ok(there.length > 20)
    for (const { id, position, radiusM } of there)
      assert.deepEqual([found.get(id)?.position, found.get(id)?.radiusM], [position, radiusM])
  })

  it('can be asked for in one direction only', () => {
    const belt = beltAt(9, start)
    wait(belt, start, 400)
    const all = farFrom(belt, start).map(({ id }) => id)
    const slices = [0, 1, 2, 3, 4].map((i) => belt.distant(start, least, reachM, { from: i / 5, to: (i + 1) / 5 }))
    for (const slice of slices) assert.ok(slice.length > 0 && slice.length < 0.6 * all.length)
    assert.deepEqual(
      slices
        .flat()
        .map(({ id }) => id)
        .sort(),
      all.sort(),
    )
  })

  it('get smaller ones among them when somebody comes nearer', () => {
    const belt = beltAt(9, start)
    wait(belt, start, 400)
    const nearer = vec3(800 * KM, 0, 0)
    const around = (rock: Rock) => Math.abs(flat(rock, nearer) - 700 * KM) < 50 * KM && rock.position.x > 1200 * KM
    const before = farFrom(belt, start).filter(around).length
    wait(belt, nearer, 400)
    assert.ok(farFrom(belt, nearer).filter(around).length > before)
  })

  it('are let go of when nobody looks any more', () => {
    const belt = beltAt(9, start)
    wait(belt, start, 200)
    const known = farFrom(belt, start).length
    for (let i = 0; i < 3000; i++) belt.loadDistant()
    assert.ok(farFrom(belt, start).length < known)
  })
})

describe('finding a rock by its name', () => {
  it('works wherever it is, and says what is left in it', () => {
    const belt = beltAt(9, vec3(0, 0, 0))
    const [rock] = [...belt]
    belt.mine(rock, 1000)
    assert.deepEqual(belt.find(rock.id), rock)
    belt.loadAround([vec3(9000 * KM, 0, 0)])
    assert.equal(belt.get(rock.id), undefined)
    assert.deepEqual(belt.find(rock.id), rock)
    for (const id of ['', 'other', '1,2', '1,2,999', '0.5,1,1', 'a,b,c']) assert.equal(belt.find(id), undefined, id)
  })
})

describe('mining a rock', () => {
  const metallic = (belt: OpenBelt) => [...belt].find((rock) => rock.class === 'M' && rock.radiusM < 60)!

  it('leaves it as big as it was, but with less and less that is worth having', () => {
    const belt = beltAt(9, vec3(0, 0, 0))
    const rock = metallic(belt)
    const { radiusM, massKg, fresh, reserveKg } = rock
    const first = belt.mine(rock, reserveKg / 2)
    assert.deepEqual([rock.radiusM, rock.massKg, rock.takenKg], [radiusM, massKg, reserveKg / 2])
    const [iron, other] = resourcesIn(fresh)
    const left = (mineral: Mineral) => rock.mix[mineral] / fresh[mineral]
    assert.equal(iron, 'iron')
    assert.ok(left(iron) < 1 && left(iron) > 0.6)
    assert.ok(left(other) < left(iron), 'the rarer one runs out first')
    assert.ok(first[other] > rock.mix[other] && first[other] < fresh[other], 'what came off lies in between')
    belt.mine(rock, 20 * reserveKg)
    assert.ok(rock.mix.rock > 0.99)
    assert.ok(belt.get(rock.id), 'it is still there')
  })

  it('takes longer the bigger the rock is', () => {
    const all = [...beltAt(9, vec3(0, 0, 0))].filter(({ radiusM }) => radiusM > 3).sort((a, b) => a.radiusM - b.radiusM)
    all.forEach((rock, i) => assert.ok(i === 0 || rock.reserveKg >= 0.8 * all[i - 1].reserveKg))
    for (const { reserveKg, massKg } of all) assert.ok(reserveKg > 10_000 && reserveKg <= 0.6 * massKg)
    const big = all.find(({ radiusM }) => radiusM > 100)!
    assert.ok(big.reserveKg > 5e6 && big.reserveKg < 2e7)
  })

  it('is remembered after everyone has been far away, and in a save', () => {
    const belt = beltAt(9, vec3(0, 0, 0))
    const { id } = metallic(belt)
    belt.mine(belt.get(id)!, 40_000)
    belt.mine(belt.get(id)!, 10_000)
    const { mix } = belt.get(id)!
    belt.loadAround([vec3(9000 * KM, 0, 0)])
    assert.equal(belt.get(id), undefined)
    belt.loadAround([vec3(0, 0, 0)])
    assert.deepEqual([belt.get(id)!.takenKg, belt.get(id)!.mix], [50_000, mix])

    const again = new OpenBelt(9, JSON.parse(JSON.stringify(belt.mined())))
    again.loadAround([vec3(0, 0, 0)])
    assert.deepEqual(again.get(id), belt.get(id))
  })
})

describe('the name of a rock', () => {
  it('is short, always the same, and hardly ever that of another', () => {
    const names = [...beltAt(1, vec3(0, 0, 0))].map(({ id }) => rockName(id))
    assert.ok(names.every((name) => /^[A-Z]{2}-\d{3}$/.test(name)))
    assert.ok(new Set(names).size > 0.98 * names.length)
    assert.equal(rockName('3,-4,5'), rockName('3,-4,5'))
  })
})
