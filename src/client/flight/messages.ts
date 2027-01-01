import { LARGEST_ROCK_M, LARGEST_SURFACE, secondsToImpact } from '../../sim/belt.ts'
import { faultTotal } from '../../sim/components/condition.ts'
import type { Component } from '../../sim/components/kinds.ts'
import { headingOf } from '../../sim/math/quat.ts'
import { length } from '../../sim/math/vec3.ts'
import { componentsOf, isStation, type Ship } from '../../sim/ship.ts'
import { materialKg, roundsLeft } from '../../sim/systems/cargo.ts'
import { isLeaking, isOpen, valveOf } from '../../sim/systems/coolant.ts'
import { isGun } from '../../sim/components/kinds.ts'
import type { Game } from '../game.ts'
import { isHoldFull } from '../mining.ts'
import type { ColorName } from '../ui/colors.ts'
import { headingText, percentText } from '../ui/format.ts'
import { fuelOf } from '../ui/fuel.ts'
import { nameOf } from '../ui/signals.ts'

export interface Message {
  color: ColorName
  text: string
}

const MOST_MESSAGES = 5
const WARNING_LASTS_S = 1.5
const HIT_LASTS_S = 5
const KILL_LASTS_S = 12
const NEW_LASTS_S = 12
/** Rocks in the way are reported this long before the ship gets there. */
const LOOKS_AHEAD_S = 90
/** With less fuel than this, it is time to think of the way back. */
const LOW_FUEL = 0.25
const LOW_URANIUM = 0.1

/** What the pilot should know now, most urgent first. */
export function findMessages(game: Game): Message[] {
  const ship = game.piloted
  if (ship.destroyed) return [{ color: 'red', text: `SHIP ${ship.number} DESTROYED` }]
  const found: Message[] = []
  const add = (color: ColorName, text: string) => found.push({ color, text })
  const since = (time: number | null | undefined) => game.time - (time ?? -Infinity)

  const ahead = game.rocks.near(ship.position, LOOKS_AHEAD_S * length(ship.velocity) + LARGEST_ROCK_M * LARGEST_SURFACE)
  const impact = secondsToImpact(ahead, ship.position, ship.velocity, LOOKS_AHEAD_S)
  if (impact !== null) add(impact < 25 ? 'red' : 'yellow', `ROCK AHEAD, ${Math.round(impact)} S`)
  if (ship.lastHit && since(ship.lastHit.time) < HIT_LASTS_S) {
    const { weapon, from } = ship.lastHit
    add('red', `HIT BY ${weapon.toUpperCase()} FROM ${headingText(headingOf(from).headingDeg)}`)
  }
  if (since(ship.lockWarningS) < WARNING_LASTS_S) add('red', 'ENEMY RADAR LOCKED ON TO US')
  for (const [id, time] of game.destroyedAt) {
    const contact = game.contacts.get(id)
    if (contact && since(time) < KILL_LASTS_S) add('green', `${nameOf(contact)} DESTROYED`)
  }

  const fuel = fuelOf(ship)
  if (isStation(ship)) {
    // It isn't going anywhere.
  } else if (fuel.leftKg < 1) add('red', 'OUT OF HYDROLOX')
  else if (fuel.deltaVMps < length(ship.velocity)) add('red', 'NOT ENOUGH HYDROLOX TO STOP')
  else if (fuel.share < LOW_FUEL) add('yellow', `HYDROLOX LOW, ${percentText(fuel.share)} LEFT`)
  const working = ship.components.filter((component) => component.integrity > 0)
  const uranium = uraniumLeft(ship)
  if (uranium !== null && uranium <= 0) add('red', 'OUT OF URANIUM')
  else if (uranium !== null && uranium < LOW_URANIUM) add('yellow', `URANIUM LOW, ${percentText(uranium)} LEFT`)
  for (const calibreMm of new Set(working.filter(isGun).map(({ spec }) => spec.calibreMm)))
    if (roundsLeft(ship, calibreMm) === 0) add('red', `NO ${calibreMm} MM AMMO`)
  if (componentsOf(ship, 'miningLaser').length > 0 && isHoldFull(ship)) add('yellow', 'HOLD FULL')
  const hot = working.find(({ enabled, temperatureK, spec }) => enabled && temperatureK > spec.heat.maxTempK)
  if (hot) add('red', `${hot.label} OVERHEATING`)
  const tripped = working.find((component) => component.tripped)
  if (tripped) add('red', `${tripped.label} SHUT DOWN, TOO HOT`)
  for (const tank of componentsOf(ship, 'coolant')) {
    const trouble = coolantTrouble(ship, tank)
    if (trouble) add('yellow', `${tank.label} ${trouble}`)
  }
  for (const line of ship.design.lines) if (valveOf(ship, line)?.valve.tripped) add('yellow', `${line.name} LINE SHUT`)
  const unpowered = working.find((component) => component.enabled && !component.energized)
  if (unpowered) add('yellow', `NO POWER FOR ${unpowered.label}`)
  if (game.otherPlayer === 'away') add('yellow', 'OTHER PLAYER DISCONNECTED')
  for (const contact of game.contacts.values()) {
    if (contact.name && since(contact.firstSeen) < NEW_LASTS_S)
      add('cyan', `NEW ${contact.station ? 'STATION' : 'SHIP'} ${contact.name}`)
  }
  return found.slice(0, MOST_MESSAGES)
}

/** How much of what fills the cores of its reactors a ship still has. Null if it has no reactors. */
function uraniumLeft(ship: Ship): number | null {
  const reactors = componentsOf(ship, 'reactor').filter(({ integrity }) => integrity > 0)
  const fullKg = reactors.reduce((sum, { spec }) => sum + spec.coreKg, 0)
  if (fullKg === 0) return null
  return (reactors.reduce((sum, { state }) => sum + state.uraniumKg, 0) + materialKg(ship, 'uranium')) / fullKg
}

/** What is wrong with a coolant tank, or null if it is fine. */
export function coolantTrouble(ship: Ship, tank: Component<'coolant'>): string | null {
  const { waterKg } = tank.state
  if (tank.integrity <= 0 || waterKg <= 0) return 'LOST'
  const left = `${percentText(waterKg / tank.spec.capacityKg)} LEFT`
  if (tank.temperatureK > tank.spec.heat.maxTempK - 1) return `BOILING, ${left}`
  const lineLeaks = ship.design.lines.some(
    (line) => line.tank === tank.slot && isOpen(ship, line) && isLeaking(ship, line),
  )
  return lineLeaks || faultTotal(tank, 'leakKgPerS') > 0 ? `LEAKING, ${left}` : null
}
