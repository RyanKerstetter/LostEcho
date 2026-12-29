import type { Component, GunKind } from '../../sim/components/kinds.ts'
import { componentsOf } from '../../sim/ship.ts'
import { isFiring, isGun, isNearEnough } from '../../sim/weapons/guns.ts'
import type { Game } from '../game.ts'
import { findTarget, type Target } from '../targeting.ts'
import { createStepper } from '../ui/checklist.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { distanceText, percentText } from '../ui/format.ts'
import { nameOf } from '../ui/signals.ts'
import { heatColor, statusOf } from '../ui/status.ts'
import { stepFrom } from './autopilot.ts'
import { createLockKey } from './orderKeys.ts'
import type { Panel } from './panel.ts'

/** The ranges each kind of gun can be told to fire from. Null leaves it to the gun. */
const RANGES_M: Record<GunKind, (number | null)[]> = {
  autocannon: [1000, 2000, 3000, 4000, 5000, 6000, 8000, 10_000, 12_000, 15_000, 18_000, null],
  ciws: [500, 1000, 1500, 2000, 3000, 4000, 5000, 6000, null],
}

type State = [text: string, color: ColorName]

/** What the weapons of the piloted ship are doing, or what they are waiting for. */
export function weaponStates(game: Game): Record<'target' | 'lock' | 'guns' | 'ciws', State> {
  const target = findTarget(game)
  return {
    target: targetState(target),
    lock: lockState(game, target),
    guns: gunState(game, target, 'autocannon'),
    ciws: gunState(game, target, 'ciws'),
  }
}

function targetState(target: Target | null): State {
  if (!target) return ['NO TARGET', 'grey']
  const name = nameOf(target.contact)
  if (target.contact.wrecked) return [`${name}  DESTROYED`, 'grey']
  return [target.rangeM === null ? `${name}  NO RANGE` : `${name}  ${distanceText(target.rangeM)}`, 'white']
}

function lockState({ piloted }: Game, target: Target | null): State {
  const radars = componentsOf(piloted, 'lockRadar')
  if (target?.lock === 'locked') return ['LOCKED', 'green']
  if (!radars.some((radar) => radar.integrity > 0 && radar.enabled && radar.energized)) {
    return radars[0] ? statusOf(radars[0]) : ['NONE', 'grey']
  }
  if (!target || target.lock === 'off') return ['OFF', 'white']
  return [target.lock === 'searching' ? 'SEARCHING' : 'MEASURING', 'yellow']
}

/** The first thing that keeps the guns of one kind from firing. */
function gunState({ piloted }: Game, target: Target | null, kind: GunKind): State {
  if (!piloted.weaponsFree[kind]) return ['OFF', 'white']
  if (!target || target.contact.wrecked) return ['NO TARGET', 'yellow']
  if (target.lock !== 'locked') return ['NO LOCK', 'yellow']
  const guns = componentsOf(piloted, kind) as Component<GunKind>[]
  const working = guns.filter((gun) => gun.integrity > 0 && gun.enabled && gun.energized)
  if (working.length === 0) return guns[0] ? statusOf(guns[0]) : ['NONE', 'grey']
  const chance = Math.max(...working.map(({ state }) => state.hitChance))
  if (working.some(isFiring)) return [`FIRING  HIT ${percentText(chance)}`, 'green']
  if (!working.some((gun) => isNearEnough(piloted, gun, target.rangeM ?? Infinity))) return ['OUT OF RANGE', 'yellow']
  if (kind === 'autocannon' && target.offRad !== null && target.offRad > working[0].spec.swingRad) {
    return [`TURN ${Math.max(1, Math.round((target.offRad * 180) / Math.PI))}\u00b0`, 'yellow']
  }
  return [`READY  HIT ${percentText(chance)}`, 'green']
}

/** A switch for each weapon. They aim and fire by themselves. */
export function createWeaponsPanel(game: Game): Panel {
  const isNoseOn = () => {
    const { nav, weaponsFree } = game.piloted
    return nav.autopilot === 'off' && nav.pointing === 'target' && weaponsFree.autocannon
  }
  const noseOn = key('NOSE ON', () => game.order({ type: 'noseOn', on: !isNoseOn() }))
  const freeKey = (weapon: GunKind, text: string) => {
    const item = key(text, () => game.order({ type: 'weapon', weapon, on: !game.piloted.weaponsFree[weapon] }))
    return {
      element: item.element,
      update() {
        const on = game.piloted.weaponsFree[weapon]
        item.set({ lit: on, color: on ? 'green' : 'cyan', disabled: game.piloted.destroyed })
      },
    }
  }
  const lock = createLockKey(game)
  const autocannons = freeKey('autocannon', 'GUNS')
  const ciws = freeKey('ciws', 'CIWS')
  const rangeOf = (weapon: GunKind) => {
    const move = (by: 1 | -1) => () => {
      const rangeM = stepFrom(RANGES_M[weapon], game.piloted.fireFromM[weapon], by)
      game.order({ type: 'fireFrom', weapon, rangeM })
    }
    const stepper = createStepper(key('\u2212', move(-1)).element, key('+', move(1)).element)
    return {
      element: h('label', {}, h('span', { text: 'RANGE' }), stepper.element),
      update() {
        const from = game.piloted.fireFromM[weapon]
        setText(stepper.value, from === null ? 'AUTO' : distanceText(from))
      },
    }
  }
  const ranges = { guns: rangeOf('autocannon'), ciws: rangeOf('ciws') }
  const row = (control: HTMLElement, ...more: HTMLElement[]) => {
    const state = h('output')
    return { element: h('li', {}, control, state, ...more), state }
  }
  const switches = {
    target: row(noseOn.element),
    lock: row(lock.element),
    guns: row(autocannons.element, ranges.guns.element),
    ciws: row(ciws.element, ranges.ciws.element),
  }
  const rows = game.piloted.components.filter(isGun).map((gun) => {
    const [state, temperature] = [h('output'), h('output')]
    return { element: h('li', {}, h('h3', { text: gun.label }), state, temperature), state, temperature }
  })

  return {
    element: h(
      'div',
      { class: 'weapons' },
      h('ul', { class: 'switches' }, ...Object.values(switches).map(({ element }) => element)),
      h('ul', { class: 'guns' }, ...rows.map(({ element }) => element)),
    ),
    update() {
      const ship = game.piloted
      const target = findTarget(game)
      const states = weaponStates(game)
      for (const name of Object.keys(switches) as (keyof typeof switches)[]) {
        const [text, color] = states[name]
        setText(switches[name].state, text)
        setColor(switches[name].state, color)
      }
      const on = isNoseOn()
      noseOn.set({ lit: on, color: on ? 'green' : 'cyan', disabled: ship.destroyed || (!on && !target) })
      lock.update(target)
      autocannons.update()
      ciws.update()
      ranges.guns.update()
      ranges.ciws.update()
      ship.components.filter(isGun).forEach((gun, i) => {
        const [status, color] = statusOf(gun)
        setText(rows[i].state, status === 'ON' ? (isFiring(gun) ? 'FIRING' : 'READY') : status)
        setColor(rows[i].state, color)
        setText(rows[i].temperature, `${Math.round(gun.temperatureK)} K`)
        setColor(rows[i].temperature, heatColor(gun))
      })
    },
  }
}
