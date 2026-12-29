import type { Component } from '../../sim/components/kinds.ts'
import { componentsOf, designOf, findComponent, type Ship } from '../../sim/ship.ts'
import { pipeFor, pumpFlow } from '../../sim/systems/coolant.ts'
import { heatFlow } from '../../sim/systems/heat.ts'
import { coolantTrouble } from '../flight/messages.ts'
import type { Game } from '../game.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, key, setColor, setText, setVariable } from '../ui/dom.ts'
import { heatText, percentText } from '../ui/format.ts'
import { heatColor, statusOf } from '../ui/status.ts'
import type { Panel } from './panel.ts'

export interface Loop {
  tank: Component<'coolant'>
  /** Heat the water takes from the components, and gives to the radiators, in watts. */
  inW: number
  outW: number
}

/** Adds up the heat that flows through each of a ship's coolant tanks. */
export function loopsOf(ship: Ship): Loop[] {
  const loops = componentsOf(ship, 'coolant').map((tank): Loop => ({ tank, inW: 0, outW: 0 }))
  for (const component of ship.components) {
    const { toCoolantW } = heatFlow(ship, component)
    const loop = toCoolantW !== 0 && loops.find(({ tank }) => tank.slot === pipeFor(ship, component)?.tank.slot)
    if (!loop) continue
    if (toCoolantW > 0) loop.inW += toCoolantW
    else loop.outW -= toCoolantW
  }
  return loops
}

/** Where the heat goes: from each component into the water, on to the radiators, and whatever is left into the hull. */
export function createCoolantPanel(game: Game): Panel {
  const { slots } = designOf(game.piloted)
  const loops = componentsOf(game.piloted, 'coolant').map((tank) => {
    const [state, water, temperature, taken, given] = Array.from({ length: 5 }, () => h('output'))
    const bar = h('div', { class: 'bar flat' }, h('i'))
    const element = h(
      'li',
      {},
      h('p', {}, h('b', { text: tank.label }), state),
      bar,
      h('p', {}, water, temperature),
      h('p', {}, taken, given),
    )
    return { element, state, water, temperature, taken, given, bar }
  })

  // What warms the water first, and then the radiators, which cool it again.
  const isRadiator = (slot: string) => findComponent(game.piloted, slot)?.kind === 'radiator'
  const piped = slots.filter((slot) => slot.coolant)
  const rowOf = ({ id, label }: (typeof piped)[number]) => {
    const [name, temperature, rate, water, out] = Array.from({ length: 5 }, () => h('td'))
    name.textContent = label
    return { slot: id, element: h('tr', {}, name, temperature, rate, water, out), temperature, rate, water, out }
  }
  const cooled = piped.filter(({ id }) => !isRadiator(id)).map(rowOf)
  const radiating = piped.filter(({ id }) => isRadiator(id)).map(rowOf)
  const heading = (...texts: string[]) => h('tr', {}, ...texts.map((text) => h('th', { text })))
  const table = h(
    'table',
    {},
    h(
      'tbody',
      {},
      heading('COOLED', 'K / LIMIT', 'KW/K', 'TO WATER', 'TO HULL'),
      ...cooled.map(({ element }) => element),
    ),
    h('tbody', {}, heading('COOLING', 'K / LIMIT', 'KW/K', 'IN', 'OUT'), ...radiating.map(({ element }) => element)),
  )

  const hull = h('p', { class: 'hull' })
  const radiators = key('RADIATORS OUT', () => {
    const out = componentsOf(game.piloted, 'radiator').some((radiator) => radiator.state.deployed)
    game.order({ type: 'radiators', deployed: !out })
  })

  return {
    element: h(
      'div',
      { class: 'coolant' },
      h('ul', { class: 'loops' }, ...loops.map((loop) => loop.element)),
      h('div', { class: 'scroll' }, table),
      hull,
      h('div', { class: 'keys' }, h('div', { class: 'group' }, radiators.element)),
    ),
    update() {
      const ship = game.piloted
      loopsOf(ship).forEach((loop, i) => showLoop(loops[i], ship, loop))
      for (const { slot, temperature, rate, water, out } of [...cooled, ...radiating]) {
        const component = findComponent(ship, slot)!
        const flow = heatFlow(ship, component)
        const pipe = pipeFor(ship, component)
        setText(temperature, `${Math.round(component.temperatureK)} / ${component.spec.heat.maxTempK}`)
        setColor(temperature, component.integrity > 0 ? heatColor(component) : 'grey')
        const exchangeWPerK = component.spec.heat.coolantLinkWPerK * (pipe?.flow ?? 0)
        setText(rate, component.integrity > 0 ? (exchangeWPerK / 1000).toFixed(exchangeWPerK < 1000 ? 2 : 1) : 'LOST')
        setColor(
          rate,
          component.integrity <= 0 ? 'grey' : pipe?.leaking ? 'yellow' : exchangeWPerK > 0 ? 'green' : 'red',
        )
        const cools = component.kind === 'radiator'
        setText(water, heatText(cools ? -flow.toCoolantW : flow.toCoolantW))
        setText(out, heatText(cools ? flow.toSpaceW : flow.toHullW))
        setColor(out, cools ? 'green' : flow.toHullW > 5000 ? 'yellow' : 'white')
      }
      setText(hull, `HULL ${Math.round(findComponent(ship, 'hull')!.temperatureK)} K`)
      const out = componentsOf(ship, 'radiator').some((radiator) => radiator.state.deployed)
      radiators.set({
        text: out ? 'RADIATORS OUT' : 'RADIATORS IN',
        lit: out,
        disabled: ship.destroyed,
        color: out ? 'green' : 'yellow',
      })
    },
  }
}

type LoopView = Record<'state' | 'water' | 'temperature' | 'taken' | 'given' | 'bar', HTMLElement>

function showLoop(view: LoopView, ship: Ship, { tank, inW, outW }: Loop): void {
  const { waterKg } = tank.state
  const share = waterKg / tank.spec.capacityKg
  const amount: ColorName = share < 0.3 ? 'red' : share < 0.7 ? 'yellow' : 'green'
  const [text, color] = loopState(ship, tank)
  setText(view.state, text)
  setColor(view.state, color)
  setVariable(view.bar, '--fill', String(share))
  setColor(view.bar, amount)
  setText(view.water, `${Math.round(waterKg)} OF ${tank.spec.capacityKg} KG`)
  setColor(view.water, amount)
  setText(view.temperature, `${Math.round(tank.temperatureK)} K`)
  setColor(view.temperature, heatColor(tank))
  setText(view.taken, `IN ${heatText(inW)} KW`)
  setText(view.given, `OUT ${heatText(outW)} KW`)
  setColor(view.given, inW > outW * 1.1 + 2000 ? 'yellow' : 'white')
}

/** Like `statusOf`, but short enough for the narrow cards. */
function loopState(ship: Ship, tank: Component<'coolant'>): [string, ColorName] {
  const [words, color] = statusOf(tank)
  const status = words === 'SWITCHED OFF' ? 'OFF' : words.split(',')[0]
  if (color === 'grey') return [status, color]
  const trouble = coolantTrouble(ship, tank)?.split(',')[0]
  if (trouble) return [trouble, trouble === 'LOST' ? 'red' : 'yellow']
  if (status !== 'ON') return [status, color]
  const flow = pumpFlow(tank)
  return flow < 0.9 ? [`PUMP ${percentText(flow)}`, 'yellow'] : ['OK', 'green']
}
