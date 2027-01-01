import assert from 'node:assert/strict'
import type { Rock } from '../../src/sim/belt.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { forGuns } from '../../src/sim/components/kinds.ts'
import { createPicture, type TeamPicture, type Track } from '../../src/sim/computer/picture.ts'
import { fromAxisAngle, UP } from '../../src/sim/math/quat.ts'
import { moveOn } from '../../src/sim/math/motion.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { distance, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import { type Battlefield, runSensors } from '../../src/sim/sensors/runSensors.ts'
import { componentsOf, createShip, type Ship, type TeamId } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { createWorld, stepWorld, type World } from '../../src/sim/world.ts'

/** Ships and rocks to try things out on. */

export const DT = 0.05
export const KM = 1000
export const facingSouth = fromAxisAngle(UP, Math.PI)
export const facingEast = fromAxisAngle(UP, -Math.PI / 2)

let nextId = 1
export const ship = (team: TeamId, x: number, y: number, z: number, orientation?: Ship['orientation']): Ship =>
  createShip({ id: nextId++, team, number: nextId, design: BRAWLER, position: vec3(x, y, z), orientation })
export const rock = (id: number, position: Vec3, radiusM = 1000): Rock => ({
  ...{ id: String(id), position, radiusM },
  seed: 5,
})
export const rocksOf = ({ rocks }: Pick<Battlefield, 'rocks'>): Rock[] => [...rocks]

export const field = (ships: Ship[], rocks: Rock[] = [], seed = 42): Battlefield => ({
  seed,
  time: 0,
  rng: createRng(seed),
  ships,
  rocks,
  pictures: { 0: createPicture(0), 1: createPicture(1) },
})

/** Runs only the sensors and the computers, while every ship moves with its own steady acceleration. */
export function watch(battlefield: Battlefield, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    battlefield.time += DT
    for (const s of battlefield.ships) Object.assign(s, moveOn(s, DT))
    runSensors(battlefield, DT)
    each?.()
  }
}

export const transmit = (s: Ship, on = true): void => {
  componentsOf(s, 'radar')[0].state.transmitting = on
}
export const burn = (s: Ship, on = true): void =>
  componentsOf(s, 'thruster').forEach((thruster) => (thruster.state.thrustN = on ? 588_000 : 0))

export const tracks = (picture: TeamPicture): Track[] => [...picture.tracks.values()]

/** The signal that a team has for something, going by where it is and not by its name. */
export function trackOf(battlefield: Pick<Battlefield, 'pictures' | 'time'>, target: Ship): Track | undefined {
  const near = tracks(battlefield.pictures[target.team === 0 ? 1 : 0]).flatMap((track) => {
    if (track.fix) {
      const { position, velocity, at, errorM } = track.fix
      const now = moveOn({ position, velocity, acceleration: vec3(0, 0, 0) }, battlefield.time - at).position
      const offBy = distance(now, target.position)
      return offBy < 400 + 5 * errorM ? [{ track, offBy }] : []
    }
    const { origin, direction, errorRad } = track.bearings[0]
    const range = distance(origin, target.position)
    const offBy = distance(target.position, {
      x: origin.x + direction.x * range,
      y: origin.y + direction.y * range,
      z: origin.z + direction.z * range,
    })
    return offBy < range * (5 * errorRad + 0.02) ? [{ track, offBy }] : []
  })
  return near.sort((a, b) => a.offBy - b.offBy)[0]?.track
}

/** Runs a whole match for a while. */
export function run(world: World, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepWorld(world)
    each?.()
  }
}

/**
 * A match with one ship a side, facing each other with nothing in between. Their guns are off, so that a test only sees the
 * shots it asks for, unless `gunsOff` is false: then they are as they are at the start of a real match.
 */
export function duel(rangeM: number, { rocks = [] as Rock[], seed = 1, sideOn = false, gunsOff = true } = {}) {
  const world = createWorld(seed)
  const me = createShip({ id: 1, team: 0, number: 1, design: BRAWLER, position: vec3(0, 0, 0) })
  const them = createShip({
    id: 2,
    team: 1,
    number: 1,
    design: BRAWLER,
    position: vec3(0, 0, -rangeM),
    orientation: sideOn ? fromAxisAngle(UP, Math.PI / 2) : facingSouth,
  })
  world.ships = [me, them]
  world.rocks = rocks
  if (gunsOff) for (const each of world.ships) each.weaponsFree = forGuns(false)
  return { world, me, them }
}

/** Finds an enemy by radar and makes it the target, as a player would. */
export function designate(world: World, me: Ship, them: Ship): void {
  applyCommand(world, me.team, { type: 'radar', shipId: me.id, on: true })
  run(world, 6)
  applyCommand(world, me.team, { type: 'radar', shipId: me.id, on: false })
  const track = trackOf(world, them)
  assert.ok(track, 'the enemy was found')
  assert.ok(applyCommand(world, me.team, { type: 'target', shipId: me.id, contactId: track.id }))
}

/** Finds, designates and locks an enemy. */
export function engage(world: World, me: Ship, them: Ship): void {
  designate(world, me, them)
  assert.ok(applyCommand(world, me.team, { type: 'lock', shipId: me.id, on: true }))
  run(world, 6)
}

/** Mends everything, for a target that has to last for ever. */
export function patchUp(target: Ship): void {
  for (const component of target.components) {
    Object.assign(component, { integrity: 1, faults: [] })
    if (component.kind === 'tank') component.state.propellantKg = component.spec.capacityKg
    if (component.kind === 'coolant') component.state.waterKg = component.spec.capacityKg
  }
}
