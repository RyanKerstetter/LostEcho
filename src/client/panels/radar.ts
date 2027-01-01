import type { Contact } from '../../sim/computer/contact.ts'
import { headingOf } from '../../sim/math/quat.ts'
import { distance, length, sub, type Vec3, vec3 } from '../../sim/math/vec3.ts'
import { SETTINGS } from '../../sim/settings.ts'
import { componentsOf } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import { drawMap, type Layers, pickSpot, type Spot } from '../radar/drawMap.ts'
import { createMapView, MOST_TILT, pan, toWorld, zoom } from '../radar/mapView.ts'
import { besideRock } from '../../sim/systems/steering.ts'
import { besideStation } from '../stations.ts'
import { findTarget } from '../targeting.ts'
import { createCanvas } from '../ui/canvas.ts'
import { createChecklist, createMeasured, createReadings } from '../ui/checklist.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { compassText, distanceText, errorText, heightText, roughAreaText, speedText } from '../ui/format.ts'
import { EVIDENCE, nameOf, rockSizeOf } from '../ui/signals.ts'
import { createLockKey } from './orderKeys.ts'
import type { Panel } from './panel.ts'
import { createRockDetails, nameOfRock } from './rockDetails.ts'

/** A hand is never quite still while it clicks. */
const CLICK_WITHIN_PX = 7
/** The raise and lower keys move the waypoint by this much. */
const HEIGHT_STEP_M = 500
/** Send a waypoint that is being dragged this often at most. */
const SEND_EVERY_MS = 100
/** How much of the open belt is on the map at first. */
const OPEN_MAP_M = 400_000
/** Rocks can be left off the map if they are less far across than one of these. */
const LEAST_ROCKS_M = [0, 50, 100, 200, 500, 1000, 2000]
/** A speed that is known no better than this isn't worth showing. */
const SPEED_KNOWN_MPS = 60

/** The map of everything the team knows, the radar switch, and a box with the details of whatever is picked. */
export function createRadarPanel(game: Game): Panel {
  const canvas = createCanvas('map')
  const view = createMapView()
  const isBattle = game.mode === 'battle'
  // In a battle, your own side starts at the bottom of the map, whichever team you are.
  const usualTurn = () => (isBattle && game.team !== 0 ? Math.PI : 0)
  view.turn = usualTurn()
  const layers: Layers = { echo: true, radio: true, infrared: true, rocks: true, leastM: 0 }
  let fitted = false
  let following = !isBattle
  let placing = false
  let spots: Spot[] = []

  const transmit = key(
    'RADAR OFF',
    () => {
      const on = componentsOf(game.piloted, 'radar').some((radar) => radar.state.transmitting)
      game.order({ type: 'radar', on: !on })
    },
    { class: 'wide' },
  )

  const isBroadcasting = () => componentsOf(game.piloted, 'radar').some((radar) => radar.state.broadcasting)
  const broadcast = key('BROADCAST', () => game.order({ type: 'broadcast', on: !isBroadcasting() }))

  const setWaypoint = (position: Vec3 | null) => game.order({ type: 'waypoint', position })
  const place = key('SET WPT', () => {
    placing = !placing
    refresh()
  })
  const height = h('output')
  const raise = (by: number) => () => {
    const { waypoint } = game.piloted.nav
    if (waypoint) setWaypoint({ ...waypoint, y: Math.round((waypoint.y + by) / HEIGHT_STEP_M) * HEIGHT_STEP_M })
  }
  const lower = key('\u2212', raise(-HEIGHT_STEP_M))
  const higher = key('+', raise(HEIGHT_STEP_M))
  const clear = key('CLEAR', () => setWaypoint(null))

  const least = h('output')
  const leastBy = (steps: number) => () => {
    layers.leastM = LEAST_ROCKS_M[LEAST_ROCKS_M.indexOf(layers.leastM) + steps]
    refresh()
  }
  const smaller = key('\u2212', leastBy(-1))
  const larger = key('+', leastBy(1))

  const layerKey = (layer: Exclude<keyof Layers, 'leastM'>, text: string, color: ColorName) => {
    const item = key(
      text,
      () => {
        layers[layer] = !layers[layer]
        item.set({ lit: layers[layer] })
      },
      { color },
    )
    item.set({ lit: true })
    return item.element
  }
  const follow = key('FOLLOW', () => {
    following = !following
    refresh()
  })
  const flat = key('FLAT', () => {
    view.tilt = 0
    view.turn = usualTurn()
  })

  const contactBox = createContactBox(game, () => refresh(), setWaypoint)
  const rockBox = createRockBox(game, () => refresh())

  const element = h(
    'div',
    { class: 'radar' },
    h('div', { class: 'map-box' }, canvas.element, contactBox.element, rockBox.element),
    h(
      'div',
      { class: 'keys' },
      h('div', { class: 'group' }, transmit.element, !isBattle && broadcast.element),
      h('div', { class: 'group' }, place.element, lower.element, height, higher.element, clear.element),
      h(
        'div',
        { class: 'group' },
        layerKey('echo', 'ECHO', 'white'),
        layerKey('radio', 'SIGNAL', 'yellow'),
        layerKey('infrared', 'HEAT', 'red'),
        layerKey('rocks', 'ROCK', 'blue'),
      ),
      h('div', { class: 'group' }, h('span', { text: 'SIZE' }), smaller.element, least, larger.element),
      h('div', { class: 'group' }, follow.element, flat.element),
    ),
  )

  const click = (x: number, y: number) => {
    const spot = pickSpot(spots, { x, y })
    if (placing) {
      const rock = spot?.rockId === undefined ? undefined : game.rocks.get(spot.rockId)
      if (rock) setWaypoint(besideRock(rock, game.piloted.position))
      else setWaypoint(spot?.position ?? toWorld(view, { x, y }, game.piloted.position.y))
      placing = false
    } else if (spot?.shipNumber) {
      game.pilot(spot.shipNumber)
    } else {
      game.selectedContact = spot?.contactId ?? null
      game.selectedRock = spot?.rockId ?? null
      if (spot?.stationKey) game.selectedStation = spot.stationKey
    }
    refresh()
  }

  const pointOf = ({ offsetX, offsetY }: MouseEvent) => ({ x: offsetX, y: offsetY })
  const isOnWaypoint = (event: MouseEvent) => pickSpot(spots, pointOf(event), true)?.isWaypoint === true
  /** What the mouse is doing with its button held down. */
  let drag: {
    does: 'pan' | 'tilt' | 'waypoint'
    x: number
    y: number
    fromX: number
    fromY: number
    /** Until the mouse has gone some way, it may still turn out to be a click. */
    isClick: boolean
  } | null = null
  let sentAt = 0
  const moveWaypoint = (event: PointerEvent, last: boolean) => {
    const { waypoint } = game.piloted.nav
    if (!waypoint) return
    const { left, top } = canvas.element.getBoundingClientRect()
    const position = toWorld(view, { x: event.clientX - left, y: event.clientY - top }, waypoint.y)
    // Draw it there at once, without waiting for the server.
    game.piloted.nav.waypoint = position
    if (!last && performance.now() - sentAt < SEND_EVERY_MS) return
    sentAt = performance.now()
    setWaypoint(position)
  }
  canvas.element.addEventListener('contextmenu', (event) => event.preventDefault())
  canvas.element.addEventListener('dblclick', (event) => {
    const contactId = pickSpot(spots, pointOf(event))?.contactId
    if (contactId) game.order({ type: 'target', contactId })
  })
  canvas.element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 2) return
    canvas.element.setPointerCapture(event.pointerId)
    const onWaypoint = !placing && isOnWaypoint(event)
    const does = event.button === 2 ? 'tilt' : onWaypoint ? 'waypoint' : 'pan'
    const [x, y] = [event.clientX, event.clientY]
    drag = { does, x, y, fromX: x, fromY: y, isClick: true }
  })
  canvas.element.addEventListener('pointermove', (event) => {
    if (!drag) {
      canvas.element.classList.toggle('movable', isOnWaypoint(event))
      return
    }
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y]
    if (Math.hypot(event.clientX - drag.fromX, event.clientY - drag.fromY) >= CLICK_WITHIN_PX) drag.isClick = false
    if (drag.isClick) return
    drag.x = event.clientX
    drag.y = event.clientY
    if (drag.does === 'waypoint') moveWaypoint(event, false)
    else if (drag.does === 'pan') {
      if (following) {
        following = false
        refresh()
      }
      pan(view, dx, dy)
    } else {
      view.turn -= dx * 0.008
      view.tilt = Math.max(0, Math.min(MOST_TILT, view.tilt - dy * 0.008))
    }
  })
  canvas.element.addEventListener('pointerup', (event) => {
    if (drag && drag.does !== 'tilt') {
      if (drag.isClick) click(event.offsetX, event.offsetY)
      else if (drag.does === 'waypoint') moveWaypoint(event, true)
    }
    drag = null
  })
  canvas.element.addEventListener('pointercancel', () => (drag = null))
  canvas.element.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault()
      zoom(view, Math.exp(Math.max(-200, Math.min(200, event.deltaY)) * 0.0016), { x: event.offsetX, y: event.offsetY })
    },
    { passive: false },
  )

  const refresh = () => {
    const ship = game.piloted
    const radars = componentsOf(ship, 'radar')
    const on = radars.some((radar) => radar.state.transmitting)
    const broken = radars.every((radar) => radar.integrity <= 0)
    transmit.set({
      text: broken ? 'RADAR DESTROYED' : on ? 'RADAR ON' : 'RADAR OFF',
      lit: on,
      disabled: broken || ship.destroyed,
      color: on ? 'yellow' : 'cyan',
    })
    const speaks = isBroadcasting()
    broadcast.set({ lit: speaks, disabled: broken || ship.destroyed, color: speaks ? 'yellow' : 'cyan' })
    const { waypoint } = ship.nav
    place.set({ lit: placing, text: placing ? 'CLICK MAP' : 'SET WPT', disabled: ship.destroyed })
    for (const item of [lower, higher, clear]) item.set({ disabled: !waypoint || ship.destroyed })
    setText(height, waypoint ? heightText(waypoint.y) : '--')
    setText(least, layers.leastM === 0 ? 'ALL' : `> ${distanceText(layers.leastM)}`)
    smaller.set({ disabled: layers.leastM === LEAST_ROCKS_M[0] })
    larger.set({ disabled: layers.leastM === LEAST_ROCKS_M[LEAST_ROCKS_M.length - 1] })
    follow.set({ lit: following })
    canvas.element.classList.toggle('placing', placing)
    contactBox.update()
    rockBox.update()
  }

  return {
    element,
    update: refresh,
    draw() {
      const drawing = canvas.begin()
      if (!drawing) return
      view.width = drawing.width
      view.height = drawing.height
      if (!fitted) {
        const shownM = isBattle ? 2 * SETTINGS.battleRadiusM + 12_000 : OPEN_MAP_M
        view.metresPerPixel = shownM / Math.min(view.width, view.height)
        view.centre = vec3(0, 0, 0)
        fitted = true
      }
      if (following) view.centre = game.poseOf(game.piloted).position
      spots = drawMap(drawing, view, game, layers, findTarget(game))
    },
    dispose: () => canvas.dispose(),
  }
}

type SetWaypoint = (position: Vec3) => void

/** A box over the map, with a name, a key that closes it, and whatever it is about. */
function createBox(close: () => void) {
  const name = h('strong')
  const note = h('span')
  const header = h('header', {}, name, note, key('\u00d7', close).element)
  return { name, note, header }
}

/** What is known about the signal that was picked: a checklist of what gave it away, and a few numbers. */
function createContactBox(game: Game, refresh: () => void, setWaypoint: SetWaypoint) {
  const { name, note, header } = createBox(() => {
    game.selectedContact = null
    refresh()
  })
  const checklist = createChecklist(EVIDENCE.map(([, text]) => text))
  const readings = createReadings({ range: 'RANGE', place: 'POSITION', height: 'HEIGHT', direction: 'DIRECTION' })
  const measured = createMeasured({ size: 'SIZE', echo: 'ECHO', speed: 'SPEED' })
  const target = key('TARGET', () => {
    const isTarget = game.piloted.targetId === game.selectedContact
    game.order({ type: 'target', contactId: isTarget ? null : game.selectedContact })
  })
  const lock = createLockKey(game)
  const goThere = key('SET WPT', () => {
    const contact = selected()
    const position = contact?.fix?.position
    if (!position) return
    const station = contact.bulletinId === null ? undefined : game.bulletins.get(contact.bulletinId)
    setWaypoint(station ? besideStation(station, game.piloted.position) : position)
  })
  const element = h(
    'aside',
    { class: 'details' },
    header,
    checklist.element,
    readings.element,
    measured.element,
    h('div', { class: 'group' }, target.element, lock.element, goThere.element),
  )
  const selected = (): Contact | undefined =>
    game.selectedContact === null ? undefined : game.contacts.get(game.selectedContact)
  return {
    element,
    update() {
      const contact = selected()
      element.hidden = !contact
      if (!contact) return
      const ship = game.piloted
      const { fix, guess, wrecked, lost, evidence } = contact
      const kind = wrecked ? 'WRECK' : lost ? 'LOST' : 'SHIP'
      const title = contact.station ? 'STATION' : guess === 'ship' ? kind : ''
      setText(name, `${nameOf(contact)} ${title}`.trim())
      setColor(name, wrecked ? 'grey' : guess === 'rock' ? 'blue' : 'white')
      const age = Math.max(0, Math.round(game.time - contact.lastSeen))
      // Rocks stay where they are, so it doesn't matter when they were last heard of.
      setText(note, age > 1 && guess !== 'rock' ? `${age} S AGO` : '')
      checklist.set(EVIDENCE.map(([item]) => evidence[item]))

      const seen = game.seen.get(contact.id)
      const known = game.motionOf(contact)
      const position = seen?.position ?? known?.position
      const towards = position
        ? sub(position, ship.position)
        : contact.bearings.find((bearing) => bearing.ship === ship.number)?.direction
      const compass = towards && headingOf(towards)
      readings.set('direction', compass ? compassText(compass) : '--')
      readings.set('range', position ? distanceText(distance(position, ship.position)) : '--')
      readings.set('height', position ? heightText(position.y) : '--')
      const course = seen?.velocity ?? (fix && fix.velocityErrorMps < SPEED_KNOWN_MPS ? known?.velocity : null)
      const speed = course && (evidence.moved || seen) ? speedText(length(course)) : course ? '0 M/S' : null
      measured.set('speed', speed, fix && speedText(fix.velocityErrorMps))
      readings.set('place', fix ? errorText(distanceText(fix.errorM)) : '--')
      const { crossSectionM2, crossSectionErrorM2 } = contact
      measured.set(
        'echo',
        crossSectionM2 === null ? null : roughAreaText(crossSectionM2),
        crossSectionErrorM2 === null ? null : roughAreaText(crossSectionErrorM2),
      )
      const size = rockSizeOf(contact)
      measured.show('size', size !== null)
      if (size) measured.set('size', distanceText(size.acrossM), distanceText(size.errorM))

      const isTarget = ship.targetId === contact.id
      target.set({ lit: isTarget, disabled: ship.destroyed || (wrecked && !isTarget) })
      lock.element.hidden = !isTarget
      lock.update(findTarget(game))
      goThere.set({ disabled: !fix || ship.destroyed })
    },
  }
}

/** What is known about the rock that was picked. */
function createRockBox(game: Game, refresh: () => void) {
  const { name, header } = createBox(() => {
    game.selectedRock = null
    refresh()
  })
  setColor(name, 'blue')
  const details = createRockDetails(game)
  const element = h('aside', { class: 'details' }, header, details.element)
  return {
    element,
    update() {
      const rock = game.selectedRock === null ? undefined : game.rocks.get(game.selectedRock)
      element.hidden = !rock
      if (!rock) return
      setText(name, nameOfRock(game, rock))
      details.update(rock)
    },
  }
}
