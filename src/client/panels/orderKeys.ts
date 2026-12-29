import type { Navigation } from '../../sim/ship.ts'
import { componentsOf } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import type { Target } from '../targeting.ts'
import { key } from '../ui/dom.ts'

/** A key for an order that more than one panel can give. It looks after its own colour and text. */
export interface OrderKey {
  element: HTMLElement
  update(target: Target | null): void
}

/** Switches on the lock radar, which measures the target closely enough to shoot at it. */
export function createLockKey(game: Game): OrderKey {
  const isOn = () => componentsOf(game.piloted, 'lockRadar').some((radar) => radar.state.on)
  const item = key('LOCK', () => game.order({ type: 'lock', on: !isOn() }))
  return {
    element: item.element,
    update(target) {
      const ship = game.piloted
      const works = componentsOf(ship, 'lockRadar').some((radar) => radar.integrity > 0)
      const on = isOn()
      item.set({ lit: on, color: on ? 'yellow' : 'cyan', disabled: ship.destroyed || !works || (!target && !on) })
    },
  }
}

/** Starts one way of flying by itself, or stops it if it is on already. `needs` says whether there is somewhere to fly to. */
export function createAutopilotKey(
  game: Game,
  mode: Exclude<Navigation['autopilot'], 'off'>,
  text: string,
  needs: (target: Target | null) => boolean = () => true,
): OrderKey {
  const isOn = () => game.piloted.nav.autopilot === mode
  const item = key(text, () => game.order({ type: 'autopilot', mode: isOn() ? 'off' : mode }))
  return {
    element: item.element,
    update(target) {
      const on = isOn()
      item.set({ lit: on, color: on ? 'green' : 'cyan', disabled: game.piloted.destroyed || (!on && !needs(target)) })
    },
  }
}

export const hasWaypoint = (game: Game) => (): boolean => game.piloted.nav.waypoint !== null
/** An enemy can only be flown to while its position is known. */
export const canBeReached = (target: Target | null): boolean => target?.motion != null && !target.contact.wrecked
