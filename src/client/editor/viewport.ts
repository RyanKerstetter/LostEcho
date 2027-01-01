import type { Vec3 } from '../../sim/math/vec3.ts'
import { type Box, type Side, sideAlong, SIDES } from '../../sim/ships/tiles.ts'
import { createCanvas, type Drawing } from '../ui/canvas.ts'
import { COLORS } from '../ui/colors.ts'
import { h } from '../ui/dom.ts'
import { withRoom } from '../ui/labels.ts'
import { createEditorScene } from './editorScene.ts'
import { type Pointer, stepsTo, type Tools } from './gestures.ts'
import {
  axisInView,
  frame,
  halfHeight,
  lookFrom,
  type Orbit,
  orbit,
  pan,
  poseOf,
  project,
  rayAt,
  type ScreenPoint,
  STARTING_ORBIT,
  zoom,
} from './orbit.ts'
import type { Picture } from './picture.ts'

/** Moving the pointer less than this is a click, and not a drag. */
const CLICK_PX = 4
const RADIANS_PER_PIXEL = 0.008
const PIXELS_PER_NOTCH = 40
/** A fast stroke is followed in steps of this. */
const STROKE_PX = 5
const KEY_TURN = Math.PI / 12
/** How quickly the view gets round to something. */
const TURNS_IN_S = 0.07

/** The keys on the number pad of other 3D programs. With Shift you look from the other side, as Ctrl is taken by the browser. */
const VIEW_KEYS: Record<string, [Side, Side]> = {
  1: ['front', 'back'],
  3: ['right', 'left'],
  7: ['top', 'bottom'],
}

/** The little axes in the corner. Each end can be pressed to look from there. */
const COMPASS = { size: 30, edge: 48, ball: 8 }
const COMPASS_AXES: { side: Side; name: string; color: string }[] = [
  { side: 'right', name: 'X', color: '#ff4a5e' },
  { side: 'left', name: '', color: '#ff4a5e' },
  { side: 'front', name: 'Y', color: '#8fd318' },
  { side: 'back', name: '', color: '#8fd318' },
  { side: 'top', name: 'Z', color: '#3d95ff' },
  { side: 'bottom', name: '', color: '#3d95ff' },
]

interface Options {
  tools(): Tools
  picture(): Picture
  /** Something that is different whenever the picture may be. */
  state(): string
  /** The space that the whole ship takes up. */
  bounds(): Box
  /** The right button was clicked while there was nothing to take back. */
  onMenu(x: number, y: number): void
}

export type Viewport = ReturnType<typeof createViewport>

/** The picture of the ship, with the mouse and the camera. */
export function createViewport({ tools, picture, state, bounds, onMenu }: Options) {
  const scene = createEditorScene()
  const overlay = createCanvas('overlay')
  const element = h('div', { class: 'viewport' }, scene.canvas, overlay.element)

  let view: Orbit = frame(STARTING_ORBIT, bounds())
  /** Where the view is going, if it is on its way somewhere. */
  let goal: Orbit | null = null
  let lastDraw = performance.now()
  /** What is on the screen now, and what the ship looked like then. */
  let shown = ''
  let pictured = ''
  let latest: Picture = picture()

  /** The last place of the pointer, for when the ship moves under it, and the last one that the tools know of. */
  let last: PointerEvent | null = null
  let told = { x: 0, y: 0 }
  let isWaiting = false
  let turning: { button: number; x: number; y: number; isMoved: boolean; how: 'orbit' | 'pan' | 'zoom' } | null = null
  let press: { event: PointerEvent; pointer: Pointer; isDecided: boolean } | null = null
  let band: { from: ScreenPoint; to: ScreenPoint } | null = null

  const aspect = () => element.clientWidth / Math.max(1, element.clientHeight)
  const toScreen = ({ clientX, clientY }: { clientX: number; clientY: number }): ScreenPoint => {
    const box = element.getBoundingClientRect()
    return { x: ((clientX - box.left) / box.width) * 2 - 1, y: 1 - ((clientY - box.top) / box.height) * 2 }
  }
  const pointerFrom = (event: MouseEvent, { x, y } = { x: event.clientX, y: event.clientY }): Pointer => {
    const at = toScreen({ clientX: x, clientY: y })
    return {
      ray: rayAt(view, at, aspect()),
      height: at.y * view.distance * halfHeight(aspect()),
      view: axisInView(view),
      shift: event.shiftKey,
      ctrl: event.ctrlKey || event.metaKey,
    }
  }
  const catchUp = () => {
    if (isWaiting && last) {
      const now = { x: last.clientX, y: last.clientY }
      for (const at of tools().isStroking ? stepsTo(told, now, STROKE_PX) : [now]) tools().move(pointerFrom(last, at))
      told = now
    }
    isWaiting = false
  }
  const look = (next: Orbit) => {
    view = next
    goal = null
    isWaiting = last !== null
  }

  element.addEventListener('contextmenu', (event) => event.preventDefault())
  // The middle button would start to scroll the page.
  element.addEventListener('mousedown', (event) => event.button === 1 && event.preventDefault())
  element.addEventListener('pointerdown', (event) => {
    if (turning || press) return
    element.setPointerCapture(event.pointerId)
    last = event
    if (event.button !== 0 || event.altKey) {
      const how = event.shiftKey ? 'pan' : event.ctrlKey ? 'zoom' : 'orbit'
      turning = { button: event.button, x: event.clientX, y: event.clientY, isMoved: false, how }
      return
    }
    const side = compassAt(event)
    if (side) {
      goal = lookFrom(view, side)
      return
    }
    const pointer = pointerFrom(event)
    press = { event, pointer, isDecided: !tools().isSelecting }
    told = { x: event.clientX, y: event.clientY }
    tools().down(pointer)
  })
  element.addEventListener('pointermove', (event) => {
    last = event
    if (turning) {
      const [dx, dy] = [event.clientX - turning.x, event.clientY - turning.y]
      if (!turning.isMoved && Math.hypot(dx, dy) < CLICK_PX) return
      const { clientWidth, clientHeight } = element
      Object.assign(turning, { x: event.clientX, y: event.clientY, isMoved: true })
      if (turning.how === 'orbit') look(orbit(view, dx * RADIANS_PER_PIXEL, dy * RADIANS_PER_PIXEL))
      else if (turning.how === 'pan')
        look(pan(view, { x: (2 * dx) / clientWidth, y: (-2 * dy) / clientHeight }, aspect()))
      else look(zoom(view, dy / PIXELS_PER_NOTCH))
      return
    }
    isWaiting = true
    if (press && !press.isDecided) {
      const { event: start, pointer } = press
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < CLICK_PX) return
      press.isDecided = true
      if (!tools().grab(pointer)) band = { from: toScreen(start), to: toScreen(event) }
    }
    if (band) band.to = toScreen(event)
  })
  const release = (event: PointerEvent) => {
    last = event
    if (turning) {
      const { button, isMoved } = turning
      turning = null
      if (button !== 2 || isMoved) return
      // A click with the right button takes back whatever is being done.
      if (tools().isSelecting) onMenu(event.clientX, event.clientY)
      else tools().cancel()
      return
    }
    if (!press) return
    press = null
    if (band) {
      select(band, event.shiftKey)
      band = null
      return
    }
    catchUp()
    tools().up(pointerFrom(event))
  }
  element.addEventListener('pointerup', release)
  element.addEventListener('pointercancel', () => {
    turning = press = band = null
    tools().cancel()
  })
  element.addEventListener('pointerleave', () => {
    if (turning || press) return
    last = null
    isWaiting = false
    tools().leave()
  })
  element.addEventListener('dblclick', (event) => {
    if (event.button === 0 && !event.altKey && !compassAt(event)) tools().doubleClick(pointerFrom(event))
  })
  element.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault()
      look(zoom(goal ?? view, Math.sign(event.deltaY)))
    },
    { passive: false },
  )

  const select = ({ from, to }: NonNullable<typeof band>, isMore: boolean) => {
    const [left, right] = [Math.min(from.x, to.x), Math.max(from.x, to.x)]
    const [low, high] = [Math.min(from.y, to.y), Math.max(from.y, to.y)]
    const ratio = aspect()
    const { axis, up } = axisInView(view)
    tools().selectWithin({
      facing: sideAlong(axis, up),
      isMore,
      has(point) {
        const { x, y, depth } = project(view, point, ratio)
        return x >= left && x <= right && y >= low && y <= high && (view.flat || depth > 0)
      },
      rayTo: (point) => rayAt(view, project(view, point, ratio), ratio),
    })
  }

  /** The ends of the little axes, those that are further away first. */
  const compass = () => {
    const { right, up, forward } = poseOf(view)
    return COMPASS_AXES.map((axis) => {
      const [x, y, z] = SIDES[axis.side]
      const along = (way: Vec3) => x * way.x + y * way.y + z * way.z
      return {
        ...axis,
        x: element.clientWidth - COMPASS.edge + along(right) * COMPASS.size,
        y: COMPASS.edge - along(up) * COMPASS.size,
        depth: along(forward),
      }
    }).sort((a, b) => b.depth - a.depth)
  }
  const compassAt = ({ clientX, clientY }: { clientX: number; clientY: number }): Side | null => {
    const box = element.getBoundingClientRect()
    const [x, y] = [clientX - box.left, clientY - box.top]
    return compass().findLast((end) => Math.hypot(end.x - x, end.y - y) <= COMPASS.ball + 1)?.side ?? null
  }

  const drawCompass = ({ ctx }: Drawing) => {
    const [cx, cy] = [element.clientWidth - COMPASS.edge, COMPASS.edge]
    ctx.textAlign = 'center'
    for (const { x, y, name, color, depth } of compass()) {
      ctx.globalAlpha = depth > 0.1 ? 0.45 : 1
      ctx.strokeStyle = ctx.fillStyle = color
      ctx.beginPath()
      if (name) {
        ctx.moveTo(cx, cy)
        ctx.lineTo(x, y)
        ctx.stroke()
        ctx.beginPath()
      }
      ctx.arc(x, y, name ? COMPASS.ball : COMPASS.ball - 3, 0, 2 * Math.PI)
      if (name) ctx.fill()
      else ctx.stroke()
      ctx.fillStyle = COLORS.black
      if (name) ctx.fillText(name, x, y + 1)
    }
    ctx.globalAlpha = 1
  }

  const drawTexts = ({ ctx, width, height, textSize }: Drawing) => {
    const names = latest.texts
      .map((name) => {
        const { x, y, depth } = project(view, name.at, width / height)
        const middle = { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height }
        return { ...name, ...middle, depth, width: ctx.measureText(name.text).width }
      })
      .filter(({ depth }) => view.flat || depth > 0)
      .sort((a, b) => Number(b.first ?? false) - Number(a.first ?? false) || a.depth - b.depth)
    ctx.textAlign = 'center'
    ctx.lineWidth = 4
    ctx.lineJoin = 'round'
    ctx.strokeStyle = 'rgb(0 0 0 / 65%)'
    for (const { text, x, y, color } of withRoom(names, textSize * 1.25)) {
      ctx.strokeText(text, x, y)
      ctx.fillStyle = COLORS[color]
      ctx.fillText(text, x, y)
    }
    ctx.lineWidth = 1
  }

  const drawBand = ({ ctx, width, height }: Drawing) => {
    if (!band) return
    const [x1, y1] = [((band.from.x + 1) / 2) * width, ((1 - band.from.y) / 2) * height]
    const [x2, y2] = [((band.to.x + 1) / 2) * width, ((1 - band.to.y) / 2) * height]
    ctx.strokeStyle = COLORS.white
    ctx.setLineDash([4, 3])
    ctx.strokeRect(
      Math.round(Math.min(x1, x2)) + 0.5,
      Math.round(Math.min(y1, y2)) + 0.5,
      Math.abs(x2 - x1),
      Math.abs(y2 - y1),
    )
    ctx.setLineDash([])
  }

  /** Brings the view a little closer to where it is going. */
  const travel = (dt: number) => {
    if (!goal) return
    const share = 1 - Math.exp(-dt / TURNS_IN_S)
    const mix = (a: number, b: number) => a + (b - a) * share
    const turn = Math.atan2(Math.sin(goal.yaw - view.yaw), Math.cos(goal.yaw - view.yaw))
    const next: Orbit = {
      ...goal,
      centre: {
        x: mix(view.centre.x, goal.centre.x),
        y: mix(view.centre.y, goal.centre.y),
        z: mix(view.centre.z, goal.centre.z),
      },
      yaw: view.yaw + turn * share,
      pitch: mix(view.pitch, goal.pitch),
      distance: mix(view.distance, goal.distance),
      // Without perspective there would be a jump if it began before it is there.
      flat: goal.flat && view.flat,
    }
    const isThere =
      Math.abs(turn) + Math.abs(goal.pitch - view.pitch) < 0.002 && Math.abs(goal.distance - view.distance) < 0.01
    if (isThere) look(goal)
    else view = next
    isWaiting = last !== null
  }

  return {
    element,

    /** Draws it again, but only if there is something new to see. */
    draw(): void {
      const now = performance.now()
      travel(Math.min(0.1, (now - lastDraw) / 1000))
      lastDraw = now
      catchUp()
      const { yaw, pitch, distance, flat, centre } = view
      const wanted = state()
      const { width, height } = overlay.size()
      const seen = [yaw, pitch, distance, flat, centre.x, centre.y, centre.z, width, height]
      const all = [wanted, ...seen, band && [band.to.x, band.to.y]].join(' ')
      if (all === shown) return
      const drawing = overlay.begin()
      if (!drawing) return
      if (wanted !== pictured) {
        latest = picture()
        scene.show(latest)
        pictured = wanted
      }
      shown = all
      scene.render(view, drawing.width, drawing.height)
      drawTexts(drawing)
      drawBand(drawing)
      drawCompass(drawing)
    },

    /** Tells the tools about keys that were pressed or let go of while the pointer stood still. */
    refresh({ shiftKey, ctrlKey }: KeyboardEvent): void {
      if (last && !turning) tools().move({ ...pointerFrom(last), shift: shiftKey, ctrl: ctrlKey })
    },

    /** The keys that move the camera. Returns whether this was one of them. */
    key(key: string, isOther: boolean): boolean {
      const from = goal ?? view
      const { selectedBox } = tools()
      if (VIEW_KEYS[key]) goal = lookFrom(from, VIEW_KEYS[key][isOther ? 1 : 0])
      else if (key === '5') look({ ...view, flat: !view.flat })
      else if (key === '4' || key === '6') look(orbit(view, key === '4' ? KEY_TURN : -KEY_TURN, 0))
      else if (key === '8' || key === '2') look(orbit(view, 0, key === '8' ? KEY_TURN : -KEY_TURN))
      else if (key === '9') goal = { ...from, yaw: from.yaw + Math.PI, pitch: -from.pitch }
      else if (key === '+') look(zoom(view, -2))
      else if (key === '-') look(zoom(view, 2))
      else if (key === 'Home' || (key === '.' && !selectedBox)) goal = frame(from, bounds())
      else if (key === '.' && selectedBox) goal = frame(from, selectedBox)
      else return false
      return true
    },

    /** Shows the whole ship. */
    frameAll: () => (goal = frame(goal ?? view, bounds())),

    /** Where the pointer is on the page, for a menu to open there. */
    get place(): { x: number; y: number } | null {
      return last && { x: last.clientX, y: last.clientY }
    },

    dispose(): void {
      overlay.dispose()
      scene.dispose()
    },
  }
}
