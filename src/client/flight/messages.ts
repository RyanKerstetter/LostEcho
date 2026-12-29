import { secondsToImpact } from '../../sim/belt.ts'
import { faultTotal } from '../../sim/components/condition.ts'
import type { Component } from '../../sim/components/kinds.ts'
import { headingOf } from '../../sim/math/quat.ts'
import { componentsOf, type Ship } from '../../sim/ship.ts'
import { pipeFor } from '../../sim/systems/coolant.ts'
import type { Game } from '../game.ts'
import type { ColorName } from '../ui/colors.ts'
import { headingText, percentText } from '../ui/format.ts'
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

/** What the pilot should know now, most urgent first. */
export function findMessages(game: Game): Message[] {
  const ship = game.piloted
  if (ship.destroyed) return [{ color: 'red', text: `SHIP ${ship.number} DESTROYED` }]
  const found: Message[] = []
  const add = (color: ColorName, text: string) => found.push({ color, text })
  const since = (time: number | null | undefined) => game.time - (time ?? -Infinity)

  const impact = secondsToImpact(game.rocks.values(), ship.position, ship.velocity)
  if (impact !== null && impact < 90) add(impact < 25 ? 'red' : 'yellow', `ROCK AHEAD, ${Math.round(impact)} S`)
  if (ship.lastHit && since(ship.lastHit.time) < HIT_LASTS_S) {
    const { weapon, from } = ship.lastHit
    add('red', `HIT BY ${weapon.toUpperCase()} FROM ${headingText(headingOf(from).headingDeg)}`)
  }
  if (since(ship.lockWarningS) < WARNING_LASTS_S) add('red', 'ENEMY RADAR LOCKED ON TO US')
  for (const [id, time] of game.destroyedAt) {
    const contact = game.contacts.get(id)
    if (contact && since(time) < KILL_LASTS_S) add('green', `${nameOf(contact)} DESTROYED`)
  }

  const working = ship.components.filter((component) => component.integrity > 0)
  const hot = working.find(({ enabled, temperatureK, spec }) => enabled && temperatureK > spec.heat.maxTempK)
  if (hot) add('red', `${hot.label} OVERHEATING`)
  const tripped = working.find((component) => component.tripped)
  if (tripped) add('red', `${tripped.label} SHUT DOWN, TOO HOT`)
  for (const tank of componentsOf(ship, 'coolant')) {
    const trouble = coolantTrouble(ship, tank)
    if (trouble) add('yellow', `${tank.label} ${trouble}`)
  }
  const unpowered = working.find((component) => component.enabled && !component.energized)
  if (unpowered) add('yellow', `NO POWER FOR ${unpowered.label}`)
  const empty = componentsOf(ship, 'tank').find((tank) => tank.state.propellantKg <= 0)
  if (empty) add('yellow', `${empty.label} EMPTY`)
  if (game.otherPlayer === 'away') add('yellow', 'OTHER PLAYER DISCONNECTED')
  for (const contact of game.contacts.values()) {
    if (contact.name && since(contact.firstSeen) < NEW_LASTS_S) add('cyan', `NEW SHIP ${contact.name}`)
  }
  return found.slice(0, MOST_MESSAGES)
}

/** What is wrong with a coolant tank, or null if it is fine. */
export function coolantTrouble(ship: Pick<Ship, 'components'>, tank: Component<'coolant'>): string | null {
  const { waterKg } = tank.state
  if (tank.integrity <= 0 || waterKg <= 0) return 'LOST'
  const left = `${percentText(waterKg / tank.spec.capacityKg)} LEFT`
  if (tank.temperatureK > tank.spec.heat.maxTempK - 1) return `BOILING, ${left}`
  const pipeLeaks = ship.components.some((component) => {
    const pipe = component.enabled ? pipeFor(ship, component) : null
    return pipe?.leaking === true && pipe.tank.slot === tank.slot
  })
  return pipeLeaks || faultTotal(tank, 'leakKgPerS') > 0 ? `LEAKING, ${left}` : null
}
