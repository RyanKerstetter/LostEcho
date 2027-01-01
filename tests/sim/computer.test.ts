import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createCommander } from '../../src/sim/ai/commander.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { classify } from '../../src/sim/computer/classify.ts'
import { toContact } from '../../src/sim/computer/contact.ts'
import { directionTo } from '../../src/sim/computer/estimate.ts'
import {
  createPicture,
  takePulse,
  takeSightings,
  takeSweep,
  type TeamPicture,
  type Track,
} from '../../src/sim/computer/picture.ts'
import { motionNow } from '../../src/sim/computer/solution.ts'
import { diagonal } from '../../src/sim/math/mat3.ts'
import { between, FORWARD } from '../../src/sim/math/quat.ts'
import { addScaled, distance, dot, normalize, scale, sub, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import type { Echo } from '../../src/sim/sensors/readings.ts'
import { findComponent, type Ship } from '../../src/sim/ship.ts'
import { createWorld, stepWorld } from '../../src/sim/world.ts'
import {
  burn,
  duel,
  engage,
  facingEast,
  facingSouth,
  field,
  KM,
  patchUp,
  rock,
  run,
  ship,
  trackOf,
  tracks,
  transmit,
  watch,
} from './battlefield.ts'

const guessOf = (track: Track) => classify(track).guess
const shipSignals = (battlefield: { pictures: Record<number, TeamPicture> }) =>
  tracks(battlefield.pictures[0]).filter((track) => guessOf(track) === 'ship')

describe('matching readings to signals', () => {
  it('knows a radar by its pattern: switched off and on again, a drifting ship is still the same signal', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 5 * KM, 0, -30 * KM, facingSouth)
    them.velocity = vec3(100, 0, 0)
    transmit(them)
    const battlefield = field([me, them])
    watch(battlefield, 10)
    const [{ id }] = tracks(battlefield.pictures[0])
    transmit(them, false)
    watch(battlefield, 60)
    assert.equal(tracks(battlefield.pictures[0]).length, 0, 'it has gone quiet, and is forgotten')
    transmit(them)
    watch(battlefield, 5)
    assert.deepEqual(
      tracks(battlefield.pictures[0]).map((track) => track.id),
      [id],
    )
  })

  it('picks a ship up again by where it should be by now, after our own radar was off for a while', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 2 * KM, 0, -20 * KM, facingSouth)
    them.velocity = vec3(100, 0, 0)
    const battlefield = field([me, them])
    transmit(me)
    watch(battlefield, 12)
    const { id } = trackOf(battlefield, them)!
    transmit(me, false)
    watch(battlefield, 20)
    transmit(me)
    watch(battlefield, 6)
    assert.equal(trackOf(battlefield, them)!.id, id)
    assert.equal(tracks(battlefield.pictures[0]).length, 1)
  })

  it('never gives one ship two names, however it dodges in front of our radar', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const me = ship(0, 0, 0, 0)
      const them = ship(1, 0, 0, -15 * KM, facingSouth)
      them.velocity = vec3(120, 0, 0)
      const battlefield = field([me, them], [], seed)
      transmit(me)
      const names = new Set<string>()
      for (let turn = 0; turn < 15; turn++) {
        const way = scale(battlefield.rng.direction(), 20)
        them.acceleration = turn % 3 === 0 ? vec3(0, 0, 0) : way
        them.orientation = between(FORWARD, normalize(way))
        burn(them, turn % 3 !== 0)
        watch(battlefield, 4)
        for (const track of tracks(battlefield.pictures[0])) names.add(track.id)
      }
      assert.equal(names.size, 1, `seed ${seed} gave it ${[...names]}`)
    }
  })

  it('keeps two ships apart when they fly past each other', () => {
    let swapped = 0
    for (let seed = 1; seed <= 12; seed++) {
      const me = ship(0, 0, 0, 0)
      const left = ship(1, -1500, 0, -12 * KM, facingSouth)
      const right = ship(1, 1500, 300, -12 * KM, facingSouth)
      left.velocity = vec3(100, 0, 20)
      right.velocity = vec3(-100, 0, -20)
      const battlefield = field([me, left, right], [], seed)
      transmit(me)
      watch(battlefield, 10)
      const before = [trackOf(battlefield, left)!.id, trackOf(battlefield, right)!.id]
      assert.notEqual(before[0], before[1])
      watch(battlefield, 20)
      assert.equal(shipSignals(battlefield).length, 2)
      const after = [trackOf(battlefield, left)!.id, trackOf(battlefield, right)!.id]
      if (after[0] !== before[0]) swapped++
    }
    assert.ok(swapped <= 1, `mixed them up ${swapped} times out of 12`)
  })

  it('crosses the heat seen by two ships into a position for each enemy, and invents no others', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const crew = [ship(0, -8 * KM, 0, 0), ship(0, 8 * KM, 0, 0)]
      const enemies = [-6, 0, 6].map((x) => ship(1, x * KM, 0, -25 * KM))
      const battlefield = field([...crew, ...enemies], [], seed)
      for (const enemy of enemies) burn(enemy)
      watch(battlefield, 15)
      const found = tracks(battlefield.pictures[0])
      assert.equal(found.length, 3, `${found.length} signals`)
      for (const enemy of enemies) {
        const { fix } = trackOf(battlefield, enemy)!
        assert.ok(fix, 'two directions make a position')
        assert.ok(distance(fix.position, enemy.position) < 600, `${distance(fix.position, enemy.position)} m off`)
      }
    }
  })

  it('joins the heat of a ship to its echo, and keeps the name it had first', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 3 * KM, 0, -20 * KM, facingEast)
    them.velocity = vec3(150, 0, 60)
    burn(them)
    const battlefield = field([me, them], [rock(1, vec3(-9 * KM, 0, -21 * KM), 12)])
    watch(battlefield, 5)
    const [{ id, fix }] = tracks(battlefield.pictures[0])
    assert.equal(fix, null, 'heat alone gives one ship only a direction')
    transmit(me)
    watch(battlefield, 12)
    const signals = shipSignals(battlefield)
    assert.deepEqual(
      signals.map((track) => track.id),
      [id],
    )
    assert.ok(signals[0].fix)
  })

  it('finds which of the dots on the radar gives off heat, although nothing moves', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const me = ship(0, 0, 0, 0)
      const them = ship(1, 0, 0, -8 * KM, facingSouth)
      const nearby = [vec3(300, 0, -21 * KM), vec3(-250, 100, -12 * KM), vec3(3 * KM, 0, -9 * KM)]
      const battlefield = field(
        [me, them],
        nearby.map((place, i) => rock(i, place, 12)),
        seed,
      )
      transmit(me)
      watch(battlefield, 5)
      burn(them)
      watch(battlefield, 25)
      const [signal, ...others] = shipSignals(battlefield)
      assert.equal(others.length, 0, `seed ${seed}`)
      assert.ok(signal.fix && distance(signal.fix.position, them.position) < 150, `seed ${seed}`)
      assert.equal(tracks(battlefield.pictures[0]).length, 1 + nearby.length, `seed ${seed}`)
    }
  })

  it('does not take a rock for a ship far behind it, or not for long', () => {
    const place = vec3(0, 0, -20 * KM)
    const watchBehind = (seed: number, x: number, waitS: number, speedMps: number) => {
      const them = ship(1, x, 0, -150 * KM, facingEast)
      const me = ship(0, 0, 0, 0)
      const battlefield = field([me, them], [rock(1, place, 12)], seed)
      burn(them)
      transmit(me)
      watch(battlefield, waitS)
      them.velocity = vec3(speedMps, 0, 0)
      watch(battlefield, 30)
      const signals = shipSignals(battlefield)
      assert.ok(signals.length > 0, 'the heat of the ship itself')
      return signals.some(({ fix }) => fix && distance(fix.position, place) < 5 * KM)
    }
    for (let seed = 1; seed <= 8; seed++) {
      assert.equal(watchBehind(seed, 700, 0, -400), false, `seed ${seed}: it passes`)
      // Nobody could tell the two apart while it waits there.
      assert.equal(watchBehind(seed, 450, 25, 900), false, `seed ${seed}: it waits right behind the rock, and flies on`)
    }
  })

  it('never takes one rock for another, and so for something that moves', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const crew = [ship(0, 0, 0, 0), ship(0, 6 * KM, 0, 0)]
      const spots = [-6, -2, 2, 6].map((x) => vec3(x * KM, 0, -22 * KM))
      const battlefield = field(
        crew,
        spots.map((spot, i) => rock(i, spot, 30)),
        seed,
      )
      // A single sweep, a pause, and then a sweep that finds other rocks, further along.
      transmit(crew[0])
      watch(battlefield, 0.5)
      transmit(crew[0], false)
      watch(battlefield, 9)
      battlefield.rocks = spots.map((spot, i) => rock(10 + i, { ...spot, x: spot.x + 1900, z: spot.z + 900 }, 30))
      transmit(crew[1])
      watch(battlefield, 10)
      assert.deepEqual(shipSignals(battlefield), [], `seed ${seed}`)
    }
  })

  it('knows after two sweeps that something moves straight across, though it comes no nearer', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const me = ship(0, 0, 0, 0)
      const them = ship(1, 0, 0, -18 * KM, facingSouth)
      them.velocity = vec3(140, 0, 0)
      const battlefield = field([me, them], [], seed)
      transmit(me)
      watch(battlefield, 4.5)
      assert.equal(shipSignals(battlefield).length, 1, `seed ${seed}`)
      assert.equal(tracks(battlefield.pictures[0]).length, 1, `seed ${seed}`)
    }
  })

  it('forgets a dot when the radar finds nothing there any more', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -18 * KM, facingSouth)
    const battlefield = field([me, them], [rock(1, vec3(4 * KM, 0, -20 * KM), 30)])
    transmit(me)
    watch(battlefield, 8)
    assert.equal(tracks(battlefield.pictures[0]).length, 2)
    transmit(me, false)
    them.acceleration = vec3(18, 0, 0)
    watch(battlefield, 12)
    them.acceleration = vec3(0, 0, 0)
    transmit(me)
    watch(battlefield, 10)
    assert.equal(tracks(battlefield.pictures[0]).length, 2, 'the rock, and the ship where it is now')
  })

  it('gives a locked ship one name, however hard it burns while the search radar turns', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const { world, me, them } = duel(9000, { seed })
      engage(world, me, them)
      applyCommand(world, 0, { type: 'radar', shipId: me.id, on: true })
      applyCommand(world, 1, { type: 'allThrusters', shipId: them.id, on: true })
      run(world, 12, () => patchUp(them))
      applyCommand(world, 1, { type: 'allThrusters', shipId: them.id, on: false })
      run(world, 8, () => patchUp(them))
      assert.equal(world.pictures[0].nameCount, 1, `seed ${seed}`)
    }
  })

  it('does not trust an old course: a ship may have burned while nobody was looking', () => {
    let worst = 0
    let total = 0
    for (let seed = 1; seed <= 20; seed++) {
      const crew = [ship(0, -8 * KM, 0, 0), ship(0, 0, 500, 0), ship(0, 8 * KM, -300, 0)]
      const them = ship(1, 1000, 700, -14 * KM, facingSouth)
      const battlefield = field([...crew, them], [], seed)
      transmit(crew[1])
      watch(battlefield, 2.1)
      transmit(crew[1], false)
      them.acceleration = vec3(4, 0, 9)
      watch(battlefield, 9)
      // Now it is heard again, by three ships, which say where it is but not how fast it goes.
      transmit(them)
      watch(battlefield, 2.1)
      const { fix } = tracks(battlefield.pictures[0]).find(({ patterns }) => patterns.size > 0)!
      const offBy = distance(fix!.position, them.position) / fix!.errorM
      const speedOffBy = distance(fix!.velocity, them.velocity) / fix!.velocityErrorMps
      worst = Math.max(worst, offBy, speedOffBy)
      total += offBy ** 2 + speedOffBy ** 2
      transmit(crew[0])
      watch(battlefield, 4)
      assert.equal(battlefield.pictures[0].nameCount, 1, `seed ${seed}`)
    }
    assert.ok(worst < 6, `off by ${worst.toFixed(1)} times what it claimed`)
    assert.ok(total / 40 < 4, `on average ${(total / 40).toFixed(1)}`)
  })

  it('does not take the echo of a rock for that of a ship it has heard somewhere near it', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const crew = [ship(0, -5 * KM, 0, 0), ship(0, 5 * KM, 0, 0)]
      const them = ship(1, 0, 0, -30 * KM, facingSouth)
      them.velocity = vec3(0, 0, 400)
      const rocks = [-3, -1.5, 1.5, 3].map((x, i) => rock(i, vec3(x * KM, 0, (x - 30) * KM), 60))
      const battlefield = field([...crew, them], rocks, seed)
      transmit(them)
      watch(battlefield, 3)
      transmit(them, false)
      watch(battlefield, 8)
      them.position = vec3(0, 0, 60 * KM)
      transmit(crew[0])
      watch(battlefield, 8)
      const heard = tracks(battlefield.pictures[0]).find(({ patterns }) => patterns.size > 0)!
      assert.equal(heard.echo, null, `seed ${seed}`)
    }
  })

  it('allows for how far a ship went between two directions that it crosses', () => {
    const crew = [ship(0, -3 * KM, 0, 0), ship(0, 3 * KM, 0, 0)]
    const placeAt = (time: number) => vec3(450 * time, 0, -30 * KM)
    const picture = createPicture(0)
    crew.forEach(({ id: shipId, position: origin }, i) => {
      const time = 2 * i
      const { direction } = directionTo(origin, placeAt(time))
      const bearing = { shipId, sensor: 'radio' as const, origin, direction, errorRad: 0.002, time, strength: 1 }
      takeSightings(picture, [{ bearings: [bearing], pattern: 'radar:9.radar', breakingUp: false }], time)
    })
    const [{ fix }] = tracks(picture)
    const offBy = fix ? distance(fix.position, placeAt(2)) / fix.errorM : 0
    assert.ok(offBy < 3, `off by ${offBy.toFixed(1)} times what it claimed`)
  })

  /** Echoes of a ship on a straight course, one radar sweep every 2 s. */
  const sweepOver = (picture: TeamPicture, start: Vec3, velocity: Vec3, seconds: number) => {
    for (let time = 0; time <= seconds; time += 2) takeSweep(picture, 1, [echoOf(start, velocity, time)], time)
  }
  const echoOf = (start: Vec3, velocity: Vec3, time: number): Echo => {
    const position = addScaled(start, velocity, time)
    const { direction } = directionTo(vec3(0, 0, 0), position)
    const measured = { position, uncertainty: diagonal(20 ** 2), direction, speedAway: dot(velocity, direction) }
    return { ...measured, crossSectionM2: 20, breakingUp: false }
  }

  it('takes nothing for a ship because its rough position wanders, as long as the pitch of its echo says that it stands still', () => {
    const wander = (roughM: number, speedAway: number) => {
      const picture = createPicture(0)
      for (let time = 0; time <= 40; time += 2) {
        // Two rocks taken for each other, again and again, look just like something that moves sideways.
        const echo = echoOf(vec3(0, 0, -900 * KM), vec3(400, 0, 0), time)
        takeSweep(picture, 1, [{ ...echo, uncertainty: diagonal(roughM ** 2), speedAway }], time)
      }
      return tracks(picture).some(({ moved }) => moved)
    }
    for (const roughM of [2000, 500]) assert.equal(wander(roughM, 0), false)
    assert.equal(wander(2000, 60), true, 'unless it comes nearer or goes away')
    assert.equal(wander(100, 0), true, 'or its position is known well')
  })

  it('knows a rock for one however slowly the radar turns, if no turn misses it', () => {
    const guess = (everyS: number) => {
      const picture = createPicture(0)
      for (let time = 0; time <= 30 * everyS; time += everyS) {
        const echo = echoOf(vec3(0, 0, -900 * KM), vec3(0, 0, 0), time)
        takeSweep(picture, 1, [{ ...echo, uncertainty: diagonal(3000 ** 2) }], time)
      }
      return guessOf(tracks(picture)[0])
    }
    assert.deepEqual([guess(2), guess(4)], ['rock', 'rock'])
  })

  it('does not throw a ship across the map when a radar that was thought to be on it turns up elsewhere', () => {
    const picture = createPicture(0)
    const [start, velocity, elsewhere] = [vec3(-6 * KM, 0, -20 * KM), vec3(50, 0, 200), vec3(5 * KM, 0, -20 * KM)]
    const hear = (place: Vec3, time: number) => {
      const bearings = [vec3(-4 * KM, 0, 0), vec3(4 * KM, 0, 0)].map((origin, i) => {
        const { direction } = directionTo(origin, place)
        return { shipId: i, sensor: 'radio' as const, origin, direction, errorRad: 0.01, time, strength: 1 }
      })
      takeSightings(picture, [{ bearings, pattern: 'radar:9.radar', breakingUp: false }], time)
    }
    sweepOver(picture, start, velocity, 8)
    hear(addScaled(start, velocity, 8), 8.1)
    const [followed] = tracks(picture)
    assert.equal(followed.patterns.size, 1, 'the radar seems to be on this ship')
    takeSweep(picture, 1, [echoOf(start, velocity, 10)], 10)
    hear(elsewhere, 10.1)
    assert.ok(distance(followed.fix!.position, addScaled(start, velocity, 10.1)) < 200, 'it is still where it was')
    const other = tracks(picture).find((track) => track !== followed)!
    assert.deepEqual([followed.patterns.size, other.patterns.size], [0, 1])
  })

  it('knows a wreck again when it drifts back into view, and never takes it for a ship that still flies', () => {
    const picture = createPicture(0)
    const [start, velocity] = [vec3(0, 0, -15 * KM), vec3(30, 0, 1)]
    sweepOver(picture, start, velocity, 12)
    const sweep = (time: number, breakingUp: boolean) =>
      takeSweep(picture, 1, [{ ...echoOf(start, velocity, time), breakingUp }], time)
    sweep(14, true)
    for (let time = 34; time <= 46; time += 2) sweep(time, true)
    assert.deepEqual([tracks(picture).length, picture.nameCount], [1, 1])
    for (let time = 48; time <= 56; time += 2) sweep(time, false)
    assert.equal(tracks(picture).filter(({ wrecked }) => !wrecked).length, 1, 'something else flies there')
  })

  it('joins two signals that turn out to be in the same place all the time', () => {
    const picture = createPicture(0)
    const [start, velocity] = [vec3(0, 0, -15 * KM), vec3(50, 0, 100)]
    const hear = (place: Vec3, errorRad: number, time: number) => {
      const bearings = [vec3(-6 * KM, 0, 0), vec3(6 * KM, 0, 0)].map((origin, i) => {
        const { direction } = directionTo(origin, place)
        return { shipId: i, sensor: 'radio' as const, origin, direction, errorRad, time, strength: 1 }
      })
      takeSightings(picture, [{ bearings, pattern: 'radar:9.radar', breakingUp: false }], time)
    }
    for (let time = 0; time <= 24; time++) {
      // At first it is heard from the wrong direction.
      const heardAt = addScaled(start, velocity, time)
      if (time % 2 === 0) takeSweep(picture, 1, [echoOf(start, velocity, time)], time)
      else hear(time < 4 ? { ...heardAt, x: heardAt.x + 5 * KM } : heardAt, 0.002, time)
    }
    assert.equal(tracks(picture).length, 1)
  })

  /** Radar pulses heard by ships at some places, that seem to come from `place`. */
  const hearFrom = (picture: TeamPicture, ears: Vec3[], place: Vec3, errorRad: number, time: number, pattern: string) =>
    takeSightings(
      picture,
      [
        {
          bearings: ears.map((origin, shipId) => {
            const { direction } = directionTo(origin, place)
            return { shipId, sensor: 'radio' as const, origin, direction, errorRad, time, strength: 1 }
          }),
          pattern,
          breakingUp: false,
        },
      ],
      time,
    )

  /** A ship that stands still like a rock for 6 s and then sets off. The first echoes give no hint of what it is. */
  const settingOff = (time: number) => {
    const burned = Math.max(0, time - 6)
    const position = vec3(4 * burned ** 2, 0, -9 * KM + 6 * burned ** 2)
    return { position, echo: echoOf(position, vec3(8 * burned, 0, 12 * burned), 0) }
  }

  it('knows that a lock radar heard by one ship alone is on the ship it sees in that direction', () => {
    const picture = createPicture(0)
    for (let time = 0; time <= 24; time += 0.5) {
      const { position, echo } = settingOff(time)
      if (time % 2 === 1) takeSweep(picture, 1, [echo, echoOf(vec3(100, 0, -14 * KM), vec3(0, 0, 0), 0)], time)
      hearFrom(picture, [vec3(3 * KM, 0, 0)], position, 0.018, time, 'lockRadar:9.lock-radar')
    }
    assert.deepEqual([shipSignals({ pictures: [picture] }).length, picture.nameCount], [1, 1])
  })

  it('takes a ship that has just gone quiet, and was only roughly known, for the one it finds near there', () => {
    const picture = createPicture(0)
    const ears = [vec3(-4 * KM, 0, 0), vec3(4 * KM, 0, 0)]
    for (let time = 0; time <= 16; time += 0.5) {
      const { position, echo } = settingOff(time)
      if (time % 2 === 1) takeSweep(picture, 1, [echo], time)
      if (time % 2 === 0 && time <= 8) {
        hearFrom(picture, ears, { ...position, z: position.z - 700 }, 0.018, time, 'radar:9.radar')
      }
    }
    assert.deepEqual([shipSignals({ pictures: [picture] }).length, picture.nameCount], [1, 1])
  })

  it('finds the enemies at the start of a match, and gives each the radar that is really on it', () => {
    // In the last three, one enemy is only heard for a moment, by one ship. That mustn't be put down to the other enemy.
    for (const [seed, names] of [
      [0, 2],
      [2, 2],
      [19, 1],
      [25, 1],
      [27, 1],
    ]) {
      const world = createWorld(seed)
      const enemy = createCommander(1)
      for (let tick = 0; tick < 20 * 20; tick++) {
        if (tick === 60) applyCommand(world, 0, { type: 'radar', shipId: world.ships[0].id, on: true })
        enemy.think(world)
        stepWorld(world)
      }
      const picture = world.pictures[0]
      assert.equal(picture.nameCount, names, `seed ${seed}`)
      for (const track of tracks(picture)) {
        for (const pattern of track.patterns) {
          const owner = world.ships.find(({ id }) => pattern === `radar:${id}.radar`)
          if (owner && track.fix)
            assert.ok(distance(track.fix.position, owner.position) < 1000, `seed ${seed}, ${pattern}`)
        }
      }
    }
  })

  it('does not lock on to a rock near a ship that is known to be moving fast', () => {
    const picture = createPicture(0)
    sweepOver(picture, vec3(0, 0, -14 * KM), vec3(20, 0, 250), 8)
    const [track] = tracks(picture)
    const pulse = (z: number, speedAway: number) => {
      const position = vec3(400, 0, z)
      const observer = { shipId: 1, origin: vec3(0, 0, 0), aim: directionTo(vec3(0, 0, 0), position).direction }
      return takePulse(
        picture,
        track,
        [{ position, errorM: 5, speedAway, crossSectionM2: 20, breakingUp: false }],
        observer,
        14,
      )
    }
    assert.equal(pulse(-9.8 * KM, 0), false, 'a rock')
    assert.equal(pulse(-10.4 * KM, -270), true, 'the ship')
  })

  it('takes a ship that turns up where a lost one could be by now for the same ship', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -20 * KM, facingSouth)
    them.velocity = vec3(150, 0, 0)
    const battlefield = field([me, them])
    transmit(me)
    watch(battlefield, 10)
    const { id, name } = trackOf(battlefield, them)!
    transmit(me, false)
    // It turns round while nobody is looking.
    them.acceleration = vec3(-14, 0, 6)
    watch(battlefield, 24)
    them.acceleration = vec3(0, 0, 0)
    transmit(me)
    watch(battlefield, 6)
    const [found, ...others] = shipSignals(battlefield)
    assert.deepEqual([found.id, found.name, others.length], [id, name, 0])
  })

  it('takes a ship that was heard only once, and only roughly, for one that it finds there afterwards', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const crew = [ship(0, -8 * KM, 0, 0), ship(0, 0, 0, 0), ship(0, 8 * KM, 0, 0)]
      const them = ship(1, 2 * KM, 0, -22 * KM, facingSouth)
      them.velocity = vec3(0, 0, 90)
      const battlefield = field([...crew, them], [], seed)
      transmit(them)
      watch(battlefield, 0.5)
      transmit(them, false)
      watch(battlefield, 1)
      transmit(crew[1])
      watch(battlefield, 14)
      const found = tracks(battlefield.pictures[0])
      assert.deepEqual([found.length, battlefield.pictures[0].nameCount], [1, 1], `seed ${seed}`)
    }
  })

  it('counts ships that fly close together one by one, and gives each a single name', () => {
    for (const gapM of [300, 700]) {
      for (let seed = 1; seed <= 6; seed++) {
        const me = ship(0, 0, 0, 0)
        const group = [0, 1, 2].map((i) => ship(1, i * gapM, 0, -12 * KM))
        for (const each of group) each.velocity = vec3(120, 0, 30)
        const battlefield = field([me, ...group], [], seed)
        transmit(me)
        watch(battlefield, 24)
        const names = shipSignals(battlefield).map(({ name }) => name)
        assert.deepEqual([names.length, battlefield.pictures[0].nameCount], [3, 3], `${gapM} m apart, seed ${seed}`)
      }
    }
  })

  it('needs a working computer: without one, a ship cannot make sense of what its sensors measure', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -15 * KM, facingSouth)
    transmit(me)
    transmit(them)
    findComponent(me, 'computer')!.integrity = 0
    const battlefield = field([me, them])
    watch(battlefield, 10)
    assert.equal(tracks(battlefield.pictures[0]).length, 0)
    const friend = ship(0, 3 * KM, 0, 0)
    battlefield.ships.push(friend)
    watch(battlefield, 10)
    assert.equal(tracks(battlefield.pictures[0]).length, 1, 'a friend with a working computer still hears the enemy')
  })
})

describe('following a signal', () => {
  /** Lets a ship weave about, burning hard all the time, and compares what is known about it with the truth. */
  const follow = (rangeM: number) => {
    let offBy = 0
    let speedOffBy = 0
    let checks = 0
    let jumps = 0
    let updates = 0
    for (let seed = 1; seed <= 6; seed++) {
      const me = ship(0, 0, 0, 0)
      const them = ship(1, 0, 0, -rangeM)
      const battlefield = field([me, them], [], seed)
      transmit(me)
      let shown: Vec3 | null = null
      let lastError = vec3(0, 0, 0)
      for (let side = 0; side < 8; side++) {
        const way = [vec3(1, 0, 0), vec3(-1, 0, 0), vec3(-1, 0, 0), vec3(1, 0, 0)][side % 4]
        them.acceleration = scale(way, 20)
        them.orientation = between(FORWARD, way)
        burn(them)
        watch(battlefield, 8, () => {
          const contact = trackOf(battlefield, them)
          if (battlefield.time < 10 || !contact?.fix) return
          const now = motionNow(contact.fix, battlefield.time)
          checks++
          offBy += distance(now.position, them.position)
          speedOffBy += distance(now.velocity, them.velocity)
          // How much the error changes from one update to the next: that is what makes the course jump about.
          const error = sub(now.velocity, them.velocity)
          if (shown && distance(shown, now.velocity) > 1e-9) {
            updates++
            if (distance(error, lastError) > 45) jumps++
          }
          shown = now.velocity
          lastError = error
        })
      }
    }
    return { offByM: offBy / checks, speedOffBy: speedOffBy / checks, jumps: jumps / Math.max(1, updates) }
  }

  it('keeps up with a ship that burns hard', () => {
    const { offByM, speedOffBy } = follow(20 * KM)
    assert.ok(offByM < 60, `${offByM} m off on average`)
    assert.ok(speedOffBy < 45, `${speedOffBy} m/s off on average`)
  })

  it('is exact once a ship is close enough to see, so its marker sits still on it', () => {
    const { offByM, speedOffBy, jumps } = follow(700)
    assert.ok(offByM < 4, `${offByM} m off on average`)
    assert.ok(speedOffBy < 10, `${speedOffBy} m/s off on average`)
    assert.equal(jumps, 0)
  })

  it('says when it has lost a ship behind a rock, and where it was last seen', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, -3 * KM, 0, -20 * KM, facingSouth)
    them.velocity = vec3(150, 0, 0)
    const battlefield = field([me, them], [rock(1, vec3(500, 0, -17 * KM), 1500)])
    transmit(me)
    watch(battlefield, 8)
    const contact = () => {
      const track = trackOf(battlefield, them)
      return track && toContact(track, battlefield.ships, battlefield.time)
    }
    const { id } = contact()!
    assert.equal(contact()!.lost, false)
    let hiddenAt: Vec3 | null = null
    for (let i = 0; i < 60 && !contact()?.lost; i++) {
      hiddenAt ??= them.position.x > -1300 ? them.position : null
      watch(battlefield, 0.5)
    }
    const lost = contact()!
    assert.equal(lost.lost, true)
    assert.equal(lost.id, id)
    assert.ok(distance(lost.seenAt!, hiddenAt!) < 900, `${JSON.stringify(lost.seenAt)} but ${JSON.stringify(hiddenAt)}`)
    watch(battlefield, 30)
    assert.ok(them.position.x > 2.6 * KM, 'it has come out on the other side')
    assert.equal(contact()!.id, id, 'it is known to be the same ship')
    assert.equal(contact()!.lost, false)
  })
})

describe('working out what a signal is', () => {
  const lookAt = (setUp: (them: Ship) => void, seconds = 20) => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -18 * KM, facingEast)
    setUp(them)
    const battlefield = field(
      [me, them],
      [rock(1, vec3(9 * KM, 0, -15 * KM), 14), rock(2, vec3(-9 * KM, 0, -15 * KM), 900)],
    )
    transmit(me)
    watch(battlefield, seconds)
    return { me, them, battlefield }
  }

  it('takes anything that keeps still and stays cold for a rock, even a ship', () => {
    const { them, battlefield } = lookAt(() => {})
    assert.equal(guessOf(trackOf(battlefield, them)!), 'rock')
    assert.equal(shipSignals(battlefield).length, 0)
  })

  it('finds that ship out as soon as it moves, and remembers it when it stops again', () => {
    const { them, battlefield } = lookAt(() => {})
    const { id } = trackOf(battlefield, them)!
    them.velocity = vec3(0, 0, 60)
    watch(battlefield, 5)
    const track = trackOf(battlefield, them)!
    assert.equal(track.id, id)
    assert.equal(classify(track).guess, 'ship')
    assert.equal(classify(track).evidence.moved, true)
    them.velocity = vec3(0, 0, 0)
    watch(battlefield, 20)
    assert.equal(guessOf(trackOf(battlefield, them)!), 'ship')
  })

  it('ticks off what gives a ship away: its radar, its heat, its movement and the sight of it', () => {
    const evidence = (setUp: (them: Ship) => void) => {
      const { them, battlefield } = lookAt(setUp)
      const about = tracks(battlefield.pictures[0]).filter((track) => track.name !== null)
      assert.ok(about.length <= 1)
      return classify(about[0] ?? trackOf(battlefield, them)!).evidence
    }
    assert.deepEqual(
      evidence(() => {}),
      { radar: false, heat: false, moved: false, seen: false },
    )
    assert.equal(evidence((them) => transmit(them)).radar, true)
    assert.equal(evidence((them) => burn(them)).heat, true)
    assert.equal(evidence((them) => (them.velocity = vec3(80, 0, 0))).moved, true)
    assert.equal(evidence((them) => (them.position = vec3(0, 0, -2 * KM))).seen, true)
  })
})
