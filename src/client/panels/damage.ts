import { conditionOf } from '../../sim/components/condition.ts'
import { faultSpec } from '../../sim/components/faults.ts'
import { type Component, hasSwitch } from '../../sim/components/kinds.ts'
import { SETTINGS } from '../../sim/settings.ts'
import { designOf, findComponent } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import { createCanvas } from '../ui/canvas.ts'
import { CONDITION_COLOR } from '../ui/colors.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { percentText, powerText } from '../ui/format.ts'
import { drawPlan } from '../ui/plan.ts'
import { heatColor } from '../ui/status.ts'
import type { Panel } from './panel.ts'

/** Every component's state, with a plan of the ship. Damage is for good: nothing is repaired during a match. */
export function createDamagePanel(game: Game): Panel {
  const plan = createCanvas('plan')
  const rows = designOf(game.piloted).slots.map((slot) => {
    const integrity = h('span')
    const temperature = h('span')
    const row = h('button', { onclick: () => pick(slot.id) }, h('span', { text: slot.label }), integrity, temperature)
    row.type = 'button'
    return { slot: slot.id, row, integrity, temperature }
  })
  const pick = (slot: string) => {
    game.selectedSlot = game.selectedSlot === slot ? null : slot
    update()
  }

  const detailTitle = h('strong')
  const detailText = h('p')
  const power = key('SWITCH OFF', () => {
    const component = game.selectedSlot && findComponent(game.piloted, game.selectedSlot)
    if (component) game.order({ type: 'power', slot: component.slot, on: !component.enabled })
  })
  const testHit = key('TEST HIT', () => game.order({ type: 'testHit' }), { color: 'red' })

  const update = () => {
    const ship = game.piloted
    ship.components.forEach((component, i) => {
      const { row, integrity, temperature, slot } = rows[i]
      const condition = conditionOf(component)
      setText(integrity, condition === 'destroyed' ? 'LOST' : percentText(component.integrity))
      setColor(integrity, CONDITION_COLOR[condition])
      setText(temperature, `${Math.round(component.temperatureK)} K`)
      setColor(temperature, heatColor(component))
      row.classList.toggle('picked', slot === game.selectedSlot)
    })
    const picked = game.selectedSlot ? findComponent(ship, game.selectedSlot) : undefined
    setText(detailTitle, picked?.label ?? '')
    setText(detailText, picked ? describe(picked) : '')
    power.set({
      disabled: !picked || ship.destroyed || !hasSwitch(picked) || picked.integrity <= 0,
      text: picked && !picked.enabled ? 'SWITCH ON' : 'SWITCH OFF',
    })
    testHit.set({ disabled: ship.destroyed })
  }

  return {
    element: h(
      'div',
      { class: 'damage' },
      h('div', { class: 'plan-box' }, plan.element),
      h('div', { class: 'detail' }, detailTitle, detailText),
      h('div', { class: 'list' }, ...rows.map(({ row }) => row)),
      h(
        'div',
        { class: 'keys' },
        h('div', { class: 'group' }, power.element),
        h('div', { class: 'group' }, SETTINGS.testHits && testHit.element),
      ),
    ),
    update,
    draw() {
      const drawing = plan.begin()
      if (!drawing) return
      drawPlan(drawing, designOf(game.piloted), ({ id }) => {
        const condition = conditionOf(findComponent(game.piloted, id)!)
        return { color: CONDITION_COLOR[condition], strong: condition !== 'good', picked: id === game.selectedSlot }
      })
    },
    dispose: () => plan.dispose(),
  }
}

function describe(component: Component): string {
  if (component.integrity <= 0) return 'DESTROYED.'
  const faults = component.faults.map((fault) => faultSpec(fault).label)
  const power = component.tripped
    ? 'SHUT ITSELF DOWN, TOO HOT'
    : !component.enabled
      ? 'SWITCHED OFF'
      : !component.energized
        ? 'NO POWER'
        : component.powerUsedW > 0
          ? `USING ${powerText(component.powerUsedW)}`
          : 'NEEDS NO POWER'
  return [...(faults.length > 0 ? faults : ['NO FAULTS']), power, `LIMIT ${component.spec.heat.maxTempK} K`].join('. ')
}
