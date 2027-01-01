import type { Blueprint } from '../../sim/ships/blueprint.ts'
import { designFile } from '../../sim/ships/read.ts'
import type { Account } from '../account.ts'
import { h, key } from '../ui/dom.ts'
import { createFileKey, createFiller, createSureKey } from './widgets.ts'
import type { Workspace } from './workspace.ts'

/** The page with every saved ship and station. */

/** In bytes. An account can't hold more than this. */
const LARGEST_FILE = 4_000_000

export interface ListedDesign {
  id: string
  name: string
  station: boolean
  isPublic: boolean
}

/** All of them, the player's own first. */
export function listDesigns({ mine, shared }: Pick<Account, 'mine' | 'shared'>): ListedDesign[] {
  const entry =
    (isPublic: boolean) =>
    ({ id, name, hull }: Blueprint): ListedDesign => ({ id, name, station: hull.station === true, isPublic })
  return [...mine.map(entry(false)), ...shared.map(entry(true))]
}

export function createOpenPage(account: Account, work: Workspace, close: () => void) {
  const list = h('ul')
  const fill = createFiller(list)
  const problem = h('output', { color: 'red' })
  const choose = createFileKey('IMPORT', async (file) => {
    const before = work.ship
    problem.textContent = work.take(file.size > LARGEST_FILE ? '' : await file.text())
    if (work.ship !== before) close()
  })
  const element = h('div', { class: 'saved-designs' }, h('div', { class: 'group' }, choose, problem), list)
  const row = ({ id, name, station, isPublic }: ListedDesign): HTMLElement => {
    const open = createSureKey(
      name,
      () => work.isAtRisk,
      () => {
        work.open(id)
        close()
      },
      { class: 'name' },
    )
    open.element.classList.toggle('open', work.ship.id === id)
    const remove = createSureKey(
      '\u00d7',
      () => true,
      () => account.remove(id),
      { class: 'small' },
    )
    return h(
      'li',
      {},
      open.element,
      h('small', { text: station ? 'STATION' : 'SHIP' }),
      key('EXPORT', () => exportShip(account, id)).element,
      isPublic ? h('small', { text: 'PUBLIC' }) : remove.element,
    )
  }
  return {
    element,
    /** Forgets what went wrong the last time. */
    start: (): void => void (problem.textContent = ''),
    update: (): void => fill(`${account.version} ${work.version}`, () => listDesigns(account).map(row)),
  }
}

/** Gives the player a file with a ship, which IMPORT reads, and which can go into the public-ships folder. */
function exportShip(account: Account, id: string): void {
  const ship = account.find(id)
  if (!ship) return
  const link = h('a')
  const text = JSON.stringify(designFile([ship]), null, 2)
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  link.download = `${ship.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}
