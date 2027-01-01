import type { Component } from '../../sim/components/kinds.ts'
import { componentsOf, findComponent, type Ship } from '../../sim/ship.ts'
import type { CoolantLine } from '../../sim/ships/blueprint.ts'
import { canTurn, isLeaking, isOpen, pipeFor, pumpFlow, tankOf, valveOf } from '../../sim/systems/coolant.ts'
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

/** Whether water runs through a line, and if not, why. */
export function lineState(ship: Ship, line: CoolantLine): [string, ColorName] {
  const regulator = valveOf(ship, line)
  if (regulator && regulator.block.integrity <= 0) return ['LOST', 'grey']
  if (regulator && !regulator.valve.open) return regulator.valve.tripped ? ['TRIPPED', 'red'] : ['SHUT', 'cyan']
  const tank = tankOf(ship, line)
  if (!tank || tank.integrity <= 0 || tank.state.waterKg <= 0) return ['DRY', 'red']
  if (pumpFlow(tank) === 0) return ['NO FLOW', 'red']
  return isLeaking(ship, line) ? ['LEAK', 'yellow'] : ['OPEN', 'green']
}

/**
 * The tanks, a key for the regulator of each line, and where the heat goes: from each component into the water, on to the
 * radiators, and whatever is left into the hull.
 */
export function createCoolantPanel(game: Game): Panel {
  const { lines } = game.piloted.design
  const tanks = componentsOf(game.piloted, 'coolant').map((tank) => {
    const [state, water, temperature, taken, given] = Array.from({ length: 5 }, () => h('output'))
    const bar = h('div', { class: 'bar flat' }, h('i'))
    const own = lines
      .filter((line) => line.tank === tank.slot)
      .map((line) => {
        const words = h('small')
        const item = key('', () =>
          game.order({ type: 'valve', line: line.id, open: !valveOf(game.piloted, line)?.valve.open }),
        )
        item.element.append(h('span', { text: line.name }), words)
        return { ...item, line, words }
      })
    const element = h(
      'section',
      {},
      h('p', {}, h('b', { text: tank.label }), state),
      bar,
      h('p', {}, water, temperature),
      h('p', {}, taken, given),
      h('div', { class: 'lines' }, ...own.map((line) => line.element)),
    )
    return { element, state, water, temperature, taken, given, bar, lines: own }
  })

  const rowOf = ({ slot, label }: Component) => {
    const [name, line, temperature, water, out] = Array.from({ length: 5 }, () => h('td'))
    name.textContent = label
    return { slot, element: h('tr', {}, name, line, temperature, water, out), line, temperature, water, out }
  }
  // What warms the water first, and then the radiators, which cool it again.
  const piped = game.piloted.components.filter((component) => component.lines.length > 0)
  const cooled = piped.filter(({ kind }) => kind !== 'radiator').map(rowOf)
  const radiating = piped.filter(({ kind }) => kind === 'radiator').map(rowOf)
  const heading = (...texts: string[]) => h('tr', {}, ...texts.map((text) => h('th', { text })))
  const table = h(
    'table',
    {},
    h('tbody', {}, heading('COOLED', 'LINE', 'K/LIMIT', 'WATER', 'HULL'), ...cooled.map(({ element }) => element)),
    h('tbody', {}, heading('COOLING', 'LINE', 'K/LIMIT', 'IN', 'OUT'), ...radiating.map(({ element }) => element)),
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
      h(
        'div',
        { class: 'scroll' },
        h('div', { class: 'tanks' }, ...tanks.map((tank) => tank.element)),
        piped.length > 0 && table,
      ),
      h('div', { class: 'keys' }, hull, h('div', { class: 'group' }, radiators.element)),
    ),
    update() {
      const ship = game.piloted
      loopsOf(ship).forEach((loop, i) => showTank(tanks[i], ship, loop))
      for (const { line, words, set } of tanks.flatMap((tank) => tank.lines)) {
        const [text, color] = lineState(ship, line)
        const regulator = valveOf(ship, line)
        setText(words, text)
        set({ lit: isOpen(ship, line), color, disabled: ship.destroyed || !regulator || !canTurn(regulator.block) })
      }
      for (const { slot, line, temperature, water, out } of [...cooled, ...radiating]) {
        const component = findComponent(ship, slot)!
        const flow = heatFlow(ship, component)
        const pipe = pipeFor(ship, component)
        setText(line, pipe?.line.name ?? (component.integrity > 0 ? 'NONE' : 'LOST'))
        setColor(line, pipe ? (component.leaksFrom === pipe.line.id ? 'yellow' : 'green') : 'red')
        setText(temperature, `${Math.round(component.temperatureK)}/${component.spec.heat.maxTempK}`)
        setColor(temperature, component.integrity > 0 ? heatColor(component) : 'grey')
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
        disabled: ship.destroyed || radiating.length === 0,
        color: out ? 'green' : 'yellow',
      })
    },
  }
}

type TankView = Record<'state' | 'water' | 'temperature' | 'taken' | 'given' | 'bar', HTMLElement>

function showTank(view: TankView, ship: Ship, { tank, inW, outW }: Loop): void {
  const { waterKg } = tank.state
  const share = waterKg / tank.spec.capacityKg
  const amount: ColorName = share < 0.3 ? 'red' : share < 0.7 ? 'yellow' : 'green'
  const [text, color] = tankState(ship, tank)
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
function tankState(ship: Ship, tank: Component<'coolant'>): [string, ColorName] {
  const [words, color] = statusOf(tank)
  const status = words === 'SWITCHED OFF' ? 'OFF' : words.split(',')[0]
  if (color === 'grey') return [status, color]
  const trouble = coolantTrouble(ship, tank)?.split(',')[0]
  if (trouble) return [trouble, trouble === 'LOST' ? 'red' : 'yellow']
  if (status !== 'ON') return [status, color]
  const flow = pumpFlow(tank)
  return flow < 0.9 ? [`PUMP ${percentText(flow)}`, 'yellow'] : ['OK', 'green']
}
