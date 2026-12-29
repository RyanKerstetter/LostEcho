import { type Rock, secondsToImpact } from '../belt.ts'
import { applyCommand, type Command } from '../commands.ts'
import { addScaled, cross, distance, normalize, scale, sub, type Vec3 } from '../math/vec3.ts'
import { SETTINGS } from '../settings.ts'
import { bestOf, componentsOf, intactShare, type Ship, type TeamId } from '../ship.ts'
import type { World } from '../world.ts'
import { assess, type Enemy, type Situation } from './situation.ts'
import { hideout, placeOnHill } from './spots.ts'

/**
 * Plays one team. It gives the same commands as a player and knows no more than a player would. The plan is simple: hold the
 * hill from behind rocks, look for the enemy with short bursts of radar, and all go for the same ship once one is near. A ship
 * that is shot at dodges, and one that is badly hurt hides.
 */
export function createCommander(team: TeamId) {
  const minds = new Map<number, Mind>()

  return {
    /** Call this before every step of the world. It thinks once a second, and about one ship at a time. */
    think(world: World): void {
      const slot = world.tick % SETTINGS.ticksPerSecond
      const turn = THINKS_AT.indexOf(slot)
      if (turn < 0) return
      const situation = assess(world, team)
      const ship = situation.ships.find(({ number }) => number === turn + 1)
      if (turn === 0) shareRadar(world, team, situation)
      if (!ship) return
      let mind = minds.get(ship.id)
      if (!mind) minds.set(ship.id, (mind = { place: null, hides: false, evadesUntil: 0, calmUntil: 0, flanked: null }))
      direct(world, team, ship, mind, situation, minds)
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
}

const THINKS_AT = [0, 6, 12]

/** Radar is on for this long out of every so many seconds, and each time it is another ship's turn. */
const RADAR_ON_S = 5
const RADAR_EVERY_S = 14
/** Enemies further away than this are left alone, unless they are on the hill. */
const ATTACKS_WITHIN_M = 16_000
/** Below this share, a ship is too badly damaged to fight. */
const TOO_WEAK = 0.5
const EVADES_FOR_S = 7
const CALM_FOR_S = 14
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

type Order = Command extends infer C ? (C extends Command ? Omit<C, 'shipId'> : never) : never

/** Only one ship transmits at a time, and never for long, because everyone can hear it. */
function shareRadar(world: World, team: TeamId, { time, ships }: Situation): void {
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
  if (target && ship.targetId !== target.id) order({ type: 'target', contactId: target.id })

  const canFight = intactShare(ship) > TOO_WEAK && bestOf(ship, 'autocannon') && bestOf(ship, 'lockRadar')
  if (!canFight) {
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
  const chance = Math.max(0, ...componentsOf(ship, 'autocannon').map((gun) => gun.state.hitChance))
  if (underFire && time > mind.calmUntil && chance < GOOD_CHANCE) {
    mind.evadesUntil = time + EVADES_FOR_S
    mind.calmUntil = time + EVADES_FOR_S + CALM_FOR_S
    order({ type: 'autopilot', mode: 'evade' })
    return
  }

  if (target) {
    attack(ship, mind, target, situation, order)
    return
  }
  const threat = enemies.length > 0 ? middleOf(enemies) : enemySide(team)
  const taken = [...minds.values()].flatMap((other) => (other !== mind && other.place ? [other.place] : []))
  mind.hides = false
  const holds = mind.place && Math.hypot(mind.place.x, mind.place.z) <= SETTINGS.hill.radiusM
  if (!mind.place || !holds || (nav.autopilot === 'off' && !hasArrived(ship, mind.place))) {
    goTo(placeOnHill(ship.position, threat, rocks, taken))
  }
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
function pickTarget(ship: Ship, { enemies, ships }: Situation): Enemy | null {
  const centre = middleOf(ships)
  let best: Enemy | null = null
  let lowest = Infinity
  for (const enemy of enemies) {
    const range = rangeTo(ship, enemy)
    const onHill = Math.hypot(enemy.position.x, enemy.position.z) < SETTINGS.hill.radiusM
    if (range > ATTACKS_WITHIN_M * (onHill ? 1.5 : 1)) continue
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
