import { headingOf } from '../../sim/math/quat.ts'
import { distance, length } from '../../sim/math/vec3.ts'
import type { AutopilotSettings, Navigation } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import { findTarget, nextTarget } from '../targeting.ts'
import { createReadings, createStepper } from '../ui/checklist.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { clockText, compassText, distanceText, heightText, percentText, speedText } from '../ui/format.ts'
import { nameOf } from '../ui/signals.ts'
import { canBeReached, createAutopilotKey, createLockKey, hasWaypoint } from './orderKeys.ts'
import type { Panel } from './panel.ts'

/** What each setting can be stepped through. */
const STEPS = {
  topSpeedMps: [50, 100, 150, 200, 300, 400, 500, 700, 1000, null],
  flybySpeedMps: [100, 150, 200, 300, 400, 500, 700, 1000],
  flybyDistanceM: [300, 500, 750, 1000, 1500, 2500],
  standoffM: [800, 1000, 1500, 2000, 3000, 4000],
} satisfies { [K in keyof AutopilotSettings]?: AutopilotSettings[K][] }

export const AUTOPILOT_TEXT: Record<Navigation['autopilot'], string> = {
  off: 'OFF',
  go: 'WAYPOINT',
  stop: 'STOP',
  intercept: 'INTERCEPT',
  flyby: 'FLYBY',
  evade: 'EVADE',
}
export const PHASE_TEXT: Record<Navigation['phase'], string> = {
  idle: '',
  turning: 'TURNING',
  burning: 'BURNING',
  coasting: 'COASTING',
  braking: 'BRAKING',
  holding: 'ON STATION',
  attacking: 'ATTACKING',
}

/** The next value up or down a list, from any value. Null is for no limit, and comes last. */
export function stepFrom<T extends number | null>(steps: readonly T[], now: T, by: 1 | -1): T {
  const size = (value: number | null) => value ?? Infinity
  return by > 0
    ? (steps.find((step) => size(step) > size(now)) ?? steps[steps.length - 1])
    : (steps.findLast((step) => size(step) < size(now)) ?? steps[0])
}

/** How the ship flies itself: to the waypoint, and at the target. */
export function createAutopilotPanel(game: Game): Panel {
  const settings = () => game.piloted.nav.settings
  const change = (changes: Partial<AutopilotSettings>) =>
    game.order({ type: 'autopilotSettings', settings: { ...settings(), ...changes } })
  const stepper = <K extends keyof typeof STEPS>(name: K) => {
    const move = (by: 1 | -1) => () =>
      change({ [name]: stepFrom(STEPS[name] as (number | null)[], settings()[name], by) })
    return createStepper(key('\u2212', move(-1)).element, key('+', move(1)).element)
  }

  const topSpeed = stepper('topSpeedMps')
  const flybySpeed = stepper('flybySpeedMps')
  const flybyDistance = stepper('flybyDistanceM')
  const standoff = stepper('standoffM')
  const stops = key('STOP THERE', () => change({ stopAtWaypoint: !settings().stopAtWaypoint }))

  const go = createAutopilotKey(game, 'go', 'GO TO WPT', hasWaypoint(game))
  const intercept = createAutopilotKey(game, 'intercept', 'INTERCEPT', canBeReached)
  const flyby = createAutopilotKey(game, 'flyby', 'FLYBY', canBeReached)
  const evade = createAutopilotKey(game, 'evade', 'EVADE')
  const stop = createAutopilotKey(game, 'stop', 'FULL STOP')
  const lock = createLockKey(game)
  const next = key('NEXT', () => game.order({ type: 'target', contactId: nextTarget(game) }))
  const look = key('LOOK AT', () => (game.lookAt = findTarget(game)?.direction ?? null))
  const drop = key('DROP', () => game.order({ type: 'target', contactId: null }))
  const keys = [go, intercept, flyby, evade, stop, lock]

  const doing = h('output')
  const waypoint = h('output')
  const target = h('output')
  const facts = createReadings({
    range: 'RANGE',
    direction: 'DIRECTION',
    closing: 'CLOSING',
    height: 'HEIGHT',
    speed: 'SPEED',
    lock: 'LOCK',
    meet: 'MEET IN',
    hit: 'HIT',
  })
  const setting = (name: string, control: HTMLElement) => h('label', {}, h('span', { text: name }), control)

  return {
    element: h(
      'div',
      { class: 'autopilot' },
      h('section', { class: 'title' }, h('h3', { text: 'NOW' }), doing, evade.element, stop.element),
      h(
        'section',
        {},
        h('div', { class: 'title' }, h('h3', { text: 'WPT' }), waypoint, go.element),
        h('div', { class: 'settings' }, setting('SPEED', topSpeed.element), stops.element),
      ),
      h(
        'section',
        {},
        h(
          'div',
          { class: 'title' },
          h('h3', { text: 'TGT' }),
          target,
          next.element,
          look.element,
          lock.element,
          drop.element,
        ),
        facts.element,
        h('div', { class: 'settings' }, intercept.element, setting('KEEP AT', standoff.element)),
        h(
          'div',
          { class: 'settings' },
          flyby.element,
          setting('SPEED', flybySpeed.element),
          setting('PASS AT', flybyDistance.element),
        ),
      ),
    ),
    update() {
      const ship = game.piloted
      const { nav } = ship
      const now = findTarget(game)
      for (const item of keys) item.update(now)
      setText(doing, `${AUTOPILOT_TEXT[nav.autopilot]}  ${PHASE_TEXT[nav.phase]}`.trim())
      setColor(doing, nav.autopilot === 'off' ? 'grey' : 'green')

      setText(waypoint, nav.waypoint ? distanceText(distance(nav.waypoint, ship.position)) : 'NONE')
      setColor(waypoint, nav.waypoint ? 'purple' : 'grey')
      const { topSpeedMps, stopAtWaypoint, flybySpeedMps, flybyDistanceM, standoffM } = nav.settings
      setText(topSpeed.value, topSpeedMps === null ? 'MAX' : speedText(topSpeedMps))
      stops.set({ text: stopAtWaypoint ? 'STOP THERE' : 'FLY THROUGH' })
      setText(flybySpeed.value, speedText(flybySpeedMps))
      setText(flybyDistance.value, distanceText(flybyDistanceM))
      setText(standoff.value, distanceText(standoffM))

      setText(target, now ? nameOf(now.contact) + (now.contact.wrecked ? ' DESTROYED' : '') : 'NONE')
      setColor(target, !now || now.contact.wrecked ? 'grey' : 'white')
      const other = nextTarget(game)
      next.set({ disabled: ship.destroyed || other === null || other === ship.targetId })
      look.set({ disabled: !now?.direction })
      drop.set({ disabled: !now || ship.destroyed })
      const known = now?.motion ?? null
      facts.set('range', now?.rangeM != null ? distanceText(now.rangeM) : '--')
      facts.set('closing', now?.closingMps != null ? speedText(now.closingMps) : '--')
      facts.set('speed', known ? speedText(length(known.velocity)) : '--')
      facts.set('height', known ? heightText(known.position.y) : '--')
      const locked = now?.lock === 'locked'
      facts.set('lock', now?.lock ?? '--', locked ? 'green' : 'white')
      facts.set('hit', locked ? percentText(now.hitChance) : '--', locked ? 'green' : 'white')
      const compass = now?.direction && headingOf(now.direction)
      facts.set('direction', compass ? compassText(compass) : '--')
      const meets = now?.intercept && now.intercept.seconds > 0 ? clockText(now.intercept.seconds) : '--'
      facts.set('meet', meets)
    },
  }
}
