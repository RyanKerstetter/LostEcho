import { type Condition, conditionOf } from '../../sim/components/condition.ts'
import { faultSpec } from '../../sim/components/faults.ts'
import { type Component, hasSwitch } from '../../sim/components/kinds.ts'
import { SETTINGS } from '../../sim/settings.ts'
import { findComponent, type Ship } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import { createCanvas } from '../ui/canvas.ts'
import { CONDITION_COLOR } from '../ui/colors.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { createFacts } from '../ui/facts.ts'
import { percentText, powerText } from '../ui/format.ts'
import { drawPlan } from '../ui/plan.ts'
import { heatColor } from '../ui/status.ts'
import type { Panel } from './panel.ts'

interface DamageRow {
  /** Null for all the armour blocks together. */
  slot: string | null
  label: string
  integrity: number
  condition: Condition
  hottest: Component
}

/** A row for each component. A ship can have a hundred armour blocks, so those share the last one. */
export function damageRows({ components }: Pick<Ship, 'components'>): DamageRow[] {
  const blocks = components.filter(({ kind }) => kind === 'armour')
  const rows = components
    .filter(({ kind }) => kind !== 'armour')
    .map((component): DamageRow => {
      const { slot, label, integrity } = component
      return { slot, label, integrity, condition: conditionOf(component), hottest: component }
    })
  if (blocks.length === 0) return rows
  const conditions = new Set(blocks.map(conditionOf))
  return [
    ...rows,
    {
      slot: null,
      label: blocks.length > 1 ? `ARMOUR \u00d7${blocks.length}` : 'ARMOUR',
      integrity: blocks.reduce((sum, { integrity }) => sum + integrity, 0) / blocks.length,
      condition: conditions.size === 1 ? [...conditions][0] : 'damaged',
      hottest: blocks.reduce((a, b) => (b.temperatureK > a.temperatureK ? b : a)),
    },
  ]
}

/** Every component's state, with a plan of the ship. Damage is for good: nothing is repaired during a match. */
export function createDamagePanel(game: Game): Panel {
  const plan = createCanvas('plan')
  const rows = damageRows(game.piloted).map(({ slot, label }) => {
    const integrity = h('span')
    const temperature = h('span')
    const row = h('button', { onclick: () => slot && pick(slot) }, h('span', { text: label }), integrity, temperature)
    row.type = 'button'
    row.disabled = slot === null
    return { row, integrity, temperature }
  })
  const pick = (slot: string) => {
    game.selectedSlot = game.selectedSlot === slot ? null : slot
    update()
  }

  const detailTitle = h('strong')
  const detailText = h('p')
  const detailFacts = h('div', { class: 'facts-box' })
  let factsOfSlot: string | null = null
  const power = key('SWITCH OFF', () => {
    const component = game.selectedSlot && findComponent(game.piloted, game.selectedSlot)
    if (component) game.order({ type: 'power', slot: component.slot, on: !component.enabled })
  })
  const testHit = key('TEST HIT', () => game.order({ type: 'testHit' }), { color: 'red' })

  const update = () => {
    const ship = game.piloted
    damageRows(ship).forEach(({ slot, condition, hottest, ...now }, i) => {
      const { row, integrity, temperature } = rows[i]
      setText(integrity, condition === 'destroyed' ? 'LOST' : percentText(now.integrity))
      setColor(integrity, CONDITION_COLOR[condition])
      setText(temperature, `${Math.round(hottest.temperatureK)} K`)
      setColor(temperature, heatColor(hottest))
      row.classList.toggle('picked', slot !== null && slot === game.selectedSlot)
    })
    const picked = game.selectedSlot ? findComponent(ship, game.selectedSlot) : undefined
    setText(detailTitle, picked?.label ?? '')
    setText(detailText, picked ? describe(picked) : '')
    const slot = picked?.slot ?? null
    if (slot !== factsOfSlot) {
      factsOfSlot = slot
      detailFacts.replaceChildren(...(picked && picked.kind !== 'hull' ? [createFacts(picked.spec)] : []))
    }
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
      h('div', { class: 'detail' }, detailTitle, detailText, detailFacts),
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
      const { hull, slots } = game.piloted.design
      drawPlan(drawing, hull, slots, (id) => {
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
