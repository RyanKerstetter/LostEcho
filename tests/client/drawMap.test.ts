import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { drawMap, pickSpot, type Spot } from '../../src/client/radar/drawMap.ts'
import { createMapView } from '../../src/client/radar/mapView.ts'
import { rockSizeOf } from '../../src/client/ui/signals.ts'
import { findTarget } from '../../src/client/targeting.ts'
import type { KnownRock } from '../../src/sim/computer/chart.ts'
import type { Contact } from '../../src/sim/computer/contact.ts'
import { rockCrossSection } from '../../src/sim/sensors/radar.ts'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { cuttingShare, metresToRock } from '../../src/sim/systems/mining.ts'
import { besideRock, clearOfRocks } from '../../src/sim/systems/steering.ts'
import { recordDrawing } from './drawing.ts'
import { startAtMarket, startAtOutpost, startMatch } from './match.ts'

const rock: KnownRock = {
  ...{ id: '7', position: vec3(4000, 900, 3000), radiusM: 800, seed: 3 },
  ...{ survey: null, saved: false },
}

function draw({ game }: Pick<ReturnType<typeof startMatch>, 'game'>, metresPerPixel = 100, leastM = 0) {
  const record = recordDrawing(475, 370)
  const view = { ...createMapView(), width: 475, height: 370, metresPerPixel }
  const layers = { echo: true, radio: true, infrared: true, rocks: true, leastM }
  return { ...record, spots: drawMap(record.drawing, view, game, layers, findTarget(game)) }
}

describe('stations on the map', () => {
  it('have their names beside them, whether they were seen, heard or are your own', () => {
    assert.ok(draw(startAtMarket(3000)).texts().includes('TRADE POST'))
    assert.ok(draw(startAtMarket(12_000)).texts().includes('TRADE POST'))
    assert.ok(draw(startAtOutpost()).texts().includes('OUTPOST'))
  })

  it('stay on the map when only their bulletin is left, and can be flown to', () => {
    const page = startAtMarket(12_000)
    const { position } = page.post
    page.game.contacts.clear()
    const { texts, spots } = draw(page)
    assert.ok(texts().includes('TRADE POST'))
    const spot = spots.find(({ stationKey }) => stationKey)
    assert.ok(distance(spot!.position!, position) < 1)
  })
})

describe('the map of the radar', () => {
  it('lets a rock be picked', () => {
    const match = startMatch(12_000)
    match.game.rocks.put(rock)
    assert.ok(draw(match).spots.some(({ rockId }) => rockId === rock.id))
  })

  it('lets the waypoint be picked up', () => {
    const match = startMatch(12_000)
    assert.ok(!draw(match).spots.some(({ isWaypoint }) => isWaypoint))
    match.game.order({ type: 'waypoint', position: vec3(3000, 500, 1000) })
    match.run(0.2)
    const spot = draw(match).spots.find(({ isWaypoint }) => isWaypoint)
    assert.deepEqual(spot?.position, vec3(3000, 500, 1000))
  })

  it('does not name what stands still, because that is most likely a rock', () => {
    const match = startMatch(12_000)
    match.game.order({ type: 'radar', on: true })
    match.run(10)
    const [contact] = match.game.contacts.values()
    assert.notEqual(contact.guess, 'ship')
    const { names, spots } = draw(match)
    assert.deepEqual(names(), [])
    assert.ok(spots.some(({ contactId }) => contactId === contact.id))
  })

  it('leaves a question mark where a ship was seen last', () => {
    const match = startMatch(12_000)
    match.theirs.velocity = vec3(150, 0, 0)
    match.game.order({ type: 'radar', on: true })
    match.run(10)
    const [{ name }] = match.game.contacts.values()
    assert.deepEqual(draw(match).names().length, 1)
    assert.ok(!draw(match).texts().includes(`${name} ?`))
    match.game.order({ type: 'radar', on: false })
    match.run(25)
    assert.ok(draw(match).texts().includes(`${name} ?`), draw(match).texts().join(' / '))
  })

  it('shows the hill', () => {
    assert.ok(draw(startMatch(12_000)).texts().includes('HILL'))
  })

  it('colours the hill only while it earns this team points', () => {
    const match = startMatch(30_000)
    const colours = () => (match.receive(), draw(match).fills())
    const before = colours()
    match.mine.position = vec3(1000, 0, 0)
    assert.equal(colours(), before + 1)
    match.theirs.position = vec3(-1000, 0, 0)
    assert.equal(colours(), before)
  })
})

describe('rocks on the map', () => {
  /** What the rocks look like at some zoom: how big they are drawn, and how near a click has to be. */
  const look = (radii: number[], metresPerPixel: number): Spot[] => {
    const match = startMatch(12_000)
    match.game.rocks.clear()
    radii.forEach((radiusM, i) => match.game.rocks.put({ ...rock, id: String(i), radiusM }))
    const { spots } = draw(match, metresPerPixel)
    return radii.map((_, i) => spots.find(({ rockId }) => rockId === String(i))!)
  }

  it('are large enough to see and to click, however small they are', () => {
    for (const metresPerPixel of [50, 200, 850])
      for (const { size, radius } of look([3, 40, 900], metresPerPixel)) {
        assert.ok(size! >= 4, `${size} pixels at ${metresPerPixel} m a pixel`)
        assert.ok(radius >= 11 && radius > size!)
      }
  })

  it('are larger the bigger they are, and have their real size once that is larger still', () => {
    const [small, middling, large] = look([3, 80, 2000], 850).map(({ size }) => size!)
    assert.ok(middling > small + 1 && large > middling + 1)
    assert.equal(look([2000], 50)[0].size, 40)
  })

  it('do not run into each other when a great many are on the map', () => {
    const [{ size }] = look([40], 4000)
    assert.ok(2 * size! < 23_000 / 4000, `${size} pixels, and the next is 6 away`)
  })
})

describe('showing only large asteroids', () => {
  it('leaves out the smaller ones, but not the one that is picked, and no ships', () => {
    const match = startMatch(12_000)
    match.pick()
    match.game.rocks.clear()
    ;[20, 400, 900].forEach((radiusM, i) => match.game.rocks.put({ ...rock, id: String(i), radiusM }))
    const [ship] = match.game.contacts.values()
    const dot = (id: string, radiusM: number): Contact => ({
      ...{ ...ship, id, name: null, guess: 'rock', signal: 'echo' },
      ...{ crossSectionM2: rockCrossSection({ ...rock, radiusM }), crossSectionErrorM2: 1 },
    })
    for (const contact of [dot('small', 100), dot('large', 700)]) match.game.contacts.set(contact.id, contact)
    const shown = (leastM: number) =>
      draw(match, 100, leastM).spots.flatMap(({ rockId, contactId }) => rockId ?? contactId ?? [])
    assert.deepEqual(shown(0).sort(), ['0', '1', '2', 'large', 'small', ship.id].sort())
    assert.deepEqual(shown(1000).sort(), ['2', 'large', ship.id].sort())
    match.game.selectedRock = '0'
    match.game.selectedContact = 'small'
    assert.deepEqual(shown(1000).sort(), ['0', '2', 'large', 'small', ship.id].sort())
  })
})

describe('what is known about the size of a signal', () => {
  const contact = { guess: 'rock', crossSectionM2: rockCrossSection({ ...rock, radiusM: 500 }) } as Contact

  it('is how far across it would be as a rock, give or take', () => {
    const { acrossM, errorM } = rockSizeOf({ ...contact, crossSectionErrorM2: 0.2 * contact.crossSectionM2! })!
    assert.ok(Math.abs(acrossM - 1000) < 1)
    assert.ok(Math.abs(errorM - 100) < 1, 'twice as wide is four times the echo, so the error is half')
  })

  it('is nothing for a ship, or for what was only heard', () => {
    assert.equal(rockSizeOf({ ...contact, guess: 'ship', crossSectionErrorM2: 1 }), null)
    assert.equal(rockSizeOf({ ...contact, crossSectionM2: null, crossSectionErrorM2: null }), null)
  })
})

describe('a click on the map', () => {
  const at = (x: number, more: Partial<Spot> = {}): Spot => ({ x, y: 0, radius: 12, position: null, ...more })
  const stone = (x: number, size: number, rockId: string) => at(x, { size, radius: Math.max(12, size + 3), rockId })

  it('picks what is nearest, within reach', () => {
    const spots = [stone(0, 5, 'a'), stone(16, 5, 'b')]
    assert.equal(pickSpot(spots, { x: 7, y: 0 })?.rockId, 'a')
    assert.equal(pickSpot(spots, { x: 10, y: 0 })?.rockId, 'b')
    assert.equal(pickSpot(spots, { x: 40, y: 0 }), null)
  })

  it('picks the rock that it is on, even near the edge of a large one', () => {
    const spots = [stone(0, 40, 'large'), stone(47, 5, 'small')]
    assert.equal(pickSpot(spots, { x: 38, y: 0 })?.rockId, 'large')
    assert.equal(pickSpot([stone(0, 40, 'large'), stone(20, 5, 'before it')], { x: 19, y: 0 })?.rockId, 'before it')
  })

  it('prefers ships and signals to the rock they are at', () => {
    assert.equal(pickSpot([stone(0, 5, 'a'), at(2, { contactId: 'x' })], { x: 0, y: 0 })?.contactId, 'x')
  })

  it('gets to the rock under the piloted ship and the waypoint', () => {
    const match = startMatch(12_000)
    const beside = { ...match.game.piloted.position, x: match.game.piloted.position.x + 300 }
    match.game.rocks.put({ ...rock, position: beside, radiusM: 20 })
    match.game.piloted.nav.waypoint = beside
    const { spots } = draw(match, 850)
    const [ship, waypoint] = [spots.find(({ isPiloted }) => isPiloted), spots.find(({ isWaypoint }) => isWaypoint)]
    assert.ok(ship && waypoint)
    assert.equal(pickSpot(spots, ship)?.rockId, rock.id)
    assert.equal(pickSpot(spots, waypoint)?.rockId, rock.id)
    assert.equal(pickSpot(spots, waypoint, true)?.isWaypoint, true, 'but the waypoint is what gets dragged')
  })
})

describe('a waypoint at a rock', () => {
  const rocks = [8, 60, 400, 1200, 2200].flatMap((radiusM) =>
    [1, 2, 3, 4, 5, 6].map((seed) => ({ ...rock, radiusM, seed })),
  )

  it('is beside it, at its height, on the side of the ship', () => {
    for (const each of rocks) {
      const place = besideRock(each, vec3(20_000, -400, 3000))
      assert.equal(place.y, each.position.y)
      assert.ok(place.x > each.position.x)
    }
  })

  it('is close enough to mine at nearly the full rate, and clear of every lump', () => {
    const shares = rocks.map((each) => {
      const place = besideRock(each, vec3(20_000, -400, 3000))
      const metres = metresToRock(each, place)
      const share = cuttingShare({ halfAtM: 500 } as Parameters<typeof cuttingShare>[0], metres)
      assert.ok(metres > 100 && share > 0.7, `${metres} m from a ${each.radiusM} m rock: ${share}`)
      assert.deepEqual(clearOfRocks([each], place, place), place, 'the ship can stay there')
      return share
    })
    assert.ok(shares.reduce((sum, share) => sum + share) / shares.length > 0.9)
  })

  it('works from straight above it too', () => {
    const place = besideRock(rock, { ...rock.position, y: SETTINGS.battleRadiusM })
    assert.equal(place.y, rock.position.y)
    assert.ok(metresToRock(rock, place) > 100)
  })
})
