import { blockingRock, type Rock, rocksNear } from './belt.ts'
import { FAULTS, type FaultId } from './components/faults.ts'
import type { Component } from './components/kinds.ts'
import type { Chart, KnownRock } from './computer/chart.ts'
import { FORWARD, fromAxisAngle, lookAlong, type Quat, rotate, UP } from './math/quat.ts'
import { addScaled, distance, normalize, scale, sub, type Vec3 } from './math/vec3.ts'
import { MINERALS, type Mix, mixOf, onlyResources, RESOURCES_EACH, resourcesIn } from './minerals.ts'
import { isOutsideBelt, OpenBelt } from './openBelt.ts'
import {
  attempt,
  byType,
  fields,
  flag,
  list,
  nullable,
  number,
  object,
  oneOf,
  optional,
  type Reader,
  refuse,
  text,
  whole,
} from './reading.ts'
import { type AutopilotSettings, createShip, isStation, type Ship, type TeamId } from './ship.ts'
import type { Blueprint } from './ships/blueprint.ts'
import { canStillFly, shipProblems } from './ships/checks.ts'
import { designFor } from './ships/compile.ts'
import { blueprint, fireFromM as gunRanges, weaponsFree as gunSwitches } from './ships/read.ts'
import { type CargoItem, firstAmmo, hasCartridge, loadRounds, MATERIALS, roundsLeft } from './systems/cargo.ts'
import type { Job } from './systems/industry.ts'
import { facingSun, isInShadow } from './systems/solar.ts'
import { clearOfRocks } from './systems/steering.ts'
import type { World } from './world.ts'

/** Ships that come and go: where a new one appears, and how one is saved. */

/** Free space around a new ship, up to the nearest rock and the nearest other ship. */
const CLEAR_OF_ROCKS_M = 250
const CLEAR_OF_SHIPS_M = 300
/** How far away from its rock the first ship starts, and how far off to the side of its nose the rock is. */
const STARTS_FROM_ROCK_M = 1000
const ROCK_TO_THE_SIDE_RAD = 0.7
/** A good rock to start beside: big enough to see, and small enough to go round. */
const START_ROCK_M = [80, 700]
/** Rocks this near to where a ship is to start are considered. */
const LOOKS_WITHIN_M = 200_000
/** Another ship for the same team appears this far away, and an enemy this far ahead. */
const BESIDE_M = [400, 600, 900, 1300, 1800]
const AHEAD_M = [8000, 7000, 9500, 11_000]
/** A station needs more room. */
const STATION_BESIDE_M = [1500, 2200, 3200, 4500, 6000]

const STILL: Vec3 = { x: 0, y: 0, z: 0 }

export interface Place {
  position: Vec3
  orientation: Quat
  velocity: Vec3
}

export interface NewcomerOptions {
  plans: Blueprint
  team: TeamId
  /** It appears beside this ship if that is on the same team, and some way ahead of it if it is an enemy. */
  near: Ship | null
  /** Without a ship to be near to, it appears beside a rock not far from here, and at least this far from every other ship. */
  around?: Vec3
  awayFromOthersM?: number
}

/** Adds a ship. Gives null if the design has something wrong with it, or if its team has as many ships as it may have. */
export function spawnShip(
  world: World,
  { plans, team, near, around = STILL, awayFromOthersM = CLEAR_OF_SHIPS_M }: NewcomerOptions,
): Ship | null {
  if (!hasRoomFor(world, team, plans) || shipProblems(plans).length > 0) return null
  const station = plans.hull.station === true
  const radiusM = station ? designFor(plans).radiusM : 0
  const place = near
    ? near.team === team
      ? beside(world, near, station ? STATION_BESIDE_M : BESIDE_M, radiusM)
      : ahead(world, near)
    : besideRock(world, around, awayFromOthersM)
  return station
    ? placeStation(world, plans, team, place.position)
    : addShip(world, plans, team, freeNumber(world, team), place)
}

/** Whether a team may have one more of these. Wrecks count too. */
export function hasRoomFor(
  { ships, shipsPerTeam, stationsPerTeam }: World,
  team: TeamId,
  { hull }: Blueprint,
): boolean {
  const station = hull.station === true
  const alike = ships.filter((ship) => ship.team === team && isStation(ship) === station)
  return alike.length < (station ? stationsPerTeam : shipsPerTeam)
}

/** Puts a station somewhere, at rest and with its panels to the sun. */
export function placeStation(world: World, plans: Blueprint, team: TeamId, position: Vec3): Ship {
  const place = { position, orientation: lookAlong(FORWARD), velocity: STILL }
  const station = addShip(world, plans, team, freeNumber(world, team), place)
  station.orientation = station.nav.targetOrientation = facingSun(station, world.sun) ?? station.orientation
  return station
}

function addShip(world: World, plans: Blueprint, team: TeamId, number: number, place: Place): Ship {
  const id = 1 + Math.max(0, ...world.ships.map((ship) => ship.id), ...world.plans.keys())
  const { position, orientation, velocity } = place
  const ship = createShip({ id, team, number, design: designFor(plans), position, orientation })
  ship.velocity = velocity
  if (isStation(ship)) ship.inShadow = isInShadow(world, position)
  world.ships.push(ship)
  world.plans.set(id, plans)
  return ship
}

/** Fills up everything that a ship uses up while it flies. What was shot to pieces stays that way. */
export function refillShip(ship: Ship): void {
  for (const component of ship.components) {
    if (component.integrity <= 0) continue
    if (component.kind === 'tank') component.state.propellantKg = component.spec.capacityKg
    if (component.kind === 'coolant') component.state.waterKg = component.spec.capacityKg
    if (component.kind === 'battery') component.state.chargeJ = component.spec.capacityJ
    if (component.kind === 'reactor') component.state.uraniumKg = component.spec.coreKg
  }
  const parts = ship.components.map(({ spec }) => spec)
  for (const { calibreMm, rounds } of firstAmmo(parts, ship.design.start.ammo))
    loadRounds(ship, calibreMm, rounds - roundsLeft(ship, calibreMm))
}

/** The lowest number that no ship of a team has. */
export function freeNumber({ ships }: World, team: TeamId): number {
  const taken = new Set(ships.filter((ship) => ship.team === team).map((ship) => ship.number))
  let free = 1
  while (taken.has(free)) free++
  return free
}

function isClear({ rocks, ships }: World, place: Vec3, awayFromShipsM = CLEAR_OF_SHIPS_M, radiusM = 0): boolean {
  for (const rock of rocksNear(rocks, place, 5000))
    if (distance(rock.position, place) <= rock.radiusM * 1.4 + CLEAR_OF_ROCKS_M + radiusM) return false
  return ships.every((ship) => distance(ship.position, place) > awayFromShipsM)
}

/** A place in the open with a rock in sight, as near as possible to where a ship is wanted. */
function besideRock(world: World, around: Vec3, awayFromOthersM: number): Place {
  loadToo(world, around)
  const good = ({ radiusM }: Rock) => radiusM > START_ROCK_M[0] && radiusM < START_ROCK_M[1]
  const rocks = [...rocksNear(world.rocks, around, LOOKS_WITHIN_M)]
    .filter(good)
    .sort((a, b) => distance(a.position, around) - distance(b.position, around))
  for (const rock of rocks)
    for (let i = 0; i < 12; i++) {
      const outwards = rotate(fromAxisAngle(UP, (i * Math.PI) / 6), FORWARD)
      const position = addScaled(rock.position, outwards, rock.radiusM * 1.4 + STARTS_FROM_ROCK_M)
      if (!isClear(world, position, awayFromOthersM)) continue
      const nose = rotate(fromAxisAngle(UP, ROCK_TO_THE_SIDE_RAD), scale(outwards, -1))
      return { position, orientation: lookAlong(nose), velocity: STILL }
    }
  return {
    position: clearOfRocks(rocksNear(world.rocks, around, 5000), around, around),
    orientation: lookAlong(FORWARD),
    velocity: STILL,
  }
}

/** The first place near another that has nothing within this distance. */
export function openPlace(world: World, near: Vec3, clearM: number): Vec3 {
  loadToo(world, near)
  for (let i = 0; i < 2000; i++) {
    // Outwards along a spiral.
    const outM = 1500 * Math.sqrt(i)
    const place = addScaled(near, rotate(fromAxisAngle(UP, 2.4 * i), FORWARD), outM)
    if (isClear(world, place, CLEAR_OF_SHIPS_M + clearM, clearM)) return place
  }
  return near
}

/** Makes sure that the rocks round a place are there, although there is no ship there yet. */
function loadToo({ rocks, ships }: World, place: Vec3): void {
  if (rocks instanceof OpenBelt) rocks.loadAround([...ships.map(({ position }) => position), place])
}

function beside(
  world: World,
  { position, orientation, velocity }: Ship,
  distancesM: readonly number[],
  radiusM: number,
): Place {
  const ways = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [1, 1, 0],
    [-1, 1, 0],
    [1, -1, 0],
    [-1, -1, 0],
    [0, 0, 1],
  ]
  for (const away of distancesM)
    for (const [x, y, z] of ways) {
      const place = addScaled(position, rotate(orientation, normalize({ x, y, z })), away)
      if (isClear(world, place, CLEAR_OF_SHIPS_M + radiusM, radiusM)) return { position: place, orientation, velocity }
    }
  return { ...besideRock(world, position, CLEAR_OF_SHIPS_M), velocity }
}

function ahead(world: World, near: Ship): Place {
  const nose = rotate(near.orientation, FORWARD)
  const facing = (position: Vec3): Place => ({
    position,
    orientation: lookAlong(normalize(sub(near.position, position))),
    velocity: near.velocity,
  })
  for (const inSight of [true, false])
    for (let turn = 0; turn <= 12; turn++) {
      // Straight ahead, and then further and further off to either side.
      const angle = (turn % 2 === 0 ? 1 : -1) * Math.ceil(turn / 2) * (Math.PI / 12)
      for (const away of AHEAD_M) {
        const place = addScaled(near.position, rotate(fromAxisAngle(UP, angle), nose), away)
        if (isClear(world, place) && !(inSight && blockingRock(world.rocks, near.position, place))) return facing(place)
      }
    }
  return facing(besideRock(world, near.position, CLEAR_OF_SHIPS_M).position)
}

export function removeShip(world: World, shipId: number): boolean {
  const at = world.ships.findIndex(({ id }) => id === shipId)
  if (at < 0) return false
  world.ships.splice(at, 1)
  world.plans.delete(shipId)
  for (const picture of Object.values(world.pictures)) picture.inSight.delete(shipId)
  return true
}

type SavedState = Pick<
  Ship,
  'number' | 'position' | 'velocity' | 'orientation' | 'angularVelocity' | 'weaponsFree' | 'fireFromM' | 'destroyed'
>

/** A ship as it is saved. */
export interface SavedShip extends SavedState {
  plans: Blueprint
  waypoint: Vec3 | null
  mining?: Ship['mining']
  jobs?: Job[]
  autopilot: AutopilotSettings
  components: Record<string, SavedComponent>
}

type SavedComponent = Pick<
  Component,
  'integrity' | 'temperatureK' | 'enabled' | 'tripped' | 'faults' | 'leaksFrom' | 'state'
>

/** Gives null for a ship that wasn't built from a blueprint, because then there is no way to build it again. */
export function saveShip({ plans }: World, ship: Ship): SavedShip | null {
  const { number, position, velocity, orientation, angularVelocity } = ship
  const { weaponsFree, fireFromM, destroyed, nav, components } = ship
  const own = plans.get(ship.id)
  if (!own) return null
  return {
    ...{ number, position, velocity, orientation, angularVelocity },
    ...{ weaponsFree, fireFromM, destroyed },
    plans: own,
    waypoint: nav.waypoint,
    mining: ship.mining,
    jobs: ship.jobs,
    autopilot: nav.settings,
    components: Object.fromEntries(
      components.map(({ slot, integrity, temperatureK, enabled, tripped, faults, leaksFrom, state }) => [
        slot,
        { integrity, temperatureK, enabled, tripped, faults, leaksFrom, state } as SavedComponent,
      ]),
    ),
  }
}

/** Far enough for the whole of the real asteroid belt. */
const FARTHEST_M = 1e12
const metres = number(-FARTHEST_M, FARTHEST_M)
export const vector = object<Vec3>({ x: metres, y: metres, z: metres })
const turn = object<Quat>({ x: metres, y: metres, z: metres, w: metres })
export const anything: Reader<unknown> = (value) => value

const job = object<Job>({
  id: whole(1, 1e9),
  recipe: oneOf(['refine', 'fuel']),
  input: text(80),
  lanes: whole(1, 1000),
  leftKg: nullable(number(0, 1e12)),
  doneKg: number(0, 1e15),
})

const savedShip = attempt(
  object<Omit<SavedShip, 'components'> & { components: unknown }>({
    number: number(1, 1000),
    position: vector,
    velocity: vector,
    orientation: turn,
    angularVelocity: vector,
    weaponsFree: gunSwitches,
    fireFromM: gunRanges,
    destroyed: flag,
    plans: blueprint,
    waypoint: nullable(vector),
    // Ships from before there were lasers don't have this.
    mining: optional(nullable(object({ rockId: text(64), position: vector }))),
    jobs: optional(list(job, 100)),
    autopilot: object<AutopilotSettings>({
      topSpeedMps: nullable(metres),
      stopAtWaypoint: flag,
      flybySpeedMps: metres,
      flybyDistanceM: metres,
      standoffM: metres,
    }),
    components: anything,
  }),
)

/** Puts a saved ship back where it was. Gives null if it can't be read, or can't be built any more. */
export function reviveShip(world: World, team: TeamId, saved: unknown): Ship | null {
  const from = savedShip(saved)
  if (!from || !canStillFly(from.plans)) return null
  const { plans, number: known, velocity, orientation, waypoint, autopilot, components } = from
  const { weaponsFree, fireFromM, destroyed, angularVelocity } = from
  const taken = world.ships.some((ship) => ship.team === team && ship.number === known)
  loadToo(world, from.position)
  // The rocks of a newer version may be somewhere else.
  const position = clearOfRocks(rocksNear(world.rocks, from.position, 5000), from.position, from.position)
  const ship = addShip(world, plans, team, taken ? freeNumber(world, team) : known, { position, orientation, velocity })
  Object.assign(ship, { weaponsFree, fireFromM, destroyed, angularVelocity })
  ship.nav.waypoint = waypoint
  ship.mining = from.mining ?? null
  ship.jobs = from.jobs ?? []
  ship.nav.settings = autopilot
  ship.nav.targetOrientation = orientation
  const states = (typeof components === 'object' && components !== null ? components : {}) as Record<string, unknown>
  for (const component of ship.components) reviveComponent(component, states[component.slot])
  renewOre(world, ship)
  return ship
}

const share = number(0, 1)
/** Ore from before there were so many minerals has none of the new ones. */
export const mix: Reader<Mix> = (value) => {
  const from = fields(value)
  return mixOf(Object.fromEntries(MINERALS.map((mineral) => [mineral, share(from[mineral] ?? 0)])))
}
/** Until the end of 2026 every asteroid had a bit of everything in it. */
const isOld = (of: Mix): boolean => resourcesIn(of).length > RESOURCES_EACH

/** Puts a rock on a chart. What was found out about it while there was more in it is what it has now. */
export function chartRock({ rocks }: World, chart: Chart, rock: KnownRock): void {
  // There used to be rocks higher up in the belt than there are now.
  if (rocks instanceof OpenBelt && isOutsideBelt(rock) && !rocks.find(rock.id)) return
  const now = rock.survey && isOld(rock.survey.mix) && rocks instanceof OpenBelt ? rocks.find(rock.id) : undefined
  const survey = now ? { mix: now.mix, massKg: now.massKg, takenKg: now.takenKg } : rock.survey
  chart.put({ ...rock, survey: survey && isOld(survey.mix) ? null : survey })
}

/** The same for ore. That of a rock which can't be found keeps what there is most of in it. */
function renewOre({ rocks }: World, { components }: Ship): void {
  for (const component of components)
    if (component.kind === 'cargo')
      for (const item of component.state.items)
        if (item.type === 'ore' && isOld(item.mix))
          item.mix = (rocks instanceof OpenBelt && rocks.find(item.rockId)?.fresh) || onlyResources(item.mix)
}

const calibre: Reader<number> = (value) => (hasCartridge(number()(value)) ? (value as number) : refuse())
const cargoItem = byType<CargoItem>({
  ammo: { calibreMm: calibre, rounds: number(0, 1e9) },
  material: { material: oneOf(MATERIALS), kg: number(0, 1e12) },
  ore: { rockId: text(64), mix, kg: number(0, 1e12) },
})
const savedItems = attempt(list(attempt(cargoItem), 10_000))

function reviveComponent(component: Component, saved: unknown): void {
  const { integrity, temperatureK, enabled, tripped, state } = component
  const known = adopt({ integrity, temperatureK, enabled, tripped, state }, saved)
  Object.assign(component, known, { integrity: Math.max(0, Math.min(1, known.integrity)) })
  const { faults, leaksFrom } = (saved ?? {}) as Partial<SavedComponent>
  if (Array.isArray(faults)) component.faults = faults.filter((id): id is FaultId => Object.hasOwn(FAULTS, id))
  if (component.lines.some(({ id }) => id === leaksFrom)) component.leaksFrom = leaksFrom as string
  if (component.kind === 'battery')
    component.state.chargeJ = Math.min(component.state.chargeJ, component.spec.capacityJ)
  if (component.kind === 'tank')
    component.state.propellantKg = Math.min(component.state.propellantKg, component.spec.capacityKg)
  if (component.kind === 'coolant')
    component.state.waterKg = Math.min(component.state.waterKg, component.spec.capacityKg)
  if (component.kind === 'cargo') {
    const items = (saved as { state?: { items?: unknown } } | undefined)?.state?.items
    // A hold of an older version of the game has nothing in it to read, and keeps what a new one starts with.
    if (items !== undefined) component.state.items = (savedItems(items) ?? []).filter((item) => item !== null)
  }
}

/** Takes over whatever in `saved` has the same shape as what is there now. */
function adopt<T>(now: T, saved: unknown): T {
  if (typeof now === 'number' || now === null)
    return (Number.isFinite(saved) || (now === null && saved === null) ? saved : now) as T
  if (typeof now !== 'object') return (typeof saved === typeof now ? saved : now) as T
  const from = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<string, unknown>
  if (Array.isArray(now)) return now.map((item, i) => adopt(item, from[i])) as T
  return Object.fromEntries(Object.entries(now).map(([key, value]) => [key, adopt(value, from[key])])) as T
}
