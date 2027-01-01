import { isStation } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import { createReadings } from '../ui/checklist.ts'
import { h } from '../ui/dom.ts'
import { countText } from '../ui/format.ts'
import type { Panel } from './panel.ts'

/** What the player owns. */
export function createCorporationPanel(game: Game): Panel {
  const readings = createReadings({
    credits: 'CREDITS',
    earned: 'EARNED',
    spent: 'SPENT',
    ships: 'SHIPS',
    stations: 'STATIONS',
    jobs: 'JOBS',
  })
  return {
    element: h('div', { class: 'corporation' }, readings.element),
    update() {
      const { credits, earned, spent } = game.corporation
      const working = game.ships.filter(({ destroyed }) => !destroyed)
      const stations = working.filter(isStation)
      const count = (have: number, most: number) => (most > 0 ? `${have} / ${most}` : String(have))
      readings.set('credits', countText(credits), 'green')
      readings.set('earned', countText(earned))
      readings.set('spent', countText(spent))
      readings.set('ships', count(working.length - stations.length, game.shipsPerTeam))
      readings.set('stations', count(stations.length, game.stationsPerTeam))
      readings.set('jobs', String(working.reduce((sum, { jobs }) => sum + jobs.length, 0)))
    },
  }
}
