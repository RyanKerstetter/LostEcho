import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as THREE from 'three'
import { drawHud } from '../../src/client/flight/hud.ts'
import { drawMap } from '../../src/client/radar/drawMap.ts'
import { createMapView } from '../../src/client/radar/mapView.ts'
import { findTarget } from '../../src/client/targeting.ts'
import { add, vec3 } from '../../src/sim/math/vec3.ts'
import { createShip } from '../../src/sim/ship.ts'
import { recordDrawing } from './drawing.ts'
import { startMatch } from './match.ts'

/** A match with three enemy ships close together, straight ahead. */
function startAgainstThree() {
  const match = startMatch(12_000)
  for (const number of [2, 3]) {
    const position = add(match.theirs.position, vec3(60 * number, 0, 0))
    match.world.ships.push(createShip({ id: 90 + number, team: 1, number, design: 'brawler', position }))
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
  const layers = { echo: true, radio: true, infrared: true, rocks: true }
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
