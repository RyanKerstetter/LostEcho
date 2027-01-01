import type * as THREE from 'three'
import { FORWARD, headingOf, type Quat, rotate, unrotate } from '../../sim/math/quat.ts'
import { length, normalize, scale, sub, type Vec3, vec3 } from '../../sim/math/vec3.ts'
import { componentsOf, isStation } from '../../sim/ship.ts'
import { rockName } from '../../sim/belt.ts'
import type { Game } from '../game.ts'
import { minedRock } from '../mining.ts'
import type { Pose } from '../motion.ts'
import type { Target } from '../targeting.ts'
import { COLORS, fade } from '../ui/colors.ts'
import type { Drawing } from '../ui/canvas.ts'
import { compassText, distanceText, headingText, percentText } from '../ui/format.ts'
import { nameOf, SIGNAL_COLOR } from '../ui/signals.ts'
import { brackets, diamond } from '../ui/symbols.ts'

interface HudState {
  game: Game
  pose: Pose
  /** Where the ship has been told to point, which may be ahead of where the server thinks. */
  commanded: Quat
  target: Target | null
  camera: THREE.PerspectiveCamera
  /** On a small screen only what is needed to fly and fight is drawn. */
  small: boolean
  /** How much of the bottom of the view the messages take up. */
  messagesPx?: number
}

/** Everything drawn on top of the view outside: where the ship is pointing and going, and where things are. */
export function drawHud(drawing: Drawing, state: HudState): void {
  const { ctx, width, height, textSize } = drawing
  const { game, pose, commanded, camera, target, small, messagesPx = 0 } = state
  const project = createProjector(camera, width, height)
  /** Where a place is on the view, given how far it is from the ship. The camera is some way behind the ship. */
  const locate: Project = (offset) => project(sub(offset, camera.position))

  const nose = rotate(pose.orientation, FORWARD)
  const nosePoint = project(nose)

  const targetPoint = target?.direction ? project(target.direction) : null
  const busy = [nosePoint, targetPoint].filter((point) => point !== null)
  drawBelt(drawing, project, small, busy)
  // The target goes first, so that its name stays where it is and the others make room for it.
  if (target) drawTarget(drawing, state, target, project, locate, nosePoint)
  ctx.lineWidth = 1
  drawContacts(drawing, state, project, locate)

  drawRocks(drawing, state, locate)
  for (const ship of game.ships) {
    if (ship.id === game.piloted.id) continue
    const offset = sub(game.poseOf(ship).position, pose.position)
    const point = locate(offset)
    if (!point) continue
    ctx.strokeStyle = ctx.fillStyle = ship.destroyed ? COLORS.grey : COLORS.green
    ctx.strokeRect(Math.round(point.x) - 4.5, Math.round(point.y) - 4.5, 9, 9)
    const name = isStation(ship) ? ship.design.label : ship.number
    labelBeside(drawing, `${name}  ${distanceText(length(offset))}`, point, 10)
  }

  const speed = length(pose.velocity)
  if (speed > 2) {
    const ahead = project(pose.velocity)
    const behind = project(scale(pose.velocity, -1))
    ctx.strokeStyle = COLORS.green
    ctx.lineWidth = 1.5
    if (ahead) drawTravel(ctx, ahead.x, ahead.y, false)
    if (behind) drawTravel(ctx, behind.x, behind.y, true)
  }

  const { waypoint } = game.piloted.nav
  if (waypoint) {
    const offset = sub(waypoint, pose.position)
    const point = locate(offset)
    if (point) {
      ctx.strokeStyle = ctx.fillStyle = COLORS.purple
      ctx.lineWidth = 1.5
      diamond(ctx, point.x, point.y, 8)
      labelBeside(drawing, `WPT ${distanceText(length(offset))}`, point, 14)
    }
  }

  // It is always there, also under the nose, so that there is never any doubt about where the ship is going to point.
  const wanted = keepInView(drawing, inCamera(camera, rotate(commanded, FORWARD)), focalLength(camera, height), {
    small,
    messagesPx,
  })
  ctx.strokeStyle = COLORS.purple
  ctx.lineWidth = 1.5
  cross(ctx, wanted.x, wanted.y, 5, CROSS_PX)
  if (nosePoint) {
    ctx.strokeStyle = COLORS.green
    ctx.lineWidth = 2
    drawNose(ctx, nosePoint.x, nosePoint.y)
  }

  ctx.lineWidth = 1
  if (!small) {
    const { headingDeg, elevationDeg } = headingOf(nose)
    const wayThere = waypoint && headingOf(sub(waypoint, pose.position))
    // Leave room for the mode boxes along the top.
    drawHeadingTape(drawing, textSize * 4, headingDeg, elevationDeg, wayThere?.headingDeg ?? null)
  }
  drawScale(drawing, {
    side: 'left',
    title: 'SPEED',
    value: speed,
    text: `${Math.round(speed)} M/S`,
    step: 50,
    lowest: 0,
    mark: null,
  })
  drawScale(drawing, {
    side: 'right',
    title: 'HEIGHT',
    value: pose.position.y / 1000,
    text: `${(pose.position.y / 1000).toFixed(1)} KM`,
    step: 1,
    lowest: -Infinity,
    mark: waypoint ? waypoint.y / 1000 : null,
  })
}

interface Point {
  x: number
  y: number
}
type Project = (offset: Vec3) => Point | null

/** The scales at the sides take up about this many letters of room. */
const SCALE_LETTERS = 9

/** Writes a name to the right of something, or to the left of it where the scale is in the way. */
function labelBeside(drawing: Drawing, text: string, { x, y }: Point, gap: number, down = 0): void {
  const { ctx, width, textSize, label } = drawing
  const across = ctx.measureText(text).width
  const edge = width - SCALE_LETTERS * textSize * 0.6
  label(text, x + gap + across < edge ? x + gap : Math.min(x - gap, edge) - across, y + down)
}

/** Turns a direction from the ship into a point on the view, or null if it isn't in view. */
export function createProjector(camera: THREE.PerspectiveCamera, width: number, height: number): Project {
  const focal = focalLength(camera, height)
  return (offset) => {
    const local = inCamera(camera, offset)
    if (local.z > -0.05) return null
    const point = { x: width / 2 + (local.x / -local.z) * focal, y: height / 2 - (local.y / -local.z) * focal }
    const margin = 40
    return point.x > -margin && point.x < width + margin && point.y > -margin && point.y < height + margin
      ? point
      : null
  }
}

/** How far the arms of the crosshair reach. */
const CROSS_PX = 14

/**
 * Where a direction is on the view, or if it is out of view, the place at the edge where it would come in. That is as near to the
 * edge as the instruments there leave room for.
 */
function keepInView(
  { width, height, textSize }: Drawing,
  local: Vec3,
  focal: number,
  { small, messagesPx }: { small: boolean; messagesPx: number },
): Point {
  const sides = width / 2 - SCALE_LETTERS * textSize * 0.6 - CROSS_PX
  const below = Math.max(CROSS_PX, height / 2 - 2 * CROSS_PX - messagesPx)
  // The compass is along the top.
  const above = height / 2 - (small ? 2 * CROSS_PX : textSize * 8.5 + CROSS_PX)
  const [x, y] = Math.hypot(local.x, local.y) > 1e-6 ? [local.x, -local.y] : [0, local.z > 0 ? 1 : 0]
  const toEdge = Math.min(sides / Math.abs(x), (y > 0 ? below : above) / Math.abs(y))
  const reach = local.z < 0 ? Math.min(toEdge, focal / -local.z) : toEdge
  return { x: width / 2 + (x && x * reach), y: height / 2 + (y && y * reach) }
}

/** The size on the view of an angle of one radian, close to its middle. */
const focalLength = (camera: THREE.PerspectiveCamera, height: number): number =>
  height / 2 / Math.tan((camera.fov * Math.PI) / 360)

/** A direction as the camera sees it: x to the right, y up, and z behind the camera. */
function inCamera(camera: THREE.PerspectiveCamera, direction: Vec3): Vec3 {
  const { x, y, z, w } = camera.quaternion
  return unrotate({ x, y, z, w }, normalize(direction))
}

/** The plane of the belt, drawn like a horizon, with headings except where something more important is drawn (`busy`). */
function drawBelt({ ctx, height, textSize }: Drawing, project: Project, small: boolean, busy: Point[]): void {
  ctx.strokeStyle = fade(COLORS.blue, 0.55)
  ctx.fillStyle = fade(COLORS.blue, 0.9)
  ctx.lineWidth = 1
  const at = (headingDeg: number, elevationDeg: number) => {
    const heading = (headingDeg * Math.PI) / 180
    const elevation = (elevationDeg * Math.PI) / 180
    return project(
      vec3(Math.sin(heading) * Math.cos(elevation), Math.sin(elevation), -Math.cos(heading) * Math.cos(elevation)),
    )
  }
  for (const elevation of small ? [0] : [-60, -30, 0, 30, 60]) {
    ctx.setLineDash(elevation === 0 ? [] : [2, 10])
    ctx.beginPath()
    let drawing = false
    for (let heading = 0; heading <= 360; heading += 3) {
      const point = at(heading, elevation)
      if (point && drawing) ctx.lineTo(point.x, point.y)
      else if (point) ctx.moveTo(point.x, point.y)
      drawing = point !== null
    }
    ctx.stroke()
  }
  ctx.setLineDash([])
  if (small) return
  for (let heading = 0; heading < 360; heading += 30) {
    const point = at(heading, 0)
    if (!point || point.y < textSize * 6 || point.y > height - textSize) continue
    if (busy.some(({ x, y }) => Math.hypot(x - point.x, y - point.y) < textSize * 6)) continue
    ctx.beginPath()
    ctx.moveTo(point.x, point.y - 4)
    ctx.lineTo(point.x, point.y + 4)
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.fillText(headingText(heading), point.x, point.y + 6 + textSize * 0.6)
  }
  ctx.textAlign = 'left'
}

/** Signals are never more than a dot where a sensor says something is, or a ring around the direction it was heard from. */
function drawContacts(
  drawing: Drawing,
  { game, pose, camera, target }: HudState,
  project: Project,
  locate: Project,
): void {
  const { ctx, height } = drawing
  const focal = focalLength(camera, height)
  const now = game.time
  for (const contact of game.contacts.values()) {
    if (contact.id === target?.contact.id) continue
    const picked = contact.id === game.selectedContact
    if (contact.guess !== 'ship' && !contact.station && !picked) continue
    const color = contact.wrecked ? COLORS.grey : SIGNAL_COLOR[contact.signal]
    ctx.strokeStyle = ctx.fillStyle = color
    if (contact.fix) {
      const seen = game.seen.get(contact.id)
      const known = game.motionOf(contact)?.position
      const place = seen ? game.poseOf(seen).position : contact.lost ? contact.seenAt : known
      const age = now - contact.fix.time
      const offset = sub(place ?? contact.fix.position, pose.position)
      const point = locate(offset)
      if (!point) continue
      ctx.globalAlpha = Math.max(0.35, 1 - age / 60)
      ctx.beginPath()
      ctx.arc(point.x, point.y, 2.5, 0, 2 * Math.PI)
      ctx.fill()
      if (picked) ctx.strokeRect(Math.round(point.x) - 7.5, Math.round(point.y) - 7.5, 15, 15)
      const name = `${nameOf(contact)}${contact.lost ? ' ?' : ''}`
      labelBeside(drawing, `${name}  ${distanceText(length(offset))}`, point, 11)
      ctx.globalAlpha = 1
      continue
    }
    // Only this ship's own sensors give a direction from here.
    const own = contact.bearings.find((bearing) => bearing.ship === game.piloted.number)
    const point = own && project(own.direction)
    if (!own || !point) continue
    ctx.globalAlpha = Math.max(0.3, 1 - (now - own.time) / 8)
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.arc(point.x, point.y, Math.max(9, Math.tan(2 * own.errorRad) * focal), 0, 2 * Math.PI)
    ctx.stroke()
    ctx.setLineDash([])
    labelBeside(drawing, nameOf(contact), point, Math.max(9, Math.tan(2 * own.errorRad) * focal) + 5)
    ctx.globalAlpha = 1
  }
}

/** The rock that was picked, and the one that the lasers are locked on. The others can only be seen as they are. */
function drawRocks(drawing: Drawing, { game, pose, camera }: HudState, locate: Project): void {
  const { ctx, height } = drawing
  const mined = minedRock(game)
  const picked = game.selectedRock === null ? undefined : game.rocks.get(game.selectedRock)
  for (const rock of new Set([mined, picked])) {
    if (!rock || game.mode === 'battle') continue
    const offset = sub(rock.position, pose.position)
    const point = locate(offset)
    if (!point) continue
    const away = length(offset)
    const half = Math.max(8, Math.min(height * 0.4, (rock.radiusM / away) * focalLength(camera, height) * 1.25))
    ctx.strokeStyle = ctx.fillStyle = rock === mined ? COLORS.green : COLORS.blue
    ctx.lineWidth = 1.5
    brackets(ctx, point.x, point.y, half, false)
    ctx.lineWidth = 1
    labelBeside(drawing, `${rockName(rock.id)}  ${distanceText(away)}`, point, half + 7)
  }
}

/**
 * The target, and the gunsight. With a lock, a mark ahead of the target shows where the guns have to point. If they are fixed to
 * the ship, a circle around the nose shows how far they can swing, and they fire once the mark is inside it.
 */
function drawTarget(
  drawing: Drawing,
  { game, pose, camera }: HudState,
  target: Target,
  project: Project,
  locate: Project,
  nose: Point | null,
): void {
  const { ctx, height, textSize } = drawing
  const { contact, motion, direction, rangeM, lock, aim, turnRad, hitChance } = target
  const name = nameOf(contact)
  const locked = lock === 'locked'
  const place = motion ? locate(sub(motion.position, pose.position)) : direction && project(direction)
  ctx.lineWidth = 1.5
  ctx.strokeStyle = ctx.fillStyle = contact.wrecked ? COLORS.grey : COLORS.white
  if (place) {
    // Around the ship itself, once it is near enough to look like one.
    const radiusM = game.seen.get(contact.id)?.design.radiusM ?? 0
    const half = Math.max(12, rangeM === null ? 0 : ((radiusM * 1.2) / rangeM) * focalLength(camera, height))
    brackets(ctx, place.x, place.y, half, locked)
    labelBeside(drawing, rangeM === null ? name : `${name}  ${distanceText(rangeM)}`, place, half + 7, -5)
  } else if (direction) {
    drawPointer(drawing, inCamera(camera, direction), name)
  }

  if (!aim) return
  const ready = turnRad === 0
  const guns = [...componentsOf(game.piloted, 'autocannon'), ...componentsOf(game.piloted, 'railgun')]
  const fixed = guns.find(
    ({ kind, integrity, spec }) =>
      kind === target.weapon && integrity > 0 && (kind === 'railgun' || spec.faces === 'forward'),
  )
  // A railgun doesn't have to be on the nose.
  const middle = fixed?.kind === 'railgun' ? project(rotate(pose.orientation, fixed.facing)) : nose
  if (middle && fixed) {
    ctx.strokeStyle = fade(COLORS.green, ready ? 1 : 0.6)
    ctx.beginPath()
    ctx.arc(middle.x, middle.y, fixed.spec.swingRad * focalLength(camera, height), 0, 2 * Math.PI)
    ctx.stroke()
  }
  const mark = project(aim.direction)
  if (!mark) return
  ctx.strokeStyle = ctx.fillStyle = ready ? COLORS.green : COLORS.purple
  if (place && Math.hypot(mark.x - place.x, mark.y - place.y) > 24) {
    ctx.setLineDash([3, 4])
    ctx.beginPath()
    ctx.moveTo(place.x, place.y)
    ctx.lineTo(mark.x, mark.y)
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.beginPath()
  ctx.arc(mark.x, mark.y, 7, 0, 2 * Math.PI)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(mark.x, mark.y, 1.5, 0, 2 * Math.PI)
  ctx.fill()
  if (hitChance > 0) labelBeside(drawing, `HIT ${percentText(hitChance)}`, mark, 13, textSize)
}

/** An arrow that shows which way to look for something that isn't in view. */
function drawPointer({ ctx, width, height, textSize, label }: Drawing, local: Vec3, text: string): void {
  const across = Math.hypot(local.x, local.y)
  const [dx, dy] = across > 1e-3 ? [local.x / across, -local.y / across] : [0, 1]
  const reach = Math.min(width, height) * 0.34
  const [x, y] = [width / 2 + dx * reach, height / 2 + dy * reach]
  ctx.beginPath()
  ctx.moveTo(x + dx * 10, y + dy * 10)
  ctx.lineTo(x - dy * 6, y + dx * 6)
  ctx.lineTo(x + dy * 6, y - dx * 6)
  ctx.closePath()
  ctx.fill()
  // The name goes inwards, just far enough to clear the arrow.
  const half = ctx.measureText(text).width / 2
  const inwards = 8 + half * Math.abs(dx) + (textSize / 2) * Math.abs(dy)
  label(text, x - dx * inwards - half, y - dy * inwards)
}

/** Which way the ship is moving: a circle with wings. The opposite direction has a cross in it. */
function drawTravel(ctx: CanvasRenderingContext2D, x: number, y: number, backwards: boolean): void {
  ctx.beginPath()
  ctx.arc(x, y, 6, 0, 2 * Math.PI)
  if (backwards) {
    ctx.moveTo(x - 4, y - 4)
    ctx.lineTo(x + 4, y + 4)
    ctx.moveTo(x + 4, y - 4)
    ctx.lineTo(x - 4, y + 4)
  } else {
    ctx.moveTo(x - 16, y)
    ctx.lineTo(x - 6, y)
    ctx.moveTo(x + 6, y)
    ctx.lineTo(x + 16, y)
    ctx.moveTo(x, y - 6)
    ctx.lineTo(x, y - 12)
  }
  ctx.stroke()
}

/** Where the nose points: a flattened W, as on an aircraft's attitude display. */
function drawNose(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.beginPath()
  ctx.moveTo(x - 24, y)
  ctx.lineTo(x - 11, y)
  ctx.lineTo(x - 5.5, y + 8)
  ctx.lineTo(x, y)
  ctx.lineTo(x + 5.5, y + 8)
  ctx.lineTo(x + 11, y)
  ctx.lineTo(x + 24, y)
  ctx.stroke()
}

function cross(ctx: CanvasRenderingContext2D, x: number, y: number, inner: number, outer: number): void {
  ctx.beginPath()
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    ctx.moveTo(x + dx * inner, y + dy * inner)
    ctx.lineTo(x + dx * outer, y + dy * outer)
  }
  ctx.stroke()
}

/** A black box with a number in it, like the window of a cockpit instrument. */
function windowBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  color: string,
): void {
  ctx.fillStyle = COLORS.black
  ctx.fillRect(x, y - h / 2, w, h)
  ctx.strokeStyle = COLORS.white
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y - h / 2) + 0.5, w, h)
  ctx.fillStyle = color
  ctx.textAlign = 'right'
  ctx.fillText(text, x + w - 6, y + 1)
  ctx.textAlign = 'left'
}

interface Scale {
  side: 'left' | 'right'
  title: string
  value: number
  text: string
  /** Value between two long lines. There are four short ones in between. */
  step: number
  lowest: number
  /** A marked value, such as the height of the waypoint. */
  mark: number | null
}

/** A thin scale down the edge of the view. It slides past a pointer, with the present value written beside it. */
function drawScale({ ctx, width, height, textSize }: Drawing, scale: Scale): void {
  const inwards = scale.side === 'left' ? 1 : -1
  const edge = scale.side === 'left' ? 5.5 : width - 5.5
  const middle = Math.round(height / 2)
  const reach = Math.min(height * 0.44, 380) / 2
  const pixelsPerStep = textSize * 4
  const toY = (value: number) => middle - ((value - scale.value) / scale.step) * pixelsPerStep

  ctx.save()
  ctx.beginPath()
  ctx.rect(scale.side === 'left' ? 0 : width - 14, middle - reach, 14, 2 * reach)
  ctx.clip()
  ctx.strokeStyle = COLORS.white
  ctx.beginPath()
  ctx.moveTo(edge, Math.min(middle + reach, toY(Math.max(scale.lowest, scale.value - 1e6))))
  ctx.lineTo(edge, middle - reach)
  const small = scale.step / 5
  const most = (reach / pixelsPerStep) * scale.step
  for (let i = Math.floor((scale.value - most) / small); i <= Math.ceil((scale.value + most) / small); i++) {
    if (i * small < scale.lowest) continue
    const y = Math.round(toY(i * small)) + 0.5
    ctx.moveTo(edge, y)
    ctx.lineTo(edge + inwards * (i % 5 === 0 ? 6 : 3), y)
  }
  ctx.stroke()
  if (scale.mark !== null) {
    const y = Math.max(middle - reach + 2, Math.min(middle + reach - 2, toY(scale.mark)))
    ctx.fillStyle = COLORS.purple
    ctx.fillRect(edge - 3, y - 1.5, 9, 3)
  }
  ctx.restore()

  const tip = edge + inwards * 8
  ctx.fillStyle = COLORS.green
  ctx.beginPath()
  ctx.moveTo(tip, middle)
  ctx.lineTo(tip + inwards * 6, middle - 4)
  ctx.lineTo(tip + inwards * 6, middle + 4)
  ctx.fill()
  ctx.textAlign = scale.side
  const textX = tip + inwards * 10
  // The horizon often runs right behind the number.
  const textWidth = ctx.measureText(scale.text).width
  ctx.fillStyle = COLORS.black
  ctx.fillRect(
    scale.side === 'left' ? textX - 2 : textX - textWidth - 2,
    middle - textSize * 0.6,
    textWidth + 4,
    textSize * 1.2,
  )
  ctx.fillStyle = COLORS.green
  ctx.fillText(scale.text, textX, middle + 1)
  ctx.fillStyle = COLORS.white
  ctx.fillText(scale.title, edge, middle - reach - textSize * 0.8)
  ctx.textAlign = 'left'
}

function drawHeadingTape(
  { ctx, width, textSize }: Drawing,
  top: number,
  heading: number,
  elevation: number,
  target: number | null,
): void {
  const tapeWidth = Math.min(width * 0.5, 460)
  const left = (width - tapeWidth) / 2
  const y = top + textSize * 1.6
  const perDegree = tapeWidth / 70
  const toX = (value: number) => width / 2 + (((value - heading + 540) % 360) - 180) * perDegree
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, top - 2, tapeWidth, textSize * 4)
  ctx.clip()
  ctx.strokeStyle = ctx.fillStyle = COLORS.white
  ctx.textAlign = 'center'
  ctx.beginPath()
  ctx.moveTo(left, y + 0.5)
  ctx.lineTo(left + tapeWidth, y + 0.5)
  for (let value = Math.floor((heading - 40) / 5) * 5; value <= heading + 40; value += 5) {
    const x = Math.round(toX((value + 360) % 360)) + 0.5
    const large = value % 10 === 0
    ctx.moveTo(x, y)
    ctx.lineTo(x, y - (large ? 9 : 5))
    if (large) ctx.fillText(headingText((value + 360) % 360), x, y - 9 - textSize * 0.6)
  }
  ctx.stroke()
  if (target !== null) {
    const x = Math.max(left + 6, Math.min(left + tapeWidth - 6, toX(target)))
    ctx.fillStyle = COLORS.purple
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x - 6, y + 9)
    ctx.lineTo(x + 6, y + 9)
    ctx.fill()
  }
  ctx.restore()
  const boxWidth = textSize * 5.6
  windowBox(
    ctx,
    width / 2 - boxWidth / 2,
    y + textSize * 1.7,
    boxWidth,
    textSize * 1.8,
    compassText({ headingDeg: heading, elevationDeg: elevation }),
    COLORS.green,
  )
}
