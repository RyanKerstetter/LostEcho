import { secondsToImpact } from '../belt.ts'
import type { Component, GunKind } from '../components/kinds.ts'
import { applyHit, type HitReport } from '../damage/hits.ts'
import type { DamageEntry } from '../damage/integrity.ts'
import { unrotate } from '../math/quat.ts'
import { add, addScaled, dot, length, scale, sub, type Vec3 } from '../math/vec3.ts'
import type { Battlefield } from '../sensors/runSensors.ts'
import type { Ship, TeamId } from '../ship.ts'

/** Something fired from a gun. It flies straight, because there is no air and hardly any gravity in the belt. */
export interface Shell {
  id: number
  weapon: GunKind
  /** The ship that fired it. */
  shipId: number
  team: TeamId
  /** More than one for guns that fire too fast to follow every round. */
  rounds: number
  spec: Component<GunKind>['spec']
  /** Where and when it left the gun. */
  origin: Vec3
  firedAt: number
  velocity: Vec3
  /** When it hits a rock or blows itself up, if it doesn't hit a ship first. */
  endsAt: number
  /** Ships it can no longer hit, because it has gone past them. */
  passed: number[]
}

export interface ShellHit {
  id: number
  time: number
  shellId: number
  weapon: GunKind
  /** The team and ship that fired it, and the ship it hit. */
  team: TeamId
  shipId: number
  victimId: number
  position: Vec3
  outcome: Exclude<HitReport['outcome'], 'missed'>
  /** What it did to each component. */
  damaged: DamageEntry[]
}

/** Every shell in flight, and the latest hits. */
export interface Gunfire {
  shells: Shell[]
  hits: ShellHit[]
  shellCount: number
  hitCount: number
}

export const createGunfire = (): Gunfire => ({ shells: [], hits: [], shellCount: 0, hitCount: 0 })

/** Hits are kept this long, so that every player can be told about them. */
const HITS_LAST_S = 5

export const shellPosition = (shell: Pick<Shell, 'origin' | 'velocity' | 'firedAt'>, time: number): Vec3 =>
  addScaled(shell.origin, shell.velocity, time - shell.firedAt)

type Fight = Battlefield & { gunfire: Gunfire }

export function launch(
  { time, rocks, gunfire }: Fight,
  ship: Ship,
  gun: Component<GunKind>,
  origin: Vec3,
  direction: Vec3,
  rounds: number,
): void {
  const { spec, kind } = gun
  const velocity = add(ship.velocity, scale(direction, spec.muzzleVelocityMps))
  const rockAfterS = secondsToImpact(rocks, origin, velocity, spec.shellLastsS) ?? Infinity
  gunfire.shells.push({
    id: ++gunfire.shellCount,
    weapon: kind,
    shipId: ship.id,
    team: ship.team,
    rounds,
    spec,
    origin,
    firedAt: time,
    velocity,
    endsAt: time + Math.min(spec.shellLastsS, rockAfterS),
    passed: [ship.id],
  })
}

/** Moves every shell on, and works out what each one hits. A shell can hit any ship but the one that fired it. */
export function runShells(battlefield: Fight): void {
  const { gunfire, time } = battlefield
  gunfire.hits = gunfire.hits.filter((hit) => time - hit.time <= HITS_LAST_S)
  gunfire.shells = gunfire.shells.filter((shell) => !hitsShip(battlefield, shell) && time < shell.endsAt)
}

function hitsShip({ gunfire, ships, time, rng }: Fight, shell: Shell): boolean {
  const position = shellPosition(shell, time)
  for (const ship of ships) {
    if (shell.passed.includes(ship.id)) continue
    // Seen from the ship, the shell flies in a straight line. It can only hit as it comes closest to the ship's centre.
    const offset = sub(position, ship.position)
    const speed = sub(shell.velocity, ship.velocity)
    const closestIn = -dot(offset, speed) / dot(speed, speed)
    if (closestIn > 0) continue
    shell.passed.push(ship.id)
    if (time + closestIn > shell.endsAt || time + closestIn < shell.firedAt) continue
    const closest = addScaled(offset, speed, closestIn)
    if (length(closest) > ship.design.radiusM) continue

    const { spec, rounds } = shell
    const direction = scale(speed, 1 / length(speed))
    const report = applyHit(
      ship,
      {
        from: unrotate(ship.orientation, addScaled(closest, direction, -2 * ship.design.radiusM)),
        direction: unrotate(ship.orientation, direction),
        energyJ: rounds * 0.5 * spec.roundKg * dot(speed, speed),
        burstJ: rounds * spec.burstJ,
        penetrationMm: spec.penetrationMm,
      },
      rng,
    )
    if (report.outcome === 'missed') continue
    ship.lastHit = { time, from: scale(direction, -1), weapon: shell.weapon }
    gunfire.hits.push({
      id: ++gunfire.hitCount,
      time,
      shellId: shell.id,
      weapon: shell.weapon,
      team: shell.team,
      shipId: shell.shipId,
      victimId: ship.id,
      position: add(ship.position, closest),
      outcome: report.outcome,
      damaged: report.damaged,
    })
    return true
  }
  return false
}
