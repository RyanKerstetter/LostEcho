import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as THREE from 'three'
import { drawHud } from '../../src/client/flight/hud.ts'
import { drawMap } from '../../src/client/radar/drawMap.ts'
import { createMapView } from '../../src/client/radar/mapView.ts'
import { findTarget } from '../../src/client/targeting.ts'
import { COLORS } from '../../src/client/ui/colors.ts'
import { withRoom } from '../../src/client/ui/labels.ts'
import { add, vec3 } from '../../src/sim/math/vec3.ts'
import { createShip } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { recordDrawing } from './drawing.ts'
import { startMatch } from './match.ts'

/** A match with three enemy ships close together, straight ahead. */
function startAgainstThree() {
  const match = startMatch(12_000)
  for (const number of [2, 3]) {
    const position = add(match.theirs.position, vec3(60 * number, 0, 0))
    match.world.ships.push(createShip({ id: 90 + number, team: 1, number, design: BRAWLER, position }))
  }
  // Something that stands still could be a rock, and has no name.
  for (const ship of match.world.ships) if (ship.team === 1) ship.velocity = vec3(0, 0, 150)
  return match
}

function drawFlight({ game }: ReturnType<typeof startMatch>) {
  const record = recordDrawing(475, 370)
  const pose = game.poseOf(game.piloted)
  const camera = new THREE.PerspectiveCamera(50, 475 / 370)
  drawHud(record.drawing, {
    game,
    pose,
    commanded: pose.orientation,
    target: findTarget(game),
    camera,
    small: true,
  })
  return record
}

function drawRadar({ game }: ReturnType<typeof startMatch>) {
  const record = recordDrawing(475, 370)
  const view = { ...createMapView(), width: 475, height: 370, metresPerPixel: 100 }
  const layers = { echo: true, radio: true, infrared: true, rocks: true, leastM: 0 }
  return { ...record, spots: drawMap(record.drawing, view, game, layers, findTarget(game)) }
}

describe('the names of signals', () => {
  it('are never written over each other on the flight view', () => {
    const match = startAgainstThree()
    match.game.order({ type: 'radar', on: true })
    match.run(20)
    const { names, clashes } = drawFlight(match)
    assert.equal(names().length, 3)
    assert.deepEqual(clashes(), [])
  })

  it('make room for the target, whose name stays where it is', () => {
    const match = startAgainstThree()
    match.lockOn()
    match.run(15)
    const { targetId } = match.game.piloted
    const { name } = match.game.contacts.get(targetId!)!
    const nameOfTarget = () =>
      drawFlight(match)
        .names()
        .find(({ text }) => text.startsWith(name!))
    const among = nameOfTarget()
    assert.equal(drawFlight(match).names().length, 3)
    for (const id of match.game.contacts.keys()) if (id !== targetId) match.game.contacts.delete(id)
    assert.deepEqual(among, nameOfTarget())
  })

  it('stay clear of the arrow that points to a target out of view, whichever way it points', () => {
    const match = startMatch(12_000)
    match.theirs.velocity = vec3(150, 0, 0)
    match.lockOn()
    const { game } = match
    const pose = game.poseOf(game.piloted)
    for (let degrees = 0; degrees < 360; degrees += 15) {
      const record = recordDrawing(950, 860, 14)
      const camera = new THREE.PerspectiveCamera(50, 950 / 860)
      // Look away from the target, with the head turned a little further every time.
      camera.rotation.set(0, Math.PI / 2, (degrees * Math.PI) / 180, 'YXZ')
      const state = { game, pose, commanded: pose.orientation, target: findTarget(game), camera, small: false }
      drawHud(record.drawing, state)
      assert.equal(record.names().length, 1)
      assert.equal(record.covered(), false, `covered with the head turned by ${degrees} degrees`)
    }
  })

  it('stay clear of the scales at the sides of the flight view', () => {
    const match = startMatch(12_000)
    match.theirs.position = vec3(6000, 0, -6000)
    match.theirs.velocity = vec3(0, 0, 150)
    match.game.order({ type: 'radar', on: true })
    match.run(8)
    const [name] = drawFlight(match).names()
    assert.ok(name.right < 475 - 50, `it ends at ${name.right}`)
  })

  it('are never written over each other on the radar', () => {
    const match = startAgainstThree()
    match.game.order({ type: 'radar', on: true })
    match.run(20)
    const { names, clashes } = drawRadar(match)
    assert.equal(names().length, 3)
    assert.deepEqual(clashes(), [])
  })

  it('can be clicked where they are written when only a direction is known', () => {
    const match = startAgainstThree()
    for (const ship of match.world.ships) {
      if (ship.team === 0) continue
      for (const component of ship.components) if (component.kind === 'radar') component.state.transmitting = true
    }
    match.run(10)
    const { names, clashes, spots } = drawRadar(match)
    assert.equal(names().length, 3)
    assert.deepEqual(clashes(), [])
    for (const { text, y } of names()) {
      const { id } = [...match.game.contacts.values()].find(({ name }) => name === text)!
      const spot = spots.find(({ contactId }) => contactId === id)
      assert.ok(spot && Math.abs(spot.y - y) < 1, `${text} is written at ${y} and clicked at ${spot?.y}`)
    }
  })
})

describe('names that stay where they are', () => {
  const name = (text: string, x: number, y: number, width = 40) => ({ text, x, y, width })

  it('are left out if another one is there already', () => {
    const names = [name('REACTOR', 100, 50), name('GYROS', 120, 55), name('TANK', 100, 64), name('RADAR', 145, 50)]
    assert.deepEqual(
      withRoom(names, 12).map(({ text }) => text),
      ['REACTOR', 'TANK', 'RADAR'],
    )
  })

  it('come first if they are first', () => {
    const names = [name('GYROS', 120, 55), name('REACTOR', 100, 50)]
    assert.deepEqual(
      withRoom(names, 12).map(({ text }) => text),
      ['GYROS'],
    )
  })
})

describe('the crosshair that shows where the ship was told to point', () => {
  const [WIDTH, HEIGHT] = [900, 600]
  /** Where it is drawn after a turn by some degrees to the left, and up. */
  const crosshair = (left: number, up: number, messagesPx = 0) => {
    const { game } = startMatch(12_000)
    const pose = { ...game.poseOf(game.piloted), orientation: { x: 0, y: 0, z: 0, w: 1 } }
    const turn = new THREE.Quaternion().setFromEuler(
      new THREE.Euler((up * Math.PI) / 180, (left * Math.PI) / 180, 0, 'YXZ'),
    )
    const camera = new THREE.PerspectiveCamera(50, WIDTH / HEIGHT)
    const record = recordDrawing(WIDTH, HEIGHT)
    const { x, y, z, w } = turn
    drawHud(record.drawing, { game, pose, commanded: { x, y, z, w }, target: null, camera, small: false, messagesPx })
    const all = record.crosses(COLORS.purple)
    assert.equal(all.length, 1, `${left} degrees to the left and ${up} up`)
    return all[0]
  }

  it('is on the nose when the ship points there already', () => {
    const { x, y } = crosshair(0, 0)
    assert.ok(Math.hypot(x - WIDTH / 2, y - HEIGHT / 2) < 1, `${x}, ${y}`)
  })

  it('is at the edge of the view on the side to turn to when it is out of view', () => {
    const near = 90
    const [left, right, above, below] = [crosshair(70, 0), crosshair(-70, 0), crosshair(0, 60), crosshair(0, -60)]
    assert.ok(left.x > 0 && left.x < near && Math.abs(left.y - HEIGHT / 2) < 1, `${left.x}, ${left.y}`)
    assert.ok(right.x < WIDTH && right.x > WIDTH - near && Math.abs(right.y - HEIGHT / 2) < 1)
    assert.ok(above.y > 0 && above.y < 1.5 * near && Math.abs(above.x - WIDTH / 2) < 1, `${above.x}, ${above.y}`)
    assert.ok(below.y < HEIGHT && below.y > HEIGHT - near && Math.abs(below.x - WIDTH / 2) < 1)
  })

  it('is on the view wherever the ship is told to point, also straight behind', () => {
    for (let left = -180; left <= 180; left += 15) {
      for (let up = -90; up <= 90; up += 15) {
        const { x, y } = crosshair(left, up)
        assert.ok(x > 10 && x < WIDTH - 10 && y > 10 && y < HEIGHT - 10, `${left}, ${up}: ${x}, ${y}`)
      }
    }
  })

  it('stays above the messages at the bottom', () => {
    const { y } = crosshair(20, -60, 120)
    assert.ok(y + 14 <= HEIGHT - 120, `at ${y}`)
  })

  it('never jumps where it leaves the view', () => {
    let before = crosshair(0, 5)
    for (let left = 0.5; left <= 175; left += 0.5) {
      const now = crosshair(left, 5)
      assert.ok(Math.hypot(now.x - before.x, now.y - before.y) < 40, `at ${left} degrees`)
      before = now
    }
  })
})
