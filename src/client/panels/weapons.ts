import { type Component, type ComponentKind, type GunKind, isGun } from '../../sim/components/kinds.ts'
import { componentsOf } from '../../sim/ship.ts'
import { roundsLeft } from '../../sim/systems/cargo.ts'
import { isFiring, isImproving, isNearEnough } from '../../sim/weapons/guns.ts'
import type { Game } from '../game.ts'
import { laserStates } from '../mining.ts'
import { bestGun, findTarget, type Target } from '../targeting.ts'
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
export const RANGES_M: Record<GunKind, (number | null)[]> = {
  autocannon: [1000, 2000, 3000, 4000, 5000, 6000, 8000, 10_000, 12_000, 15_000, 18_000, 20_000, null],
  ciws: [500, 1000, 1500, 2000, 3000, 4000, 5000, 6000, null],
  railgun: [10_000, 20_000, 50_000, 100_000, 150_000, 200_000, 300_000, 400_000, 500_000, null],
}

type State = [text: string, color: ColorName]

/** What the weapons of the piloted ship are doing, or what they are waiting for. */
export function weaponStates(
  game: Game,
): Record<'target' | 'lock' | 'guns' | 'railgun' | 'ciws' | 'rock' | 'lasers', State> {
  const target = findTarget(game)
  const mining = laserStates(game)
  return {
    target: targetState(target),
    lock: lockState(game, target),
    guns: gunState(game, target, 'autocannon'),
    railgun: railgunState(game, target),
    ciws: gunState(game, target, 'ciws'),
    rock: mining.rock,
    lasers: mining.lasers,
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
  const guns = componentsOf(piloted, kind) as Component<GunKind>[]
  const working = guns.filter((gun) => gun.integrity > 0 && gun.enabled && gun.energized)
  if (working.length > 0 && working.every(({ spec }) => roundsLeft(piloted, spec.calibreMm) === 0))
    return ['NO AMMO', 'red']
  if (!target || target.contact.wrecked) return ['NO TARGET', 'yellow']
  if (!target.motion) return ['NO SOLUTION', 'yellow']
  if (working.length === 0) return guns[0] ? statusOf(guns[0]) : ['NONE', 'grey']
  const chance = Math.max(...working.map(({ state }) => state.hitChance))
  if (working.some(isFiring)) return [`FIRING  HIT ${percentText(chance)}`, 'green']
  if (!working.some((gun) => isNearEnough(piloted, gun, target.rangeM ?? Infinity)))
    return chance < 0.005 || piloted.fireFromM[kind] !== null
      ? ['OUT OF RANGE', 'yellow']
      : [`HIT ${percentText(chance)}`, 'yellow']
  const turnRad = kind === 'autocannon' ? bestGun(piloted, target.motion, kind)?.turnRad : 0
  if (turnRad) return [turnText(turnRad), 'yellow']
  return [`READY  HIT ${percentText(chance)}`, 'green']
}

const turnText = (rad: number): string => `TURN ${Math.max(1, Math.round((rad * 180) / Math.PI))}\u00b0`

/** The same for the railguns, which take long to charge and have to be pointed very exactly. */
function railgunState({ piloted }: Game, target: Target | null): State {
  if (!piloted.weaponsFree.railgun) return ['OFF', 'white']
  const guns = componentsOf(piloted, 'railgun')
  const working = guns.filter((gun) => gun.integrity > 0 && gun.enabled && gun.energized)
  if (working.length === 0) return guns[0] ? statusOf(guns[0]) : ['NONE', 'grey']
  if (working.every(({ spec }) => roundsLeft(piloted, spec.calibreMm) === 0)) return ['NO AMMO', 'red']
  const chance = Math.max(...working.map(({ state }) => state.hitChance))
  if (working.some(isFiring)) return [`FIRING  HIT ${percentText(chance)}`, 'green']
  const left = Math.min(...working.map(({ state }) => state.reloadS))
  if (left > 0) return [`CHARGING  ${Math.ceil(left)} S`, 'yellow']
  if (!target || target.contact.wrecked) return ['NO TARGET', 'yellow']
  if (!target.motion) return ['NO SOLUTION', 'yellow']
  const reachM = Math.max(...working.map(({ spec }) => spec.muzzleVelocityMps * spec.reachS))
  if ((target.rangeM ?? Infinity) > (piloted.fireFromM.railgun ?? reachM)) return ['OUT OF RANGE', 'yellow']
  const turnRad = bestGun(piloted, target.motion, 'railgun')?.turnRad
  if (turnRad) return [turnText(turnRad), 'yellow']
  if (working.every(({ state }) => state.blocked)) return ['BLOCKED', 'yellow']
  if (chance < 0.005) return ['NO SOLUTION', 'yellow']
  const near = working.filter((gun) => isNearEnough(piloted, gun, target.rangeM ?? Infinity))
  if (near.length > 0 && near.every(({ state }) => isImproving(state)))
    return [`AIMING  HIT ${percentText(chance)}`, 'yellow']
  return near.length > 0 ? [`READY  HIT ${percentText(chance)}`, 'green'] : [`HIT ${percentText(chance)}`, 'yellow']
}

/** What a gun or a laser does at this moment, if it does anything. */
function activityOf(part: Component): string | null {
  if (part.kind === 'miningLaser') return part.state.kgPerS > 0 ? 'CUTTING' : null
  if (!isGun(part)) return null
  if (isFiring(part)) return 'FIRING'
  return part.kind === 'railgun' && part.state.reloadS > 0 ? 'CHARGING' : null
}

/** A switch for each weapon. They aim and fire by themselves. */
export function createWeaponsPanel(game: Game): Panel {
  const has = (kind: ComponentKind) => game.piloted.components.some((part) => part.kind === kind)
  const isNoseOn = () => {
    const { nav, weaponsFree } = game.piloted
    const mayFire = (['autocannon', 'railgun'] as const).some((kind) => has(kind) && weaponsFree[kind])
    return nav.autopilot === 'off' && nav.pointing === 'target' && mayFire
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
  const railguns = freeKey('railgun', 'RAILGUN')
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
  const ranges = { guns: rangeOf('autocannon'), railgun: rangeOf('railgun'), ciws: rangeOf('ciws') }
  const areLasersOn = () => componentsOf(game.piloted, 'miningLaser').some(({ state }) => state.on)
  const lasers = key('LASERS', () => game.order({ type: 'laser', on: !areLasersOn() }))
  const row = (control: HTMLElement, ...more: HTMLElement[]) => {
    const state = h('output')
    return { element: h('li', {}, control, state, ...more), state }
  }
  const switches = {
    target: row(noseOn.element),
    lock: row(lock.element),
    guns: row(autocannons.element, ranges.guns.element),
    railgun: row(railguns.element, ranges.railgun.element),
    ciws: row(ciws.element, ranges.ciws.element),
    rock: row(h('h3', { text: 'ROCK' })),
    lasers: row(lasers.element),
  }
  // A ship only gets the keys for what it has.
  switches.guns.element.hidden = !has('autocannon')
  switches.railgun.element.hidden = !has('railgun')
  switches.ciws.element.hidden = !has('ciws')
  switches.rock.element.hidden = switches.lasers.element.hidden = !has('miningLaser')
  const isListed = (part: Component) => isGun(part) || part.kind === 'miningLaser'
  const rows = game.piloted.components.filter(isListed).map((part) => {
    const [state, rounds, temperature] = [h('output'), h('output'), h('output')]
    return {
      element: h('li', {}, h('h3', { text: part.label }), state, rounds, temperature),
      state,
      rounds,
      temperature,
    }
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
      for (const each of [autocannons, railguns, ciws, ...Object.values(ranges)]) each.update()
      const cutting = areLasersOn()
      lasers.set({ lit: cutting, color: cutting ? 'green' : 'cyan', disabled: ship.destroyed })
      ship.components.filter(isListed).forEach((part, i) => {
        const [status, color] = statusOf(part)
        const rounds = isGun(part) ? roundsLeft(ship, part.spec.calibreMm) : null
        setText(rows[i].state, status === 'ON' ? (activityOf(part) ?? 'READY') : status)
        setColor(rows[i].state, color)
        setText(rows[i].rounds, rounds === null ? '' : String(rounds))
        setColor(rows[i].rounds, rounds === 0 ? 'red' : 'white')
        setText(rows[i].temperature, `${Math.round(part.temperatureK)} K`)
        setColor(rows[i].temperature, heatColor(part))
      })
    },
  }
}
