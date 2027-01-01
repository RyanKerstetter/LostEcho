import type { FleetEntry, LobbyView, Side } from '../../net/protocol.ts'
import { SETTINGS } from '../../sim/settings.ts'
import type { Account } from '../account.ts'
import { createShipMenu, shipChoices } from '../panels/ships.ts'
import { createStepper } from '../ui/checklist.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'

/** The ships of a battle, which the host picks: the same for both sides, or others for each. */

/** Everything that can be picked: the player's own ships, and those that everyone has. */
export function battleShips(account: Account): ReturnType<typeof shipChoices> {
  const { mine, shared } = shipChoices(account)
  return { mine: mine.filter(({ station }) => !station), shared: shared.filter(({ station }) => !station) }
}

export interface FleetRow extends FleetEntry {
  canAdd: boolean
}

/** What was picked, and whether there can be more of each. */
export function fleetRows(
  account: Account,
  { fleet, you }: { fleet: FleetEntry[] } & Pick<LobbyView, 'you'>,
): { rows: FleetRow[]; total: number } {
  const total = fleet.reduce((sum, { count }) => sum + count, 0)
  const { mine, shared } = battleShips(account)
  const ready = [...mine, ...shared].filter((choice) => choice.ready).map(({ id }) => id)
  const hasRoom = you === 0 && total < SETTINGS.mostShipsPerTeam
  return { rows: fleet.map((entry) => ({ ...entry, canAdd: hasRoom && ready.includes(entry.designId) })), total }
}

interface FleetActions {
  setSameShips(same: boolean): void
  /** Gives a side one more or one less of a ship. */
  changeFleet(side: Side, designId: string, add: boolean): void
}

/** Whether both sides get the same ships, and the list for both or for each. */
export function createFleets(account: Account, { setSameShips, changeFleet }: FleetActions) {
  const same = key('SAME SHIPS', () => setSameShips(true))
  const different = key('DIFFERENT SHIPS', () => setSameShips(false))
  const createPicker = (side: Side) =>
    createFleetPicker(account, side, (designId, add) => changeFleet(side, designId, add))
  const [host, guest] = [createPicker('host'), createPicker('guest')]
  const lists = h('div', { class: 'fleets' }, host.element, guest.element)
  let shown: LobbyView | null = null
  return {
    element: h('section', { class: 'sides' }, h('div', { class: 'choices' }, same.element, different.element), lists),
    update(lobby: LobbyView | null = shown) {
      if (!lobby) return
      shown = lobby
      const { sameShips, you } = lobby
      same.set({ lit: sameShips, disabled: you !== 0 && !sameShips })
      different.set({ lit: !sameShips, disabled: you !== 0 && sameShips })
      guest.element.hidden = sameShips
      lists.classList.toggle('two', !sameShips)
      host.update(lobby)
      guest.update(lobby)
    },
  }
}

/** The list of what was picked for one side, and for the host a menu to add more from. */
function createFleetPicker(account: Account, side: Side, change: (designId: string, add: boolean) => void) {
  const title = h('span')
  const total = h('output')
  const list = h('ul')
  const lines = new Map<string, ReturnType<typeof createLine>>()
  const menu = createShipMenu(account, battleShips)
  const add = key('ADD', () => menu.element.value && change(menu.element.value, true))
  const adding = h('div', { class: 'actions' }, menu.element, add.element)

  const createLine = (designId: string) => {
    const name = h('span', { class: 'name' })
    const less = key('\u2212', () => change(designId, false))
    const more = key('+', () => change(designId, true))
    less.element.setAttribute('aria-label', 'Fewer')
    more.element.setAttribute('aria-label', 'More')
    const { element, value } = createStepper(less.element, more.element)
    return {
      element: h('li', {}, name, element),
      show({ name: text, count, canAdd }: FleetRow, isHost: boolean) {
        setText(name, text)
        setText(value, String(count))
        more.set({ disabled: !canAdd })
        less.element.hidden = more.element.hidden = !isHost
      },
    }
  }

  return {
    element: h('section', { class: 'fleet' }, h('header', {}, title, total), list, adding),
    update({ you, players, fleets, sameShips }: LobbyView) {
      const isHost = you === 0
      const { rows, total: count } = fleetRows(account, { fleet: fleets[side], you })
      const isAi = side === 'guest' && players[1].state === 'empty'
      setText(title, sameShips ? 'SHIPS PER SIDE' : isAi ? 'AI' : side.toUpperCase())
      setText(total, `${count} / ${SETTINGS.mostShipsPerTeam}`)
      setColor(total, count > 0 ? 'green' : 'red')
      for (const id of lines.keys()) if (!rows.some(({ designId }) => designId === id)) lines.delete(id)
      const elements = rows.map((row) => {
        let line = lines.get(row.designId)
        if (!line) lines.set(row.designId, (line = createLine(row.designId)))
        line.show(row, isHost)
        return line.element
      })
      // A key that is taken out and put back while it is pressed would miss the click.
      if (elements.length !== list.children.length || elements.some((element, i) => element !== list.children[i]))
        list.replaceChildren(...elements)
      menu.update()
      add.set({ disabled: count >= SETTINGS.mostShipsPerTeam || !menu.element.value })
      adding.hidden = !isHost
    },
  }
}
