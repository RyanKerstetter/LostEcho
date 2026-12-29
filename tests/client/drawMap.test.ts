import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { besideRock, drawMap } from '../../src/client/radar/drawMap.ts'
import { createMapView } from '../../src/client/radar/mapView.ts'
import { findTarget } from '../../src/client/targeting.ts'
import type { Rock } from '../../src/sim/belt.ts'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { closestTo } from '../../src/sim/systems/steering.ts'
import { recordDrawing } from './drawing.ts'
import { startMatch } from './match.ts'

const rock: Rock = { id: 7, position: vec3(4000, 900, 3000), radiusM: 800, seed: 3 }

function draw({ game }: ReturnType<typeof startMatch>) {
  const record = recordDrawing(475, 370)
  const view = { ...createMapView(), width: 475, height: 370, metresPerPixel: 100 }
  const layers = { echo: true, radio: true, infrared: true, rocks: true }
  return { ...record, spots: drawMap(record.drawing, view, game, layers, findTarget(game)) }
}

describe('the map of the radar', () => {
  it('lets a rock be picked', () => {
    const match = startMatch(12_000)
    match.game.rocks.set(rock.id, rock)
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

describe('an ambush behind a rock', () => {
  it('starts as a waypoint beside it, at its height, on the side of the ship', () => {
    const place = besideRock(rock, vec3(20_000, -400, 3000))
    assert.equal(place.y, rock.position.y)
    assert.ok(place.x > rock.position.x && Math.abs(place.z - rock.position.z) < 1)
    assert.ok(distance(place, rock.position) > closestTo(rock))
    assert.ok(distance(place, rock.position) < closestTo(rock) + 100)
  })

  it('works from straight above it too', () => {
    const place = besideRock(rock, { ...rock.position, y: SETTINGS.battleRadiusM })
    assert.equal(place.y, rock.position.y)
    assert.ok(distance(place, rock.position) > closestTo(rock))
  })
})
