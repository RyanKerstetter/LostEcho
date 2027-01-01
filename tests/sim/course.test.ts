import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { changesPerS, type Course, guessesAt, measureCourse, startCourse } from '../../src/sim/computer/course.ts'
import { viewTrack } from '../../src/sim/computer/target.ts'
import { moveOn, type Motion } from '../../src/sim/math/motion.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { distance, vec3, ZERO } from '../../src/sim/math/vec3.ts'
import type { Battlefield } from '../../src/sim/sensors/runSensors.ts'
import { componentsOf, type Ship } from '../../src/sim/ship.ts'
import { field, KM, ship, trackOf, transmit, watch } from './battlefield.ts'

/** Measures a target ten times a second with an error like that of a very good radar 500 km away. */
function measuring(seed = 1, errorM = 15) {
  const rng = createRng(seed)
  const target: Motion = {
    position: vec3(20_000, -3000, -500_000),
    velocity: vec3(300, -40, 120),
    acceleration: ZERO,
  }
  let time = 100
  let course: Course | null = null
  /** How often it wasn't sure any more that the target drifts. */
  let doubts = 0
  return {
    target,
    watch(seconds: number) {
      for (let i = 0; i < seconds * 10; i++) {
        time += 0.1
        Object.assign(target, moveOn(target, 0.1))
        const { x, y, z } = target.position
        const measured = vec3(x + rng.normal() * errorM, y + rng.normal() * errorM, z + rng.normal() * errorM)
        if (course) measureCourse(course, measured, errorM, time)
        else course = startCourse(measured, errorM, time, { velocity: vec3(290, -30, 110), errorMps: 10 })
        if (course.guesses[0].share < 0.5) doubts++
      }
    },
    doubts: () => doubts,
    changesPerS: () => changesPerS(course!),
    /** How sure it is that the target only drifts. */
    drifts: () => course!.guesses[0].share,
    /** How far off the likeliest guess for some seconds from now is, and how far off it says that it is. */
    guess(seconds: number) {
      const later = guessesAt(course!, time + seconds).reduce((a, b) => (b.share > a.share ? b : a)).estimate
      const really = moveOn(target, seconds).position
      return { offBy: distance(later.position, really), claims: Math.sqrt(3 * later.spread.pp) }
    },
  }
}

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
const seeds = Array.from({ length: 21 }, (_, seed) => seed)

describe('following a target that drifts', () => {
  it('tells to a few metres where it will be half a minute later, although no measurement is that good', () => {
    const guesses = seeds.map((seed) => {
      const { watch, guess } = measuring(seed)
      watch(40)
      return guess(25)
    })
    assert.ok(middle(guesses.map(({ offBy }) => offBy)) < 7, `${middle(guesses.map(({ offBy }) => offBy))} m`)
  })

  it('knows how good it is', () => {
    for (const seconds of [5, 15, 40]) {
      const guesses = seeds.map((seed) => {
        const { watch, guess } = measuring(seed)
        watch(seconds)
        return guess(25)
      })
      const ratio = middle(guesses.map(({ offBy }) => offBy)) / guesses[0].claims
      assert.ok(ratio > 0.5 && ratio < 1.3, `after ${seconds} s it is off by ${ratio} of what it says`)
    }
  })

  it('gets better the longer the target drifts', () => {
    const { watch, guess } = measuring()
    watch(10)
    const early = guess(25).claims
    watch(30)
    assert.ok(guess(25).claims < early / 4)
  })

  it('hardly ever takes bad luck with the measurements for a burn', () => {
    const doubts = seeds.map((seed) => {
      const { watch, doubts } = measuring(seed)
      watch(5)
      const atFirst = doubts()
      watch(120)
      return doubts() - atFirst
    })
    const total = doubts.reduce((a, b) => a + b)
    assert.ok(total <= 5, `${total} times in ${1200 * seeds.length}`)
  })

  it('notices when the target burns, even gently', () => {
    for (const [thrust, within] of [
      [10, 3],
      [2, 6],
      [0.5, 12],
    ]) {
      const fooled = seeds.filter((seed) => {
        const { target, watch, drifts, guess } = measuring(seed)
        watch(60)
        target.acceleration = vec3(0, thrust, 0)
        watch(within)
        return drifts() > 0.5 && guess(25).claims < 60
      })
      assert.ok(fooled.length < seeds.length / 4, `${thrust} m/s²: after ${within} s it is fooled in ${fooled.length}`)
    }
  })

  it('is never sure of a wrong course for as long as the target burns', () => {
    for (const seed of seeds) {
      const { target, watch, drifts, guess } = measuring(seed, 4)
      watch(20)
      target.acceleration = vec3(12, 0, 12)
      watch(1.5)
      let surest = Infinity
      for (let i = 0; i < 200; i++) {
        watch(0.1)
        if (drifts() > 0.5) surest = Math.min(surest, guess(10).claims)
      }
      assert.ok(surest > 30, `seed ${seed}: it says that it knows where the target will be to ${surest} m`)
    }
  })

  it('learns its new course once the burn is over', () => {
    const { target, watch, guess } = measuring()
    watch(60)
    target.acceleration = vec3(0, 10, 0)
    watch(5)
    target.acceleration = ZERO
    watch(45)
    assert.ok(guess(25).offBy < 15, `${guess(25).offBy} m`)
  })
})

describe('following a target that keeps starting and stopping its engines', () => {
  it('expects that to go on, and trusts it again once it has been quiet for a while', () => {
    const { target, watch, changesPerS } = measuring(1, 3)
    watch(30)
    assert.equal(changesPerS(), 0, 'it never did anything')
    for (let i = 0; i < 8; i++) {
      target.acceleration = i % 2 === 0 ? vec3(15, 0, 5) : ZERO
      watch(5)
    }
    const often = changesPerS()
    assert.ok(often > 0.08 && often < 0.25, `${often} a second, and really it changes 0.2 times`)
    watch(60)
    assert.ok(changesPerS() < 0.1 * often, `${changesPerS()} a second after a minute`)
  })
})

describe('what a team knows of a target that drifts', () => {
  const lockedOn = (rangeM: number) => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -rangeM)
    const battlefield = field([me, them])
    transmit(me)
    watch(battlefield, 10)
    transmit(me, false)
    me.targetId = trackOf(battlefield, them)!.id
    componentsOf(me, 'lockRadar')[0].state.on = true
    return { me, them, battlefield }
  }
  const offBy = (battlefield: Battlefield, me: Ship, them: Ship, seconds: number): number => {
    const { guesses } = viewTrack(trackOf(battlefield, them)!, me, battlefield.time)!
    const { estimate } = guesses.reduce((a, b) => (b.share > a.share ? b : a))
    return distance(moveOn(estimate, seconds).position, moveOn(them, seconds).position)
  }

  it('comes from a lock radar', () => {
    const { me, them, battlefield } = lockedOn(60 * KM)
    them.velocity = vec3(40, 0, 0)
    watch(battlefield, 40)
    assert.ok(offBy(battlefield, me, them, 25) < 15, `${offBy(battlefield, me, them, 25)} m`)
  })

  it('comes from the eyes of another ship as well, with nobody sending anything', () => {
    const me = ship(0, 0, 0, 0)
    const spotter = ship(0, 0, 3 * KM, -400 * KM)
    const them = ship(1, 0, 0, -400 * KM)
    them.velocity = spotter.velocity = vec3(120, 0, 30)
    const battlefield = field([me, spotter, them])
    watch(battlefield, 20)
    assert.ok(offBy(battlefield, me, them, 25) < 8, `${offBy(battlefield, me, them, 25)} m`)
  })

  it('is gone as soon as nobody follows the target any more', () => {
    const { me, them, battlefield } = lockedOn(60 * KM)
    watch(battlefield, 20)
    componentsOf(me, 'lockRadar')[0].state.on = false
    watch(battlefield, 6)
    const track = trackOf(battlefield, them)!
    assert.equal(track.course, null)
    assert.equal(viewTrack(track, me, battlefield.time)!.guesses.length, 1)
  })
})
