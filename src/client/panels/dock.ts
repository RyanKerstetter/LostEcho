import type { Transfer } from '../../sim/systems/docking.ts'
import type { Ship } from '../../sim/ship.ts'
import { type Dockable, dockables, type Good, goodsAt, guestsOf, pricesHere } from '../docking.ts'
import type { Game } from '../game.ts'
import { besideStation } from '../stations.ts'
import { createChoice, createRows } from '../ui/checklist.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { countText, distanceText, massText, powerText } from '../ui/format.ts'
import { describe, PROPELLANT } from './cargo.ts'
import type { Panel } from './panel.ts'

/** How much one press moves. Null is all there is. */
export const AMOUNTS: [kg: number | null, text: string][] = [
  [10, '10 KG'],
  [100, '100 KG'],
  [1000, '1 T'],
  [10_000, '10 T'],
  [100_000, '100 T'],
  [null, 'ALL'],
]

/** Docking, and moving things through the cable. At a trader that is buying and selling. */
export function createDockPanel(game: Game): Panel {
  const [guests, hosts] = [h('ul', { class: 'list' }), h('ul', { class: 'list' })]
  const showGuests = createRows(guests, ({ id }: Ship) => String(id), createGuestRow(game))
  const showHosts = createRows(hosts, ({ key }: Dockable) => key, createHostRow(game))
  const nearby = h('section', { class: 'hosts' }, guests, hosts)

  const name = h('strong', { color: 'green' })
  const rate = h('output')
  const power = h('output')
  const credits = h('output', { color: 'green' })
  const undock = key('UNDOCK', () => game.order({ type: 'undock' }))
  const amount = createChoice(AMOUNTS, 1000)
  const theirs = h('small')
  const goods = h('ul', { class: 'list' })
  const showGoods = createRows(goods, ({ item }: Good) => item, createGoodRow(game, amount.chosen))
  const tied = h(
    'section',
    { class: 'tied' },
    h('div', { class: 'title' }, name, rate, power, credits, undock.element),
    amount.element,
    h('div', { class: 'heads' }, h('span'), h('small', { text: 'ABOARD' }), theirs),
    goods,
  )
  return {
    element: h('div', { class: 'dock' }, nearby, tied),
    update() {
      const ship = game.piloted
      const { docked } = ship
      nearby.hidden = docked !== null
      tied.hidden = docked === null
      if (!docked) {
        showGuests(guestsOf(game))
        showHosts(dockables(game))
        return
      }
      const { cableW } = ship.power
      setText(name, docked.name)
      setText(rate, `${countText(docked.kgPerS)} KG/S`)
      setText(power, `${cableW < 0 ? '\u2212' : '+'}${powerText(Math.abs(cableW))}`)
      setColor(power, Math.abs(cableW) > 1 ? 'white' : 'grey')
      credits.hidden = pricesHere(game) === null
      setText(credits, `${countText(game.corporation.credits)} CR`)
      setText(theirs, docked.trades ? 'CR / T' : 'THERE')
      tied.classList.toggle('trades', docked.trades)
      undock.set({ disabled: ship.destroyed })
      showGoods(goodsAt(game))
    },
  }
}

/** A ship that is tied to this one. What goes through the cable is up to that ship. */
const createGuestRow = (game: Game) => (first: Ship) => {
  const [name, rate] = [h('span', { color: 'green' }), h('output')]
  const fly = key('FLY', () => game.pilot(first.number))
  return {
    element: h('li', {}, name, h('span', { text: 'DOCKED' }), rate, h('div', { class: 'group' }, fly.element)),
    update({ number, design, docked }: Ship) {
      setText(name, `${number} ${design.label}`)
      setText(rate, `${countText(docked?.kgPerS ?? 0)} KG/S`)
    },
  }
}

const createHostRow =
  (game: Game) =>
  ({ key: id }: Dockable) => {
    let shown: Dockable
    const [name, range] = [h('span'), h('output')]
    const checks = (['NEAR', 'SLOW'] as const).map((text) => h('li', { text }))
    const dock = key('DOCK', () => game.order(shown.order))
    const goThere = key('SET WPT', () =>
      game.order({ type: 'waypoint', position: besideStation(shown, game.piloted.position) }),
    )
    const element = h(
      'li',
      {},
      name,
      range,
      h('ul', { class: 'checklist' }, ...checks),
      h('div', { class: 'group' }, goThere.element, dock.element),
    )
    element.dataset.host = id
    return {
      element,
      update(host: Dockable) {
        shown = host
        setText(name, host.name)
        setColor(name, host.trades ? 'white' : 'green')
        setText(range, distanceText(host.rangeM))
        ;[host.isNear, host.isSlow].forEach((isSo, i) => {
          checks[i].classList.toggle('checked', isSo)
          setColor(checks[i], isSo ? 'white' : 'grey')
        })
        const { destroyed } = game.piloted
        goThere.set({ disabled: destroyed })
        dock.set({ disabled: destroyed || !host.isNear || !host.isSlow })
      },
    }
  }

const createGoodRow = (game: Game, chosen: () => number | null) => () => {
  let shown: Good
  const [name, detail, ours, theirs] = [h('span'), h('small'), h('output'), h('output')]
  /** Starts to move it one way, or stops that. */
  const move = (give: boolean) => () => {
    const { item, moving } = shown
    game.order({ type: 'transfer', item, give, kg: moving?.give === give ? 0 : chosen() })
  }
  const [take, give] = [key('TAKE', move(false)), key('GIVE', move(true))]
  const show = (item: typeof take, text: string, price: number | null, going: Transfer | null, possible: boolean) => {
    const left = going && (going.leftKg === null ? 'ALL' : massText(going.leftKg))
    item.set({
      text: left ?? (price === null ? text : `${text} ${countText(price)}`),
      lit: going !== null,
      color: going ? 'green' : 'cyan',
      disabled: going === null && (!possible || game.piloted.destroyed),
    })
  }
  return {
    element: h('li', {}, name, ours, theirs, take.element, give.element, detail),
    update(good: Good) {
      shown = good
      const { sample, oursKg, theirsKg, buysAt, sellsAt, moving } = good
      const words = sample ? describe(sample) : PROPELLANT
      setText(name, words.name)
      setText(detail, sample?.type === 'ore' ? words.detail : '')
      setText(ours, massText(oursKg))
      setColor(ours, oursKg > 0 ? 'white' : 'grey')
      theirs.hidden = theirsKg === null
      setText(theirs, massText(theirsKg ?? 0))
      setColor(theirs, theirsKg ? 'white' : 'grey')
      const trades = theirsKg === null
      const [out, back] = [moving?.give === true ? moving : null, moving?.give === false ? moving : null]
      show(take, trades ? 'BUY' : 'TAKE', sellsAt, back, trades ? sellsAt !== null : theirsKg > 0)
      show(give, trades ? 'SELL' : 'GIVE', buysAt, out, oursKg > 0 && (!trades || buysAt !== null))
      take.element.style.visibility = trades && sellsAt === null ? 'hidden' : ''
      give.element.style.visibility = trades && buysAt === null ? 'hidden' : ''
    },
  }
}
