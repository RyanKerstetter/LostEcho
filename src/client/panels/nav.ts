import type { KnownRock } from '../../sim/computer/chart.ts'
import type { Bulletin } from '../../sim/computer/picture.ts'
import { distance } from '../../sim/math/vec3.ts'
import type { Game } from '../game.ts'
import { rangeTo } from '../mining.ts'
import { besideStation, type KnownStation, stationsKnown } from '../stations.ts'
import { createReadings, createRows } from '../ui/checklist.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { classText, countText, distanceText, heightText, makeupText, placeText } from '../ui/format.ts'
import { createAutopilotKey, hasWaypoint } from './orderKeys.ts'
import { nameOfItem } from './cargo.ts'
import type { Panel } from './panel.ts'
import { createRockDetails, nameOfRock } from './rockDetails.ts'
import { tripText } from './trip.ts'

type Listed = 'saved' | 'near' | 'stations'
const NEAR_WITHIN_M = 200_000
const MOST_LISTED = 60

/** The asteroids that the player saved, or those around the piloted ship. The nearest come first. */
export function listRocks(game: Game, which: 'saved' | 'near'): KnownRock[] {
  const rocks =
    which === 'saved'
      ? [...game.rocks].filter(({ saved }) => saved)
      : game.rocks.near(game.piloted.position, NEAR_WITHIN_M)
  return rocks.sort((a, b) => rangeTo(game, a) - rangeTo(game, b)).slice(0, MOST_LISTED)
}

/** One line of the list. */
interface Listing {
  id: string
  name: string
  color: ColorName
  note: string
  noteColor: ColorName
  /** What it is made of, once that is known. */
  makeup?: string
  rangeM: number
  picked: boolean
  pick(): void
}

/** Finding the way: the waypoint, every asteroid worth going back to, and the stations. */
export function createNavPanel(game: Game): Panel {
  let which: Listed = 'saved'
  const saved = key('SAVED', () => show('saved'))
  const near = key('NEAR', () => show('near'))
  const stations = key('STATIONS', () => show('stations'))
  const show = (wanted: Listed) => {
    which = wanted
    update()
  }
  const waypoint = h('output')
  const go = createAutopilotKey(game, 'go', 'GO TO WPT', hasWaypoint(game))
  const clear = key('CLEAR', () => game.order({ type: 'waypoint', position: null }))

  const list = h('ul', { class: 'list' })
  const showList = createRows(
    list,
    ({ id }: Listing) => id,
    () => {
      let shown: Listing
      const [name, note, range, makeup] = [h('span'), h('small'), h('output'), h('small', { class: 'made-of' })]
      const onclick = () => {
        shown.pick()
        update()
      }
      const button = h('button', { onclick }, name, note, range, makeup)
      button.type = 'button'
      return {
        element: h('li', {}, button),
        update(item: Listing) {
          shown = item
          setText(name, item.name)
          setColor(name, item.color)
          setText(note, item.note)
          setColor(note, item.noteColor)
          setText(range, distanceText(item.rangeM))
          setText(makeup, item.makeup ?? '')
          makeup.hidden = !item.makeup
          button.classList.toggle('picked', item.picked)
        },
      }
    },
  )
  const ofRock = (rock: KnownRock): Listing => ({
    id: rock.id,
    name: nameOfRock(game, rock),
    color: rock.saved ? 'green' : 'blue',
    note: classText(rock.class),
    noteColor: rock.survey ? 'white' : 'grey',
    makeup: rock.survey ? makeupText(rock.survey.mix) : '',
    rangeM: rangeTo(game, rock),
    picked: rock.id === game.selectedRock,
    pick: () => (game.selectedRock = rock.id),
  })
  const ofStation = ({ key: id, name, own, position, bulletin }: KnownStation): Listing => ({
    id,
    name,
    color: own ? 'green' : 'white',
    note: bulletin ? ageText(game, bulletin) : '',
    noteColor: 'grey',
    rangeM: distance(position, game.piloted.position),
    picked: id === game.selectedStation,
    pick: () => (game.selectedStation = id),
  })
  const title = h('strong', { color: 'blue' })
  const details = createRockDetails(game)
  const picked = h('section', {}, title, details.element)
  const station = createStationDetails(game)

  const update = () => {
    const ship = game.piloted
    saved.set({ lit: which === 'saved' })
    near.set({ lit: which === 'near' })
    stations.set({ lit: which === 'stations' })
    const { waypoint: goal } = ship.nav
    setText(waypoint, goal ? tripText(ship, goal) : 'NONE')
    setColor(waypoint, goal ? 'purple' : 'grey')
    go.update(null)
    clear.set({ disabled: !goal || ship.destroyed })

    const known = which === 'stations' ? stationsKnown(game) : []
    showList(which === 'stations' ? known.map(ofStation) : listRocks(game, which).map(ofRock))
    station.update(known.find((one) => one.key === game.selectedStation) ?? null)
    const isRock = which !== 'stations' && game.selectedRock !== null
    const rock = isRock ? game.rocks.get(game.selectedRock!) : undefined
    picked.hidden = !rock
    if (!rock) return
    setText(title, nameOfRock(game, rock))
    details.update(rock)
  }
  return {
    element: h(
      'div',
      { class: 'nav' },
      h('div', { class: 'title' }, h('h3', { text: 'WPT' }), waypoint, go.element, clear.element),
      h(
        'div',
        { class: 'side-list' },
        h('div', { class: 'choices' }, saved.element, near.element, game.mode !== 'battle' && stations.element),
        list,
      ),
      picked,
      station.element,
    ),
    update,
  }
}

/** How old a bulletin is, once it is old enough to matter. */
function ageText(game: Game, { time }: Bulletin): string {
  const age = Math.max(0, game.time - time)
  return age < 15 ? 'NOW' : age < 120 ? `${Math.round(age)} S` : `${Math.round(age / 60)} MIN`
}

interface Price {
  item: string
  name: string
  buysAt: number | null
  sellsAt: number | null
}

/** What is known about a station: where it is, and what it buys and sells. */
function createStationDetails(game: Game) {
  let shown: KnownStation | null = null
  const title = h('strong')
  const readings = createReadings({ range: 'RANGE', height: 'HEIGHT', place: 'POSITION', heard: 'HEARD' })
  const goThere = key('SET WPT', () => {
    if (shown) game.order({ type: 'waypoint', position: besideStation(shown, game.piloted.position) })
  })
  const heads = h('li', { class: 'heads' }, ...['CR / T', 'BUYS', 'SELLS'].map((text) => h('small', { text })))
  const list = h('ul')
  const showPrices = createRows(
    list,
    ({ item }: Price) => item,
    () => {
      const [name, buys, sells] = [h('span'), h('output'), h('output')]
      return {
        element: h('li', {}, name, buys, sells),
        update({ name: text, buysAt, sellsAt }: Price) {
          setText(name, text)
          setText(buys, buysAt === null ? '--' : countText(buysAt))
          setText(sells, sellsAt === null ? '--' : countText(sellsAt))
          for (const [cell, price] of [
            [buys, buysAt],
            [sells, sellsAt],
          ] as const)
            setColor(cell, price === null ? 'grey' : 'white')
        },
      }
    },
  )
  const prices = h('div', { class: 'prices' }, heads, list)
  const element = h('section', {}, title, readings.element, h('div', { class: 'group' }, goThere.element), prices)
  return {
    element,
    update(station: KnownStation | null): void {
      shown = station
      element.hidden = station === null
      if (!station) return
      const { name, own, position, bulletin } = station
      setText(title, name)
      setColor(title, own ? 'green' : 'white')
      readings.set('range', distanceText(distance(position, game.piloted.position)))
      readings.set('height', heightText(position.y))
      readings.set('place', placeText(position))
      readings.set('heard', bulletin ? ageText(game, bulletin) : '--')
      goThere.set({ disabled: game.piloted.destroyed })
      const offers = bulletin?.market?.offers ?? []
      prices.hidden = offers.length === 0
      showPrices(offers.map((offer) => ({ ...offer, name: nameOfItem(offer.item) })))
    },
  }
}
