import type { GunKind } from '../../sim/components/kinds.ts'
import { faultSpec } from '../../sim/components/faults.ts'
import { type DamageNote, type Game, type Report, WORTH_NAMING } from '../game.ts'
import { createCanvas } from '../ui/canvas.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, setColor, setText } from '../ui/dom.ts'
import { clockText, percentText } from '../ui/format.ts'
import { drawPlan } from '../ui/plan.ts'
import { nameOf } from '../ui/signals.ts'
import type { Panel } from './panel.ts'

const LINES = 12
const WEAPONS: Record<GunKind, string> = { autocannon: 'GUN', ciws: 'CIWS', railgun: 'RAILGUN' }

/** What a hit did, the worst first: 'RADAR LOST', 'GYROS -45%'. */
export function describeDamage(damaged: readonly DamageNote[]): string {
  const words = [...damaged]
    .sort((a, b) => Number(b.destroyed) - Number(a.destroyed) || b.lost - a.lost)
    .flatMap(({ label, lost, destroyed, faults }) => {
      if (destroyed) return [`${label} LOST`]
      const more = faults.length > 0 ? ` ${faultSpec(faults[0]).label}` : ''
      return lost >= WORTH_NAMING ? [`${label} \u2212${percentText(lost)}${more}`] : []
    })
  return words.length > 0 ? words.slice(0, 3).join(', ') : 'NO DAMAGE'
}

/**
 * What your guns have done: a plan of the enemy ship as it looks from outside, with everything they broke, and a line for each
 * hit.
 */
export function createFeedbackPanel(game: Game): Panel {
  const plan = createCanvas('plan')
  const name = h('strong')
  const hull = h('output')
  const lines = Array.from({ length: LINES }, () => {
    const [time, who, what] = [h('span'), h('span'), h('span')]
    return { element: h('li', {}, time, who, what), time, who, what }
  })

  /** The target, or else the ship that was hit last. */
  const shownId = (): string | null => {
    const { targetId } = game.piloted
    if (targetId !== null && game.damageDone.has(targetId)) return targetId
    return game.reports[0]?.contactId ?? targetId
  }
  const lossOf = (slot: string): number => game.damageDone.get(shownId() ?? '')?.lost.get(slot) ?? 0

  return {
    element: h(
      'div',
      { class: 'feedback' },
      h('header', { class: 'title' }, name, hull),
      h('div', { class: 'plan-box' }, plan.element),
      h('ol', { class: 'log' }, ...lines.map(({ element }) => element)),
    ),
    update() {
      const id = shownId()
      const contact = id === null ? undefined : game.contacts.get(id)
      setText(name, contact ? nameOf(contact) : (game.reports[0]?.name ?? 'NO HITS'))
      const left = 1 - lossOf('hull')
      const dead = contact?.wrecked === true
      setText(hull, game.damageDone.size === 0 ? '' : dead ? 'DESTROYED' : `HULL ${percentText(left)}`)
      setColor(hull, dead ? 'green' : colorOf(1 - left))
      lines.forEach(({ element, time, who, what }, i) => {
        const report: Report | undefined = game.reports[i]
        element.hidden = !report
        if (!report) return
        setText(time, clockText(report.time))
        setText(who, report.name)
        setText(what, `${WEAPONS[report.weapon]}  ${describeDamage(report.damaged)}`)
        setColor(what, report.damaged.some(({ destroyed }) => destroyed) ? 'red' : 'white')
      })
    },
    draw() {
      const drawing = plan.begin()
      if (!drawing) return
      const id = shownId() ?? ''
      const damage = game.damageDone.get(id)
      const design = damage?.design ?? game.seen.get(id)?.design
      if (!design) return
      const hidden = [...(damage?.parts.values() ?? [])].filter(
        ({ slot }) => !design.slots.some(({ id }) => id === slot),
      )
      const parts = [...design.slots, ...hidden.map(({ slot, position, size }) => ({ id: slot, position, size }))]
      drawPlan(drawing, design.hull, parts, (id) => {
        const lost = lossOf(id)
        return { color: colorOf(lost), strong: lost > 0.05, picked: false }
      })
    },
    dispose: () => plan.dispose(),
  }
}

/** The more of an enemy component is gone, the redder it is. Parts that are not known to be hit stay grey. */
const colorOf = (lost: number): ColorName => (lost >= 0.5 ? 'red' : lost > 0.05 ? 'yellow' : 'grey')
