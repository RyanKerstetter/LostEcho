import { conditionOf } from '../../sim/components/condition.ts'
import { distance, length } from '../../sim/math/vec3.ts'
import { componentsOf, findComponent, isStation, type Ship } from '../../sim/ship.ts'
import type { Blueprint } from '../../sim/ships/blueprint.ts'
import { shipProblems } from '../../sim/ships/checks.ts'
import { isGun } from '../../sim/components/kinds.ts'
import { isFiring } from '../../sim/weapons/guns.ts'
import type { Account } from '../account.ts'
import type { Game } from '../game.ts'
import { CONDITION_COLOR, type ColorName } from '../ui/colors.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { distanceText, percentText, speedText } from '../ui/format.ts'
import { AUTOPILOT_TEXT } from './autopilot.ts'
import type { Panel } from './panel.ts'

interface ListedShip {
  id: number
  number: number
  name: string
  own: boolean
  station: boolean
  destroyed: boolean
  /** Everything about it, or null for one of the enemy's. */
  ship: Ship | null
}

/** The player's ships, and for a developer those of the enemy as well. */
export function listShips({ ships, roster, team }: Game): ListedShip[] {
  const own = ships.map((ship): ListedShip => {
    const { id, number, destroyed, design } = ship
    return { id, number, name: design.label, own: true, station: isStation(ship), destroyed, ship }
  })
  const enemies = (roster ?? [])
    .filter((entry) => entry.team !== team)
    .map(({ id, number, label, destroyed, station }): ListedShip => {
      return { id, number, name: label, own: false, station, destroyed, ship: null }
    })
  const byNumber = (a: ListedShip, b: ListedShip) => a.number - b.number
  return [...own.sort(byNumber), ...enemies.sort(byNumber)]
}

export interface Choice {
  id: string
  name: string
  /** Whether nothing is wrong with it, so that it can be flown. */
  ready: boolean
  station: boolean
}

/** The ships that can be added to the sandbox: the player's own, and those that everyone has. */
export function shipChoices(account: Account): Record<'mine' | 'shared', Choice[]> {
  const choices = (ships: readonly Blueprint[]) =>
    ships.map((ship): Choice => {
      const { id, name, hull } = ship
      return { id, name, ready: shipProblems(ship).length === 0, station: hull.station === true }
    })
  return { mine: choices(account.mine), shared: choices(account.shared) }
}

/** A menu to pick a ship from. One that can't fly is in it too, but can't be picked. */
export function createShipMenu(account: Account, choicesOf = shipChoices) {
  const menu = h('select')
  menu.setAttribute('aria-label', 'Ship')
  menu.addEventListener('change', () => menu.blur())
  let shown = -1
  return {
    element: menu,
    /** Shows what has changed in the account. */
    update() {
      if (shown === account.version) return
      shown = account.version
      const chosen = menu.value || account.lastShip
      const { mine, shared } = choicesOf(account)
      const group = (label: string, choices: Choice[]) => {
        const element = h('optgroup')
        element.label = label
        element.append(
          ...choices.map(({ id, name, ready }) => {
            const option = h('option', { text: name })
            option.value = id
            option.disabled = !ready
            return option
          }),
        )
        return choices.length > 0 ? [element] : []
      }
      menu.replaceChildren(...group('MINE', mine), ...group('PUBLIC', shared))
      const ready = [...mine, ...shared].filter((choice) => choice.ready)
      menu.value = (ready.find(({ id }) => id === chosen) ?? ready[0])?.id ?? ''
    },
  }
}

/** All your ships at a glance. Pressing one, or its number on the keyboard, puts it on the displays. */
export function createShipsPanel(game: Game): Panel {
  const list = h('div', { class: 'list' })
  const rows = new Map<number, ReturnType<typeof createRow>>()
  const adding = game.mode === 'battle' ? null : createAdding(game)

  const update = () => {
    const listed = listShips(game)
    for (const id of rows.keys()) if (!listed.some((ship) => ship.id === id)) rows.delete(id)
    const elements = listed.map((ship) => {
      let row = rows.get(ship.id)
      if (!row) rows.set(ship.id, (row = createRow(game, ship.id, () => update())))
      row.update(ship, listed)
      return row.element
    })
    if (elements.length !== list.children.length || elements.some((element, i) => element !== list.children[i])) {
      list.replaceChildren(...elements)
    }
    adding?.update()
  }
  return {
    element: h(
      'div',
      { class: adding || game.shipsPerTeam > 3 ? 'ships many' : 'ships' },
      list,
      adding?.element ?? null,
    ),
    update,
  }
}

function createRow(game: Game, id: number, refresh: () => void) {
  const number = h('b')
  const name = h('span', { class: 'name' })
  const doing = h('span', { class: 'doing' })
  const cell = (title: string) => {
    const value = h('output')
    return { element: h('span', { class: 'cell' }, h('small', { text: title }), value), value }
  }
  const [hull, hill, speed, away] = ['HULL', 'HILL', 'SPEED', 'AWAY'].map(cell)
  const pick = () => {
    game.fly(id)
    refresh()
  }
  const readings = h('span', { class: 'line' }, hull.element, game.score && hill.element, speed.element, away.element)
  const button = h(
    'button',
    { class: 'pick', onclick: pick },
    number,
    h('span', { class: 'line' }, name, doing),
    readings,
  )
  button.type = 'button'

  const team = key('TEAM', () => game.act({ type: 'changeTeam', shipId: id }))
  const remove = key('\u00d7', () => game.act({ type: 'remove', shipId: id }), { class: 'remove' })
  remove.element.setAttribute('aria-label', 'Remove')
  const refill = key('REFILL', () => game.act({ type: 'refill', shipId: id }))
  const keys = h('div', { class: 'group' }, refill.element, team.element, remove.element)

  return {
    element: h('div', { class: 'row' }, button, game.mode !== 'battle' && keys),
    update(listed: ListedShip, all: readonly ListedShip[]) {
      const { ship, own } = listed
      const piloted = id === game.piloted.id
      button.classList.toggle('piloted', piloted)
      button.classList.toggle('enemy', !own)
      button.setAttribute('aria-pressed', String(piloted))
      setText(number, String(listed.number))
      setText(name, listed.name)
      readings.hidden = !ship
      const [words, color] = ship ? describe(ship, game.time) : listed.destroyed ? DESTROYED : ENEMY
      setText(doing, words)
      setColor(doing, color)
      if (ship) {
        const part = findComponent(ship, 'hull')!
        setText(hull.value, ship.destroyed ? 'LOST' : percentText(part.integrity))
        setColor(hull.value, CONDITION_COLOR[ship.destroyed ? 'destroyed' : conditionOf(part)])
        const earns = game.earns(ship)
        setText(hill.value, earns === null ? '--' : `+${earns.toFixed(1)}/S`)
        setColor(hill.value, earns ? 'green' : 'white')
        setText(speed.value, speedText(length(ship.velocity)))
        setText(away.value, piloted ? '--' : distanceText(distance(ship.position, game.piloted.position)))
      }
      team.element.hidden = refill.element.hidden = !game.roster
      refill.set({ disabled: listed.destroyed })
      const inUse = own || game.otherPlayer === 'connected'
      const isLast = inUse && all.filter((other) => other.own === own).length === 1
      remove.set({ disabled: isLast || game.isStuck })
    },
  }
}

/** Adds ships, and in the sandbox turns on the powers of a developer. */
function createAdding(game: Game) {
  const { account } = game
  const menu = createShipMenu(account)
  const designs = menu.element
  const add = (enemy: boolean) => () => designs.value && game.spawn(designs.value, enemy)
  const own = key('ADD', add(false))
  const enemy = key('ADD ENEMY', add(true), { color: 'red' })
  const developer = key('DEV', () => game.act({ type: 'developer', on: !game.roster }))

  const mostOf = (station: boolean) => (station ? game.stationsPerTeam : game.shipsPerTeam)
  return {
    element: h(
      'div',
      { class: 'keys' },
      h('div', { class: 'group' }, designs, own.element, enemy.element),
      developer.element,
    ),
    update() {
      menu.update()
      const isDeveloper = game.roster !== null
      const chosen = shipChoices(account)
      const station = [...chosen.mine, ...chosen.shared].some((choice) => choice.station && choice.id === designs.value)
      const enemies = listShips(game).filter((ship) => !ship.own && ship.station === station)
      own.set({ disabled: !game.hasRoomFor(station) || !designs.value || game.isStuck })
      enemy.set({ disabled: enemies.length >= mostOf(station) || !designs.value })
      enemy.element.hidden = !isDeveloper
      developer.element.hidden = game.mode !== 'sandbox'
      developer.set({ lit: isDeveloper, color: isDeveloper ? 'green' : 'cyan' })
    },
  }
}

type Doing = [words: string, color: ColorName]
const DESTROYED: Doing = ['DESTROYED', 'grey']
const ENEMY: Doing = ['ENEMY', 'red']

/** What a ship is doing and what is happening to it, most urgent first. */
function describe(ship: Ship, now: number): Doing {
  if (ship.destroyed) return DESTROYED
  if (ship.lastHit && now - ship.lastHit.time < 5) return ['UNDER FIRE', 'red']
  if (ship.lockWarningS !== null && now - ship.lockWarningS < 1.5) return ['LOCKED ON BY ENEMY', 'red']
  const damaged = ship.components.filter((component) => conditionOf(component) !== 'good')
  const parts: string[] = []
  if (ship.components.some((component) => isGun(component) && isFiring(component))) parts.push('FIRING')
  if (componentsOf(ship, 'miningLaser').some(({ state }) => state.kgPerS > 0)) parts.push('MINING')
  if (ship.docked) parts.push(`DOCKED ${ship.docked.name}`)
  if (ship.jobs.length > 0) parts.push(ship.jobs.length === 1 ? '1 JOB' : `${ship.jobs.length} JOBS`)
  if (componentsOf(ship, 'radar').some((radar) => radar.state.transmitting)) parts.push('RADAR ON')
  if (componentsOf(ship, 'radar').some((radar) => radar.state.broadcasting)) parts.push('BROADCASTING')
  if (ship.nav.autopilot !== 'off') parts.push(AUTOPILOT_TEXT[ship.nav.autopilot])
  else if (length(ship.acceleration) > 0) parts.push('BURNING')
  if (damaged.length > 0) parts.push(`${damaged.length} DAMAGED`)
  if (parts.length === 0) return ['QUIET', 'green']
  return [parts.join(', '), 'yellow']
}
