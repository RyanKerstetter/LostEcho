import { faultSpec } from '../../sim/components/faults.ts'
import { stuckThrottle } from '../../sim/components/condition.ts'
import type { Component } from '../../sim/components/kinds.ts'
import { length } from '../../sim/math/vec3.ts'
import { G0 } from '../../sim/physics.ts'
import { canThrust, componentsOf, massOf, type Ship } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, key, setColor, setText, setVariable } from '../ui/dom.ts'
import { percentText, speedText } from '../ui/format.ts'
import { fuelOf } from '../ui/fuel.ts'
import type { Panel } from './panel.ts'

/** One column for each thruster: a switch, and how hard it is pushing. */
export function createThrustersPanel(game: Game): Panel {
  const speed = h('output')
  const thrust = h('output')
  const mass = h('output')
  const fuel = h('output')
  const deltaV = h('output')
  const columns = componentsOf(game.piloted, 'thruster').map(({ slot }, i) => {
    const amount = h('output')
    const bar = h('div', { class: 'bar' }, h('i'))
    const status = h('span', { class: 'status' })
    const temperature = h('span', { class: 'temperature' })
    const power = key('OFF', () => {
      const thruster = componentsOf(game.piloted, 'thruster')[i]
      game.order({ type: 'thruster', slot, on: !isRunning(thruster) })
    })
    return {
      element: h(
        'div',
        { class: 'column' },
        h('h3', { text: String(i + 1) }),
        bar,
        amount,
        h('span', { class: 'unit', text: 'KN' }),
        temperature,
        status,
        power.element,
      ),
      amount,
      bar,
      status,
      temperature,
      power,
    }
  })
  const allOn = key('ALL ON', () => game.order({ type: 'allThrusters', on: true }))
  const allOff = key('ALL OFF', () => game.order({ type: 'allThrusters', on: false }))
  const summary = (title: string, value: HTMLElement) => h('div', {}, h('span', { text: title }), value)

  return {
    element: h(
      'div',
      { class: 'thrusters' },
      h(
        'div',
        { class: 'summary' },
        summary('THRUST', thrust),
        summary('SPEED', speed),
        summary('ΔV', deltaV),
        summary('HYDROLOX', fuel),
        summary('MASS', mass),
      ),
      h('div', { class: 'columns' }, ...columns.map((column) => column.element)),
      h('div', { class: 'keys' }, h('div', { class: 'group' }, allOn.element, allOff.element)),
    ),
    update() {
      const ship = game.piloted
      const acceleration = length(ship.acceleration) / G0
      setText(speed, speedText(length(ship.velocity)))
      setColor(speed, 'white')
      setText(thrust, `${acceleration.toFixed(1)} G`)
      setColor(thrust, acceleration > 0 ? 'green' : 'white')
      setText(mass, `${(massOf(ship) / 1000).toFixed(1)} T`)
      setColor(mass, 'white')
      const { share, deltaVMps } = fuelOf(ship)
      setText(deltaV, speedText(deltaVMps))
      setColor(deltaV, deltaVMps < length(ship.velocity) ? 'red' : 'white')
      setText(fuel, percentText(share))
      setColor(fuel, share < 0.25 ? 'yellow' : 'white')
      componentsOf(ship, 'thruster').forEach((thruster, i) => {
        const column = columns[i]
        const { thrustN } = thruster.state
        setText(column.amount, String(Math.round(thrustN / 1000)))
        setColor(column.amount, thrustN > 0 ? 'green' : 'white')
        setColor(column.bar, 'green')
        setVariable(column.bar, '--fill', String(thrustN / thruster.spec.maxThrustN))
        setText(column.temperature, `${Math.round(thruster.temperatureK)} K`)
        setColor(
          column.temperature,
          thruster.temperatureK > thruster.spec.heat.maxTempK
            ? 'red'
            : thruster.temperatureK > 700
              ? 'yellow'
              : 'white',
        )
        const running = isRunning(thruster)
        const [text, color] = statusOf(ship, thruster)
        setText(column.status, text)
        setColor(column.status, color)
        column.power.set({
          text: running ? 'ON' : 'OFF',
          lit: running,
          color: running ? 'green' : 'cyan',
          disabled: ship.destroyed || (!canThrust(ship, thruster) && !running),
        })
      })
      allOn.set({ disabled: ship.destroyed })
      allOff.set({ disabled: ship.destroyed })
    },
  }
}

const isRunning = (thruster: Component<'thruster'>): boolean =>
  thruster.state.on || thruster.state.autoThrottle > 0 || stuckThrottle(thruster) === 1

function statusOf(ship: Ship, thruster: Component<'thruster'>): [string, ColorName] {
  if (thruster.integrity <= 0) return ['DESTROYED', 'grey']
  if (!thruster.enabled) return ['SWITCHED OFF', 'grey']
  if (thruster.faults.length > 0) return [faultSpec(thruster.faults[0]).label, 'yellow']
  if (!canThrust(ship, thruster)) return ['NO HYDROLOX', 'red']
  if (thruster.integrity < 0.9) return ['DAMAGED', 'yellow']
  return ship.nav.autopilot === 'off' ? ['READY', 'white'] : ['AUTOPILOT', 'green']
}
