import type { Vec3 } from '../math/vec3.ts'
import type { PassiveSensor } from '../sensors/readings.ts'
import type { Ship } from '../ship.ts'
import { type Classification, classify } from './classify.ts'
import { type Fix, isLost, type Track } from './picture.ts'

/** A signal as the player is allowed to see it: what was measured, and what the computer makes of it. Nothing else is ever sent. */
export interface Contact extends Classification {
  id: string
  /** Such as 'S04'. Null for anything that looks like a rock. */
  name: string | null
  firstSeen: number
  lastSeen: number
  /** Where it was then, if that was known. */
  seenAt: Vec3 | null
  /** A ship that has gone out of sight. Its position is a guess from now on. */
  lost: boolean
  fix: Fix | null
  /** Set while a lock radar is measuring it. `steady` means it has been measured for long enough to shoot by. */
  lock: {
    /** Numbers of the ships whose lock radars are pointing at it. */
    ships: number[]
    steady: boolean
  } | null
  /** A dead ship. */
  wrecked: boolean
  station: boolean
  /** The bulletin that says what it is. */
  bulletinId: number | null
  bearings: {
    /** Number of the ship that noticed it. */
    ship: number
    sensor: PassiveSensor
    origin: Vec3
    direction: Vec3
    errorRad: number
    time: number
  }[]
  /** The size of its echo, and the typical error of that. */
  crossSectionM2: number | null
  crossSectionErrorM2: number | null
}

/** Builds each field by name, so that nothing added to a track can reach the players by accident. */
export function toContact(track: Track, ships: readonly Ship[], now: number): Contact {
  const { fix, lock, echo } = track
  const numberOf = (shipId: number) => ships.find((ship) => ship.id === shipId)?.number ?? 0
  const { guess, signal, evidence } = classify(track)
  return {
    id: track.id,
    name: track.name,
    guess,
    signal,
    evidence,
    firstSeen: track.firstSeen,
    lastSeen: track.lastSeen,
    seenAt: track.seenAt,
    lost: isLost(track, now),
    fix: fix && {
      at: fix.at,
      position: fix.position,
      velocity: fix.velocity,
      acceleration: fix.acceleration,
      errorM: fix.errorM,
      errorAxis: fix.errorAxis,
      errorAcrossM: fix.errorAcrossM,
      velocityErrorMps: fix.velocityErrorMps,
      time: fix.time,
    },
    lock: lock && { ships: [...lock.echoes.keys()].map(numberOf).sort(), steady: lock.settled },
    wrecked: track.wrecked,
    station: track.station,
    bulletinId: track.bulletinId,
    bearings: track.bearings.map((bearing) => ({
      ship: numberOf(bearing.shipId),
      sensor: bearing.sensor,
      origin: bearing.origin,
      direction: bearing.direction,
      errorRad: bearing.errorRad,
      time: bearing.time,
    })),
    crossSectionM2: echo?.crossSectionM2 ?? null,
    crossSectionErrorM2: echo?.errorM2 ?? null,
  }
}
