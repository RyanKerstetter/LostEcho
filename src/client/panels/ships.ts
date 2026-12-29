import { conditionOf } from '../../sim/components/condition.ts'
import { distance, length } from '../../sim/math/vec3.ts'
import { componentsOf, designOf, findComponent, type Ship } from '../../sim/ship.ts'
import { isFiring, isGun } from '../../sim/weapons/guns.ts'
import type { Game } from '../game.ts'
import { CONDITION_COLOR, type ColorName } from '../ui/colors.ts'
import { h, setColor, setText } from '../ui/dom.ts'
import { distanceText, percentText, speedText } from '../ui/format.ts'
import { AUTOPILOT_TEXT } from './autopilot.ts'
import type { Panel } from './panel.ts'

/** All your ships at a glance. Pressing one, or its number on the keyboard, puts it on the displays. */
export function createShipsPanel(game: Game): Panel {
  const rows = game.ships.map((ship) => {
    const cells = {
      doing: h('span', { class: 'doing' }),
      hull: h('output'),
      hill: h('output'),
      speed: h('output'),
      away: h('output'),
    }
    const cell = (title: string, value: HTMLElement) => h('span', { class: 'cell' }, h('small', { text: title }), value)
    const row = h(
      'button',
      {
        onclick: () => {
          game.pilot(ship.number)
          update()
        },
      },
      h('b', { text: String(ship.number) }),
      h('span', { class: 'name', text: `${designOf(ship).label} ${ship.number}` }),
      cells.doing,
      cell('HULL', cells.hull),
      cell('HILL', cells.hill),
      cell('SPEED', cells.speed),
      cell('AWAY', cells.away),
    )
    row.type = 'button'
    return { row, cells }
  })

  const update = () => {
    game.ships.forEach((ship, i) => {
      const { row, cells } = rows[i]
      const piloted = ship.id === game.piloted.id
      row.classList.toggle('piloted', piloted)
      row.setAttribute('aria-pressed', String(piloted))
      const [doing, color] = describe(ship, game.time)
      setText(cells.doing, doing)
      setColor(cells.doing, color)
      const hull = findComponent(ship, 'hull')!
      setText(cells.hull, ship.destroyed ? 'LOST' : percentText(hull.integrity))
      setColor(cells.hull, CONDITION_COLOR[ship.destroyed ? 'destroyed' : conditionOf(hull)])
      const earns = game.earns(ship)
      setText(cells.hill, earns === null ? '--' : `+${earns.toFixed(1)}/S`)
      setColor(cells.hill, earns ? 'green' : 'white')
      setText(cells.speed, speedText(length(ship.velocity)))
      setText(cells.away, piloted ? '--' : distanceText(distance(ship.position, game.piloted.position)))
    })
  }
  return { element: h('div', { class: 'ships' }, ...rows.map(({ row }) => row)), update }
}

/** What a ship is doing and what is happening to it, most urgent first. */
function describe(ship: Ship, now: number): [string, ColorName] {
  if (ship.destroyed) return ['DESTROYED', 'grey']
  if (ship.lastHit && now - ship.lastHit.time < 5) return ['UNDER FIRE', 'red']
  if (ship.lockWarningS !== null && now - ship.lockWarningS < 1.5) return ['LOCKED ON BY ENEMY', 'red']
  const damaged = ship.components.filter((component) => conditionOf(component) !== 'good')
  const parts: string[] = []
  if (ship.components.some((component) => isGun(component) && isFiring(component))) parts.push('FIRING')
  if (componentsOf(ship, 'radar').some((radar) => radar.state.transmitting)) parts.push('RADAR ON')
  if (ship.nav.autopilot !== 'off') parts.push(AUTOPILOT_TEXT[ship.nav.autopilot])
  else if (length(ship.acceleration) > 0) parts.push('BURNING')
  if (damaged.length > 0) parts.push(`${damaged.length} DAMAGED`)
  if (parts.length === 0) return ['QUIET', 'green']
  return [parts.join(', '), 'yellow']
}
