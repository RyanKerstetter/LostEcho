import { FORWARD, type Quat, rotate } from '../../sim/math/quat.ts'
import { length } from '../../sim/math/vec3.ts'
import { G0 } from '../../sim/physics.ts'
import { componentsOf, isStation, type Pointing } from '../../sim/ship.ts'
import { drawHud } from '../flight/hud.ts'
import { findMessages, type Message } from '../flight/messages.ts'
import { createFlightScene } from '../flight/scene.ts'
import { createView, turnWithView } from '../flight/view.ts'
import type { Game } from '../game.ts'
import { findTarget } from '../targeting.ts'
import { createCanvas } from '../ui/canvas.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { speedText } from '../ui/format.ts'
import { fuelOf } from '../ui/fuel.ts'
import { AUTOPILOT_TEXT, PHASE_TEXT } from './autopilot.ts'
import type { Panel } from './panel.ts'
import { createScore } from './score.ts'

/** How far the ship turns with the mouse, and how much faster the view does when it turns alone. */
const RADIANS_PER_PIXEL = 0.0026
const LOOKS_FASTER = 1.6
/** Send the pointing order this often at most while dragging. */
const SEND_EVERY_MS = 50

/** Narrower than this, even a panel that has grown shows only what a small one does. */
const ROOMY_PX = 620

const FACING_TEXT: Record<Pointing, string> = {
  manual: 'HOLD',
  prograde: 'FORWARD',
  retrograde: 'BACKWARD',
  waypoint: 'WAYPOINT',
  target: 'TARGET',
  rock: 'ROCK',
  sun: 'SUN',
}
/** The view outside. Left drag looks around, and right drag turns the ship along with the view. */
export function createFlightPanel(game: Game): Panel {
  const scene = createFlightScene(game)
  const overlay = createCanvas('overlay')
  const view = createView()
  /** The ship the view was last put behind. */
  let shownId: number | null = null
  const lookAhead = () => view.lookAt(rotate(game.poseOf(game.piloted).orientation, FORWARD))

  const modes = {
    thrust: h('output'),
    deltaV: h('output'),
    facing: h('output'),
    autopilot: h('output'),
  }
  const cell = (title: string, value: HTMLElement) => h('div', {}, h('span', { text: title }), value)
  const flying = [cell('THRUST', modes.thrust), cell('ΔV', modes.deltaV), cell('AUTOPILOT', modes.autopilot)]
  const modeBoxes = h('div', { class: 'modes' }, flying[0], flying[1], cell('FACING', modes.facing), flying[2])
  const score = createScore(game)
  const messages = h('ol', { class: 'messages' })
  const outside = h('div', { class: 'outside' }, scene.canvas, overlay.element, modeBoxes, messages)

  const facingKey = (mode: Pointing) => key(FACING_TEXT[mode], () => game.order({ type: 'pointing', mode }))
  const facing = {
    manual: facingKey('manual'),
    prograde: facingKey('prograde'),
    retrograde: facingKey('retrograde'),
    waypoint: facingKey('waypoint'),
    target: facingKey('target'),
    rock: facingKey('rock'),
    sun: facingKey('sun'),
  }
  const lookAtTarget = key('TARGET', () => (game.lookAt = findTarget(game)?.direction ?? null))
  const element = h(
    'div',
    { class: 'flight' },
    score.element,
    outside,
    h(
      'div',
      { class: 'keys' },
      h('div', { class: 'group' }, h('span', { text: 'NOSE' }), ...Object.values(facing).map((item) => item.element)),
      h('div', { class: 'group' }, h('span', { text: 'LOOK' }), key('AHEAD', lookAhead).element, lookAtTarget.element),
    ),
  )

  // While the player is turning the ship, show where they asked it to point straight away, without waiting for the server.
  let commanded: { shipId: number; orientation: Quat; until: number } | null = null
  let sentAt = 0
  let unsent = false
  const commandedNow = (): Quat =>
    commanded && commanded.shipId === game.piloted.id && performance.now() < commanded.until
      ? commanded.orientation
      : game.piloted.nav.targetOrientation
  const turnTo = (orientation: Quat) => {
    if (game.piloted.destroyed) return
    commanded = { shipId: game.piloted.id, orientation, until: performance.now() + 500 }
    unsent = true
    sendTurn()
  }
  const sendTurn = () => {
    if (!unsent || !commanded || performance.now() - sentAt < SEND_EVERY_MS) return
    sentAt = performance.now()
    unsent = false
    if (commanded.shipId === game.piloted.id) game.order({ type: 'attitude', orientation: commanded.orientation })
  }

  let drag: { button: number; x: number; y: number } | null = null
  outside.addEventListener('contextmenu', (event) => event.preventDefault())
  outside.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 2) return
    outside.setPointerCapture(event.pointerId)
    drag = { button: event.button, x: event.clientX, y: event.clientY }
  })
  outside.addEventListener('pointermove', (event) => {
    if (!drag) return
    const dx = (event.clientX - drag.x) * RADIANS_PER_PIXEL
    const dy = (event.clientY - drag.y) * RADIANS_PER_PIXEL
    drag.x = event.clientX
    drag.y = event.clientY
    if (drag.button === 0) view.drag(dx * LOOKS_FASTER, dy * LOOKS_FASTER)
    else turnTo(turnWithView(view, commandedNow(), dx, dy))
  })
  const endDrag = () => (drag = null)
  outside.addEventListener('pointerup', endDrag)
  outside.addEventListener('pointercancel', endDrag)
  outside.addEventListener('dblclick', lookAhead)

  let grown = false
  let lastDraw = performance.now()
  return {
    element,

    resize(isGrown) {
      grown = isGrown
    },

    update() {
      const ship = game.piloted
      const { nav } = ship
      const target = findTarget(game)
      setText(modes.thrust, `${(length(ship.acceleration) / G0).toFixed(1)} G`)
      setColor(modes.thrust, length(ship.acceleration) > 0 ? 'green' : 'white')
      const { deltaVMps } = fuelOf(ship)
      setText(modes.deltaV, speedText(deltaVMps))
      setColor(modes.deltaV, deltaVMps < length(ship.velocity) ? 'red' : 'white')
      setText(modes.facing, nav.autopilot === 'off' ? FACING_TEXT[nav.pointing] : 'AUTO')
      setText(modes.autopilot, `${AUTOPILOT_TEXT[nav.autopilot]} ${PHASE_TEXT[nav.phase]}`.trim())
      setColor(modes.autopilot, nav.autopilot === 'off' ? 'white' : 'green')
      setColor(modes.facing, 'green')
      const needed = { waypoint: nav.waypoint, target: target?.direction, rock: ship.mining }
      for (const [mode, item] of Object.entries(facing)) {
        const possible = mode in needed ? needed[mode as keyof typeof needed] : true
        item.set({
          lit: nav.autopilot === 'off' && nav.pointing === mode,
          disabled: ship.destroyed || !possible,
        })
      }
      // A station doesn't go anywhere.
      const isFixed = isStation(ship)
      for (const element of flying) element.hidden = isFixed
      facing.prograde.element.hidden = facing.retrograde.element.hidden = isFixed
      facing.rock.element.hidden = componentsOf(ship, 'miningLaser').length === 0
      facing.sun.element.hidden = componentsOf(ship, 'solarPanel').length === 0
      lookAtTarget.set({ disabled: !target?.direction })
      score.update()
      showMessages(messages, findMessages(game))
    },

    draw() {
      const now = performance.now()
      const dt = Math.min(0.1, (now - lastDraw) / 1000)
      lastDraw = now
      sendTurn()
      const { clientWidth: width, clientHeight: height } = outside
      if (width === 0 || height === 0) return
      const small = !grown || width < ROOMY_PX
      modeBoxes.hidden = small
      const pose = game.poseOf(game.piloted)
      const target = findTarget(game)
      if (shownId !== game.piloted.id) {
        shownId = game.piloted.id
        view.lookAhead(pose.orientation)
      }
      if (game.lookAt) view.lookAt(game.lookAt)
      game.lookAt = null
      view.step(dt)
      scene.draw(pose, view.orientation(), target?.direction ?? null, width, height, dt)
      const drawing = overlay.begin()
      const messagesPx = messages.children.length > 0 ? messages.offsetHeight : 0
      if (drawing)
        drawHud(drawing, { game, pose, commanded: commandedNow(), target, camera: scene.camera, small, messagesPx })
    },

    dispose() {
      scene.dispose()
      overlay.dispose()
    },
  }
}

function showMessages(list: HTMLElement, messages: Message[]): void {
  while (list.children.length > messages.length) list.lastChild!.remove()
  while (list.children.length < messages.length) list.append(h('li'))
  messages.forEach(({ color, text }, i) => {
    const item = list.children[i] as HTMLElement
    setText(item, text)
    setColor(item, color)
  })
}
