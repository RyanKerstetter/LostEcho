import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createBelt } from '../../src/sim/belt.ts'
import { classify } from '../../src/sim/computer/classify.ts'
import { getPartOfKind } from '../../src/sim/components/parts.ts'
import { fromAxisAngle, UP } from '../../src/sim/math/quat.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { distance, length, vec3 } from '../../src/sim/math/vec3.ts'
import { edgesWithinM, rockCrossSection } from '../../src/sim/sensors/radar.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { componentsOf, type Ship } from '../../src/sim/ship.ts'
import {
  burn,
  DT,
  facingEast,
  facingSouth,
  field,
  KM,
  rock,
  ship,
  trackOf,
  tracks,
  transmit,
  watch,
} from './battlefield.ts'

describe('active radar', () => {
  it('finds a ship 50 km away, with its position and velocity', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 10 * KM, 0, -49 * KM, facingSouth)
    them.velocity = vec3(300, 0, 0)
    transmit(me)
    const battlefield = field([me, them])
    watch(battlefield, 40)
    const track = trackOf(battlefield, them)
    assert.ok(track?.fix, 'expected a position')
    assert.ok(distance(track.fix.position, them.position) < 700, `${distance(track.fix.position, them.position)} m off`)
    assert.ok(
      distance(track.fix.velocity, them.velocity) < 40,
      `${distance(track.fix.velocity, them.velocity)} m/s off`,
    )
  })

  it('is heard by a ship too far away to be found by it', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -150 * KM, facingSouth)
    transmit(me)
    const battlefield = field([me, them])
    watch(battlefield, 10)
    assert.equal(tracks(battlefield.pictures[0]).length, 0, 'no echo comes back')
    assert.equal(tracks(battlefield.pictures[1]).length, 1, 'but the enemy hears it')
  })

  it('sees a ship from further away side-on than nose-on', () => {
    const found = (orientation: Ship['orientation']) => {
      const me = ship(0, 0, 0, 0)
      transmit(me)
      const battlefield = field([me, ship(1, 0, 0, -120 * KM, orientation)])
      watch(battlefield, 10)
      return tracks(battlefield.pictures[0]).length > 0
    }
    assert.equal(found(facingSouth), false)
    assert.equal(found(fromAxisAngle(UP, Math.PI / 2)), true)
  })

  it('cannot see through a rock, and shows the rock itself as something large that does not move', () => {
    const me = ship(0, 0, 0, 0)
    transmit(me)
    const battlefield = field([me, ship(1, 0, 0, -60 * KM, facingSouth)], [rock(1, vec3(0, 0, -50 * KM), 1500)])
    watch(battlefield, 40)
    const found = tracks(battlefield.pictures[0])
    assert.equal(found.length, 1)
    assert.ok((found[0].echo?.crossSectionM2 ?? 0) > 100_000)
    assert.ok(length(found[0].fix?.velocity ?? vec3(99, 0, 0)) < 5)
  })
})

describe('rocks on radar', () => {
  it('stay on the map while another one is in the way, because they never move', () => {
    const me = ship(0, 0, 0, 0)
    transmit(me)
    const rocks = [rock(1, vec3(0, 0, -30 * KM), 300), rock(2, vec3(3 * KM, 0, -60 * KM), 300)]
    const battlefield = field([me], rocks)
    watch(battlefield, 12)
    assert.equal(tracks(battlefield.pictures[0]).length, 2)
    me.position = vec3(-3 * KM, 0, 0)
    watch(battlefield, 30)
    assert.equal(tracks(battlefield.pictures[0]).length, 2)
  })

  it('are taken off the map once the radar has a clear view and finds nothing there', () => {
    const me = ship(0, 0, 0, 0)
    transmit(me)
    const battlefield = field([me], [rock(1, vec3(0, 0, -30 * KM), 300)])
    watch(battlefield, 12)
    battlefield.rocks = []
    watch(battlefield, 12)
    assert.equal(tracks(battlefield.pictures[0]).length, 0)
  })
})

describe('the size of an echo', () => {
  const look = (seconds: number, target: Ship | null, rocks = [rock(1, vec3(0, 0, -50 * KM), 100)]) => {
    const me = ship(0, 0, 0, 0)
    transmit(me)
    const battlefield = field(target ? [me, target] : [me], target ? [] : rocks)
    watch(battlefield, seconds)
    return tracks(battlefield.pictures[0])[0].echo!
  }

  it('is known better the longer the radar looks, and is about right', () => {
    const trueM2 = rockCrossSection(rock(1, vec3(0, 0, 0), 100))
    const [early, late] = [look(2.5, null), look(120, null)]
    assert.ok(late.errorM2 < 0.4 * early.errorM2, `${early.errorM2} and then ${late.errorM2} m2`)
    assert.ok(Math.abs(late.crossSectionM2 - trueM2) < 3 * late.errorM2)
    assert.ok(late.errorM2 < 0.25 * trueM2)
  })

  it('is no better known for a rock than for a ship that lies still, so that it gives nothing away', () => {
    const [hiding, stone] = [look(60, ship(1, 0, 0, -50 * KM, facingSouth)), look(60, null)]
    const share = ({ errorM2, crossSectionM2 }: typeof stone) => errorM2 / crossSectionM2
    assert.ok(Math.abs(share(hiding) / share(stone) - 1) < 0.01)
    const sizes = new Set([4, 8, 12, 16].map((seconds) => look(seconds, null).crossSectionM2))
    assert.equal(sizes.size, 4, 'the echo of a rock wavers as well')
  })
})

describe('hiding against a rock', () => {
  /** Whether a search radar 20 km away, or as far as given, finds a ship near a rock 1000 m in size. */
  const found = ({ x = 0, inFrontM = 700, speed = 0, rangeM = 20 * KM, health = 1 }) => {
    const me = ship(0, 0, 0, 0)
    // The face of the rock is about 1 km in front of its centre.
    const them = ship(1, x, 0, -rangeM, facingSouth)
    them.velocity = vec3(0, 0, speed)
    componentsOf(me, 'radar')[0].integrity = health
    for (const slot of ['infrared', 'passiveRadar'] as const) componentsOf(me, slot)[0].enabled = false
    transmit(me)
    const battlefield = field([me, them], [rock(1, vec3(0, 0, -rangeM - 1000 - inFrontM))])
    watch(battlefield, 4)
    return tracks(battlefield.pictures[0]).some((track) => (track.echo?.crossSectionM2 ?? 1e9) < 1000)
  }

  it('works with the rock at your back, or right beside you', () => {
    assert.equal(found({}), false)
    assert.equal(found({ x: 1200, inFrontM: -600 }), false)
  })

  it('does not work out in the open, or far in front of the rock', () => {
    assert.equal(found({ x: 4 * KM }), true)
    assert.equal(found({ inFrontM: 3 * KM }), true)
  })

  it('does not work while moving fast towards the radar or away from it', () => {
    assert.equal(found({ speed: 10 }), false)
    assert.equal(found({ speed: 80 }), true)
  })

  it('needs a rock with a bigger echo than your own', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -20 * KM, facingEast)
    transmit(me)
    const battlefield = field([me, them], [rock(1, vec3(0, 0, -20 * KM - 30), 9)])
    watch(battlefield, 4)
    assert.ok(trackOf(battlefield, them))
  })

  it('does not work within about 2 km, where the radar makes out the sharp edges of the ship', () => {
    assert.equal(found({ rangeM: 2600 }), false)
    assert.equal(found({ rangeM: 1700 }), true)
  })

  it('depends on the power of the radar', () => {
    const search = getPartOfKind('radar-x10', 'radar')
    assert.equal(Math.round(edgesWithinM(search)), 2000)
    assert.equal(Math.round(edgesWithinM({ ...search, averagePowerW: search.averagePowerW * 16 })), 4000)
    assert.ok(edgesWithinM(getPartOfKind('lock-radar-1', 'lockRadar')) > 2500, 'a narrow beam puts more on its target')
    assert.equal(found({ rangeM: 1700, health: 0.1 }), false, 'a damaged radar has less power')
  })

  it('hides a ship from a lock radar too', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -20 * KM, facingSouth)
    const battlefield = field([me, them], [rock(1, vec3(0, 0, -21.5 * KM))])
    componentsOf(them, 'radar')[0].state.transmitting = true
    watch(battlefield, 3)
    me.targetId = trackOf(battlefield, them)!.id
    componentsOf(me, 'lockRadar')[0].state.on = true
    watch(battlefield, 4)
    assert.equal(trackOf(battlefield, them)!.lock, null)
  })
})

describe('passive radar', () => {
  it('gives one listener a direction but no position', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 100 * KM, 0, -100 * KM)
    transmit(them)
    const battlefield = field([me, them])
    watch(battlefield, 10)
    const [track] = tracks(battlefield.pictures[0])
    assert.equal(track.fix, null)
    assert.equal(track.bearings.length, 1)
    const { direction } = track.bearings[0]
    assert.ok(Math.abs(Math.atan2(direction.x, -direction.z) - Math.PI / 4) < 0.08)
  })

  it('gives a position once two listeners in different places hear it', () => {
    const them = ship(1, 0, 0, -80 * KM)
    transmit(them)
    const battlefield = field([ship(0, -30 * KM, 0, 0), ship(0, 30 * KM, 0, 0), them])
    watch(battlefield, 30)
    const [track] = tracks(battlefield.pictures[0])
    assert.ok(track.fix)
    assert.ok(
      distance(track.fix.position, them.position) < 6 * KM,
      `${distance(track.fix.position, them.position)} m off`,
    )
  })

  it('gives no position when the listeners are all in line with the source', () => {
    const them = ship(1, 0, 0, -80 * KM)
    transmit(them)
    const battlefield = field([ship(0, 0, 0, 0), ship(0, 0, 0, 20 * KM), them])
    watch(battlefield, 10)
    const [track] = tracks(battlefield.pictures[0])
    assert.equal(track.fix, null)
    assert.equal(track.bearings.length, 2)
  })

  it('hears nothing through a rock', () => {
    const them = ship(1, 0, 0, -80 * KM)
    transmit(them)
    const battlefield = field([ship(0, 0, 0, 0), them], [rock(1, vec3(0, 0, -40 * KM))])
    watch(battlefield, 10)
    assert.equal(tracks(battlefield.pictures[0]).length, 0)
  })
})

describe('honesty about errors', () => {
  it('triangulates a distant transmitter without consistently placing it too near or too far', () => {
    let totalMiss = 0
    let withinTwoErrors = 0
    const runs = 40
    for (let i = 0; i < runs; i++) {
      const them = ship(1, 0, 0, -70 * KM)
      transmit(them)
      const crew = [-16, -8, 0, 8, 16].map((x, n) => ship(0, x * KM, n % 2 ? 1500 : -1000, 0))
      const battlefield = field([...crew, them])
      battlefield.rng = createRng(1000 + i)
      watch(battlefield, 30)
      const { fix } = tracks(battlefield.pictures[0])[0]
      assert.ok(fix)
      totalMiss += fix.position.z - them.position.z
      if (distance(fix.position, them.position) < 2 * fix.errorM) withinTwoErrors++
    }
    assert.ok(Math.abs(totalMiss / runs) < 3 * KM, `off by ${totalMiss / runs} m on average`)
    assert.ok(withinTwoErrors / runs > 0.85, `only ${withinTwoErrors} of ${runs} were within twice the stated error`)
  })

  it('does not mistake any of a belt full of rocks for ships', () => {
    const crew = [-16, -8, 0, 8, 16].map((x) => ship(0, x * KM, 0, 40 * KM))
    transmit(crew[0])
    // More crowded than the real belt, for more rocks to be wrong about.
    const belt = { ...SETTINGS.belt, boulders: 400 }
    const battlefield = field(crew, createBelt(belt, createRng(3), []))
    let mistaken = 0
    let checks = 0
    watch(battlefield, 60, () => {
      if (Math.round(battlefield.time / DT) % 100 !== 0) return
      for (const track of tracks(battlefield.pictures[0])) {
        checks++
        if (classify(track).guess === 'ship') mistaken++
      }
    })
    assert.ok(checks > 1000)
    assert.equal(mistaken, 0)
  })
})

describe('infrared', () => {
  const seen = (rangeKm: number, setUp: (them: Ship) => void) => {
    const them = ship(1, 0, 0, -rangeKm * KM, facingSouth)
    setUp(them)
    const battlefield = field([ship(0, 0, 0, 0), them])
    watch(battlefield, 3)
    return tracks(battlefield.pictures[0]).length > 0
  }

  const burnFacing = (orientation: Ship['orientation']) => (them: Ship) => {
    them.orientation = orientation
    burn(them)
  }
  const facingNorth = { x: 0, y: 0, z: 0, w: 1 }

  it('sees burning thrusters from behind or from the side across the whole belt', () => {
    assert.equal(seen(100, burnFacing(facingNorth)), true)
    assert.equal(seen(100, burnFacing(facingEast)), true)
  })

  it('cannot tell that a ship coming straight at it is burning', () => {
    assert.equal(seen(12, burnFacing(facingSouth)), false)
  })

  it('sees no heat through a rock, however bright', () => {
    const them = ship(1, 0, 0, -60 * KM, facingNorth)
    burn(them)
    const inTheWay = rock(1, vec3(0, 0, -30 * KM))
    const hidden = field([ship(0, 0, 0, 0), them], [inTheWay])
    watch(hidden, 5)
    assert.equal(tracks(hidden.pictures[0]).length, 0)
    const beside = field([ship(0, 0, 0, 0), them], [{ ...inTheWay, position: vec3(5 * KM, 0, -30 * KM) }])
    watch(beside, 5)
    assert.equal(tracks(beside.pictures[0]).length, 1)
  })

  it('misses a quiet ship until it is close', () => {
    assert.equal(
      seen(20, () => {}),
      false,
    )
    assert.equal(
      seen(7, () => {}),
      true,
    )
  })
})

describe('the team picture', () => {
  it('drops a signal that has not been heard for a while', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -100 * KM)
    transmit(them)
    const battlefield = field([me, them])
    watch(battlefield, 5)
    assert.equal(tracks(battlefield.pictures[0]).length, 1)
    transmit(them, false)
    watch(battlefield, 60)
    assert.equal(tracks(battlefield.pictures[0]).length, 0)
  })

  it('grows less sure of a position the longer it goes without news', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -50 * KM, facingSouth)
    them.velocity = vec3(0, 0, 50)
    transmit(me)
    const battlefield = field([me, them])
    watch(battlefield, 20)
    const errorNow = tracks(battlefield.pictures[0])[0].fix!.errorM
    componentsOf(me, 'radar')[0].state.transmitting = false
    watch(battlefield, 30)
    assert.ok(tracks(battlefield.pictures[0])[0].fix!.errorM > errorNow * 5)
  })

  it('charts rocks a ship is close enough to see, and leaves the far ones unknown', () => {
    const rocks = [
      rock(1, vec3(0, 0, -15 * KM)),
      rock(2, vec3(0, 0, 80 * KM)),
      rock(3, vec3(1 * KM, 0, 0), 10),
      rock(4, vec3(5 * KM, 0, 0), 10),
    ]
    const battlefield = field([ship(0, 0, 0, 0)], rocks)
    watch(battlefield, 3)
    assert.deepEqual(
      [...battlefield.pictures[0].chart].map(({ id }) => id),
      ['1', '3'],
      'small ones have to be near',
    )
  })

  it('does not report a charted rock as a radar signal', () => {
    const me = ship(0, 0, 0, 0)
    transmit(me)
    const battlefield = field([me], [rock(1, vec3(0, 0, -15 * KM))])
    watch(battlefield, 10)
    assert.equal(tracks(battlefield.pictures[0]).length, 0)
  })

  it('sees nothing through the sensors of a destroyed ship', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -50 * KM)
    transmit(them)
    me.destroyed = true
    const battlefield = field([me, them])
    watch(battlefield, 5)
    assert.equal(tracks(battlefield.pictures[0]).length, 0)
  })
})
