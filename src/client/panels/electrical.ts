import { type Component, hasSwitch } from '../../sim/components/kinds.ts'
import { componentsOf, findComponent, type Ship } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, key, setColor, setText, setVariable } from '../ui/dom.ts'
import { heatText, percentText } from '../ui/format.ts'
import { heatColor, statusOf } from '../ui/status.ts'
import type { Panel } from './panel.ts'

/** Where the electricity comes from and goes to, with a switch for every component that has one. */
export function createElectricalPanel(game: Game): Panel {
  const supply = ['REACTOR', 'BATTERY'].map((title) => {
    const value = h('output')
    const bar = h('div', { class: 'bar flat' }, h('i'))
    return { element: h('li', {}, h('h3', { text: title }), value, bar), value, bar }
  })
  const [reactor, battery] = supply

  const rows = game.piloted.components
    .filter((component) => hasSwitch(component) || component.spec.power.drawW > 0)
    .map(({ slot, label, ...component }) => {
      const [watts, temperature, status] = [h('td'), h('td'), h('td')]
      const power = hasSwitch(component)
        ? key('ON', () => game.order({ type: 'power', slot, on: !findComponent(game.piloted, slot)!.enabled }))
        : null
      const element = h(
        'tr',
        {},
        h('td', { text: label }),
        watts,
        temperature,
        status,
        h('td', {}, power?.element ?? ''),
      )
      return { slot, element, watts, temperature, status, power }
    })

  return {
    element: h(
      'div',
      { class: 'electrical' },
      h('ul', { class: 'supply' }, ...supply.map((item) => item.element)),
      h(
        'div',
        { class: 'scroll' },
        h(
          'table',
          {},
          h(
            'thead',
            {},
            h('tr', {}, ...['COMPONENT', 'KW', 'TEMP', 'STATE', 'POWER'].map((text) => h('th', { text }))),
          ),
          h('tbody', {}, ...rows.map((row) => row.element)),
        ),
      ),
    ),
    update() {
      const ship = game.piloted
      const { outputW, maxW, share, flowW } = supplyOf(ship)
      setText(reactor.value, `${heatText(outputW)} OF ${heatText(maxW)} KW`)
      const strain: ColorName = outputW >= maxW * 0.99 ? 'red' : outputW > maxW * 0.8 ? 'yellow' : 'green'
      setColor(reactor.value, strain)
      setColor(reactor.bar, strain)
      setVariable(reactor.bar, '--fill', String(maxW > 0 ? outputW / maxW : 0))
      const flow =
        Math.abs(flowW) < 50 ? '' : `, ${flowW > 0 ? 'CHARGING' : 'DRAINING'} ${heatText(Math.abs(flowW))} KW`
      setText(battery.value, `${percentText(share)}${flow}`)
      const charge: ColorName = share < 0.2 ? 'red' : share < 0.5 ? 'yellow' : 'green'
      setColor(battery.value, charge)
      setColor(battery.bar, charge)
      setVariable(battery.bar, '--fill', String(share))

      for (const { slot, watts, temperature, status, power } of rows) {
        const component = findComponent(ship, slot)!
        const [text, color] = statusOf(component)
        setText(watts, isSource(component) ? `+${heatText(component.state.outputW)}` : heatText(component.powerUsedW))
        setColor(watts, isSource(component) ? 'green' : 'white')
        setText(temperature, `${Math.round(component.temperatureK)} K`)
        setColor(temperature, component.integrity > 0 ? heatColor(component) : 'grey')
        setText(status, text)
        setColor(status, color)
        power?.set({
          text: component.enabled ? 'ON' : 'OFF',
          lit: component.enabled && component.integrity > 0,
          color: component.enabled ? 'green' : 'cyan',
          disabled: ship.destroyed || component.integrity <= 0,
        })
      }
    },
  }
}

const isSource = (component: Component): component is Component<'reactor'> | Component<'solarPanel'> =>
  component.kind === 'reactor' || component.kind === 'solarPanel'

/** What reactors and solar panels give and the most they can, and how full the battery is and what flows into it, in watts. */
function supplyOf(ship: Ship) {
  const { usedW, availableW, batteryJ, batteryMaxJ, cableW } = ship.power
  const sources = [...componentsOf(ship, 'reactor'), ...componentsOf(ship, 'solarPanel')]
  const outputW = sources.reduce((sum, { state }) => sum + state.outputW, 0)
  const batteryMaxW = componentsOf(ship, 'battery').reduce(
    (sum, { integrity, enabled, spec, state }) =>
      sum + (integrity > 0 && enabled && state.chargeJ > 0 ? spec.maxFlowW : 0),
    0,
  )
  return {
    outputW,
    maxW: Math.max(outputW, availableW - batteryMaxW - Math.max(0, cableW)),
    share: batteryMaxJ > 0 ? batteryJ / batteryMaxJ : 0,
    flowW: outputW + cableW - usedW,
  }
}
