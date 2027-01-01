import { blockingRock, type Rock, secondsToImpact } from '../belt.ts'
import { applyCommand, type Command } from '../commands.ts'
import { type ComponentKind, GUN_KINDS } from '../components/kinds.ts'
import { addScaled, cross, distance, normalize, scale, sub, type Vec3 } from '../math/vec3.ts'
import { SETTINGS } from '../settings.ts'
import { bestOf, componentsOf, intactShare, type Ship, type TeamId } from '../ship.ts'
import { deltaVLeft } from '../systems/thrusters.ts'
import { bigGunsOf, isArmed, isUsable } from '../weapons/fight.ts'
import type { Commander, World } from '../world.ts'
import { assess, type Enemy, shipsOf, type Situation } from './situation.ts'
import { hideout, placeOnHill } from './spots.ts'

/**
 * Plays one team of a battle. It gives the same commands as a player and knows no more than a player would. The plan is simple:
 * hold the hill from behind rocks, look for the enemy with short bursts of radar, and all go for the same ship once one is
 * near. A ship that is shot at dodges, and one that is badly hurt hides.
 *
 * It takes any ships. Those with a railgun shoot from far away, and those without guns are only there to hold the hill.
 */
export function createCommander(team: TeamId): Commander {
  const minds = new Map<number, Mind>()

  return {
    /** Call this before every step of the world. It thinks about each ship once a second. */
    think(world: World): void {
      const slot = world.tick % SETTINGS.ticksPerSecond
      const ships = shipsOf(world, team)
      const inTurn = ships.filter(({ number }) => ((number - 1) * THINKS_APART) % SETTINGS.ticksPerSecond === slot)
      if (ships.length === 0 || (slot !== 0 && inTurn.length === 0)) return
      const situation = assess(world, team)
      if (slot === 0) shareRadar(world, team, situation)
      for (const ship of inTurn) {
        let mind = minds.get(ship.id)
        if (!mind) {
          minds.set(ship.id, (mind = newMind()))
          getReady(world, team, ship)
        }
        direct(world, team, ship, mind, situation, minds)
      }
    },
  }
}

/** What it remembers about a ship from one thought to the next. */
interface Mind {
  /** Where the ship was told to wait. */
  place: Vec3 | null
  /** Whether that is a hiding place. */
  hides: boolean
  evadesUntil: number
  /** It won't dodge again before this. */
  calmUntil: number
  /** The enemy that this ship has already gone round. */
  flanked: string | null
  /** Since when it has been aiming its railgun, and when it may do so again. */
  snipesSince: number | null
  snipesAgainAt: number
}

const newMind = (): Mind => ({
  ...{ place: null, hides: false, evadesUntil: 0, calmUntil: 0, flanked: null },
  ...{ snipesSince: null, snipesAgainAt: 0 },
})

/** Ticks between thinking about one ship and the next. */
const THINKS_APART = 6

/** Radar is on for this long out of every so many seconds, and each time it is another ship's turn. */
const RADAR_ON_S = 5
const RADAR_EVERY_S = 14
/** Enemies further away than this are left alone, unless they are on the hill. */
const ATTACKS_WITHIN_M = 16_000
/** Below this share, a ship is too badly damaged to fight. */
const TOO_WEAK = 0.5
const EVADES_FOR_S = 7
const CALM_FOR_S = 14
/** With less than this left to change its speed by, it needs its fuel for other things than dodging. */
const SAVES_FUEL_BELOW_MPS = 700
/** With a chance this good of hitting, it is better to keep shooting than to dodge. */
const GOOD_CHANCE = 0.25
/** The ship that goes round the side starts from about this far away. */
const FLANKS_FROM_M = 9000

/**
 * From this far off, with no more than this much speed past each other, it stops manoeuvring and turns its nose to the enemy:
 * the autocannons only fire forward. Once it does that, it goes on a bit beyond these limits.
 */
const SHOOTS_FROM_M = 5000
const SHOOTS_BELOW_MPS = 350
const GOES_ON = 1.4
/** Stays far enough away that it needn't brake, with its tail to the enemy, all the way through the range of the guns. */
const STANDOFF_M = 3000
/** With its nose on the enemy it only drifts, so it has to leave off in time to go round a rock. */
const MINDS_ROCKS_S = 20

/** With a railgun it shoots from up to this far away. */
const SNIPES_WITHIN_M = 60_000
/** It starts to aim when the railgun has less than this left to charge. */
const NEARLY_CHARGED_S = 5
/** An enemy that was noticed no longer ago than this can still be found by the lock radar. */
const LOCKS_AFTER_S = 10
/** If it still has no better chance than this after so long, it gives up, and tries again after a while. */
const SNIPES_FOR_S = 25
const SNIPES_CHANCE = 0.2
const SNIPES_AGAIN_S = 30

/** How long it points its lock radar at a signal before it tries the next one. */
const FEELS_FOR_S = 6

/** What has to be switched on for a battle, if a design leaves it off. Lasers and machines can stay as they are. */
const FIGHTS_WITH: ReadonlySet<ComponentKind> = new Set<ComponentKind>([
  'computer',
  'gyro',
  'radar',
  'lockRadar',
  'passiveRadar',
  'infrared',
  ...GUN_KINDS,
])

type Order = Command extends infer C ? (C extends Command ? Omit<C, 'shipId'> : never) : never

/** Sets up a new ship for a battle, however its design leaves it. */
function getReady(world: World, team: TeamId, ship: Ship): void {
  const order = (command: Order) => applyCommand(world, team, { ...command, shipId: ship.id } as Command)
  for (const { kind, slot, enabled } of ship.components)
    if (!enabled && FIGHTS_WITH.has(kind)) order({ type: 'power', slot, on: true })
  for (const weapon of GUN_KINDS) if (!ship.weaponsFree[weapon]) order({ type: 'weapon', weapon, on: true })
  order({ type: 'radiators', deployed: true })
}

/** Only one ship transmits at a time, and never for long, because everyone can hear it. */
function shareRadar(world: World, team: TeamId, { time, ships: all }: Situation): void {
  const ships = all.filter((ship) => bestOf(ship, 'radar'))
  const round = Math.floor(time / RADAR_EVERY_S)
  const speaks = time > 3 && time % RADAR_EVERY_S < RADAR_ON_S ? ships[round % Math.max(1, ships.length)] : undefined
  for (const ship of ships) {
    const on = ship === speaks
    if (componentsOf(ship, 'radar').some((radar) => radar.state.transmitting !== on)) {
      applyCommand(world, team, { type: 'radar', shipId: ship.id, on })
    }
  }
}

function direct(
  world: World,
  team: TeamId,
  ship: Ship,
  mind: Mind,
  situation: Situation,
  minds: ReadonlyMap<number, Mind>,
): void {
  const { time, enemies, rocks } = situation
  const order = (command: Order) => applyCommand(world, team, { ...command, shipId: ship.id } as Command)
  const { nav } = ship

  const goTo = (place: Vec3) => {
    if (mind.place && distance(mind.place, place) < 500 && (nav.autopilot === 'go' || hasArrived(ship, place))) return
    mind.place = place
    order({ type: 'waypoint', position: place })
    order({ type: 'autopilot', mode: 'go' })
  }
  const target = pickTarget(ship, situation)
  if (target && mind.snipesSince === null && ship.targetId !== target.id)
    order({ type: 'target', contactId: target.id })
  if (enemies.length === 0) feelFor(ship, situation, order)

  // A ship that never had guns, or a lock radar, isn't worse off than when it started.
  const lostGuns = bigGunsOf(ship).length > 0 && !isArmed(ship)
  const lostLock = componentsOf(ship, 'lockRadar').length > 0 && !bestOf(ship, 'lockRadar')
  if (intactShare(ship) <= TOO_WEAK || lostGuns || lostLock) {
    // The turrets still fire at anything that follows it.
    if (!ship.weaponsFree.ciws) order({ type: 'weapon', weapon: 'ciws', on: true })
    if (enemies.length > 0) {
      const hidesAt = hideout(
        ship.position,
        enemies.map(({ position }) => position),
        rocks,
      )
      // Stay with one hiding place unless a better one is much nearer.
      if (!mind.place || !mind.hides || !isHiding(ship, mind.place, enemies) || nav.autopilot === 'off') goTo(hidesAt)
      mind.hides = true
      return
    }
    // With nobody about it is worth as much on the hill as any other ship when it comes to having more of them there.
  }

  if (time < mind.evadesUntil) return
  const underFire =
    (ship.lastHit !== null && time - ship.lastHit.time < 2) ||
    (ship.lockWarningS !== null && time - ship.lockWarningS < 1 && target !== null && rangeTo(ship, target) < 5000)
  const loaded = bigGunsOf(ship).filter((gun) => gun.state.reloadS < NEARLY_CHARGED_S)
  const chance = Math.max(0, ...loaded.map((gun) => gun.state.hitChance))
  if (underFire && time > mind.calmUntil && chance < GOOD_CHANCE && deltaVLeft(ship) > SAVES_FUEL_BELOW_MPS) {
    mind.evadesUntil = time + EVADES_FOR_S
    mind.calmUntil = time + EVADES_FOR_S + CALM_FOR_S
    order({ type: 'autopilot', mode: 'evade' })
    return
  }

  if (snipe(ship, mind, situation, order)) return
  if (target && componentsOf(ship, 'autocannon').some((gun) => isUsable(ship, gun))) {
    attack(ship, mind, target, situation, order)
    return
  }
  const threat = enemies.length > 0 ? middleOf(enemies) : enemySide(team)
  const taken = [...minds.values()].flatMap((other) => (other !== mind && other.place ? [other.place] : []))
  mind.hides = false
  const holds = mind.place && Math.hypot(mind.place.x, mind.place.z) <= SETTINGS.hill.radiusM
  if (!mind.place || !holds || (nav.autopilot === 'off' && !hasArrived(ship, mind.place))) {
    goTo(placeOnHill(ship.position, threat, rocks, taken, hasRailgun(ship)))
  }
}

/**
 * Finds out how far away a signal is by pointing the lock radar at it. A team that has no search radar, or lost it, would else
 * never know more than a direction, and so have nothing to attack.
 */
function feelFor(ship: Ship, situation: Situation, order: (command: Order) => boolean): void {
  const { ships, signals, time } = situation
  if (signals.length === 0 || !bestOf(ship, 'lockRadar') || ships.some((each) => bestOf(each, 'radar'))) return
  // Each time it tries another one, in case the last was too far away or behind a rock.
  const signal = signals[Math.floor(time / FEELS_FOR_S + ship.number) % signals.length]
  if (ship.targetId !== signal) order({ type: 'target', contactId: signal })
  if (componentsOf(ship, 'lockRadar').some((radar) => !radar.state.on)) order({ type: 'lock', on: true })
}

const hasRailgun = (ship: Ship): boolean => componentsOf(ship, 'railgun').some((gun) => isUsable(ship, gun))

/**
 * Aims a railgun at an enemy far away for as long as that has a point. Gives false when the ship has something better to do:
 * while the railgun charges, it goes on to the hill.
 */
function snipe(ship: Ship, mind: Mind, situation: Situation, order: (command: Order) => boolean): boolean {
  const { time, rocks } = situation
  const railguns = componentsOf(ship, 'railgun').filter((gun) => isUsable(ship, gun))
  const isCharged = railguns.some((gun) => gun.state.reloadS < NEARLY_CHARGED_S)
  const prey = isCharged && time >= mind.snipesAgainAt ? pickTarget(ship, situation, SNIPES_WITHIN_M) : null
  const canAim =
    prey !== null &&
    prey.silentS < LOCKS_AFTER_S &&
    !blockingRock(rocks, ship.position, prey.position) &&
    (secondsToImpact(rocks, ship.position, ship.velocity) ?? Infinity) > MINDS_ROCKS_S
  const since = mind.snipesSince ?? time
  const isPointless =
    time - since > SNIPES_FOR_S && Math.max(...railguns.map((gun) => gun.state.hitChance)) < SNIPES_CHANCE
  if (!canAim || isPointless) {
    if (mind.snipesSince !== null) order({ type: 'lock', on: false })
    if (isPointless) mind.snipesAgainAt = time + SNIPES_AGAIN_S
    mind.snipesSince = null
    return false
  }
  mind.snipesSince = since
  mind.place = null
  if (ship.targetId !== prey.id) order({ type: 'target', contactId: prey.id })
  if (!isAiming(ship)) order({ type: 'noseOn', on: true })
  if (componentsOf(ship, 'lockRadar').some((radar) => !radar.state.on)) order({ type: 'lock', on: true })
  return true
}

/**
 * Goes for an enemy. The odd ships catch up with it and stay on it, and the even ones come round the side and fly past. All of
 * them turn their nose to it and shoot as soon as they are near enough.
 */
function attack(
  ship: Ship,
  mind: Mind,
  target: Enemy,
  { ships, rocks }: Situation,
  order: (command: Order) => boolean,
): void {
  const { nav } = ship
  const range = rangeTo(ship, target)
  const flanks = ship.number % 2 === 0 && ships.length > 1
  if (flanks && mind.flanked !== target.id && range > FLANKS_FROM_M) {
    const side = normalize(cross(sub(target.position, ship.position), { x: 0, y: 1, z: 0 }))
    const place = addScaled(target.position, side, FLANKS_FROM_M * 0.7)
    if (nav.autopilot === 'go' && mind.place && distance(mind.place, place) < 3000) return
    mind.place = place
    order({ type: 'waypoint', position: place })
    order({ type: 'autopilot', mode: 'go' })
    return
  }
  mind.flanked = target.id
  mind.place = null
  if (canShoot(ship, target, range, rocks)) {
    if (!isAiming(ship)) order({ type: 'noseOn', on: true })
    if (!ship.weaponsFree.ciws) order({ type: 'weapon', weapon: 'ciws', on: true })
    if (componentsOf(ship, 'lockRadar').some((radar) => !radar.state.on)) order({ type: 'lock', on: true })
    return
  }
  if (nav.settings.standoffM !== STANDOFF_M) {
    order({ type: 'autopilotSettings', settings: { ...nav.settings, standoffM: STANDOFF_M } })
  }
  const mode = flanks ? 'flyby' : 'intercept'
  if (nav.autopilot !== mode) order({ type: 'autopilot', mode })
}

const isAiming = ({ nav }: Ship): boolean => nav.autopilot === 'off' && nav.pointing === 'target'

/** Whether to leave the flying and keep the nose on an enemy. */
function canShoot(ship: Ship, target: Enemy, range: number, rocks: readonly Rock[]): boolean {
  const more = isAiming(ship) ? GOES_ON : 1
  if (target.silentS > 4 || range > SHOOTS_FROM_M * more) return false
  if (distance(target.velocity, ship.velocity) > SHOOTS_BELOW_MPS * more) return false
  return (secondsToImpact(rocks, ship.position, ship.velocity) ?? Infinity) > MINDS_ROCKS_S
}

/**
 * The enemy to go for. All ships prefer the same one, the nearest to all of them together, unless another is much nearer to
 * this ship.
 */
function pickTarget(ship: Ship, { enemies, ships }: Situation, withinM = ATTACKS_WITHIN_M): Enemy | null {
  const centre = middleOf(ships)
  let best: Enemy | null = null
  let lowest = Infinity
  for (const enemy of enemies) {
    const range = rangeTo(ship, enemy)
    const onHill = Math.hypot(enemy.position.x, enemy.position.z) < SETTINGS.hill.radiusM
    if (range > withinM * (onHill ? 1.5 : 1)) continue
    const cost =
      range + distance(enemy.position, centre) + 200 * enemy.silentS - (enemy.id === ship.targetId ? 2500 : 0)
    if (cost < lowest) [best, lowest] = [enemy, cost]
  }
  return best
}

const rangeTo = (ship: Ship, enemy: Enemy): number => distance(ship.position, enemy.position)

const hasArrived = (ship: Ship, place: Vec3): boolean => distance(ship.position, place) < 400

/** Whether a hiding place still has the enemy at a distance. */
const isHiding = (ship: Ship, place: Vec3, enemies: readonly Enemy[]): boolean =>
  enemies.every((enemy) => distance(enemy.position, place) > 2500) && distance(ship.position, place) < 20_000

const middleOf = (things: readonly { position: Vec3 }[]): Vec3 =>
  scale(
    things.reduce((sum, { position }) => addScaled(sum, position, 1), { x: 0, y: 0, z: 0 }),
    1 / Math.max(1, things.length),
  )

/** Until the enemy is found, it is safest to assume that they are still where they started. */
const enemySide = (team: TeamId): Vec3 => ({ x: 0, y: 0, z: ((team === 0 ? -1 : 1) * SETTINGS.startGapM) / 2 })
