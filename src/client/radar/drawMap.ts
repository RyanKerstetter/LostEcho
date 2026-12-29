import { courseAfter } from '../../sim/math/motion.ts'
import { FORWARD, rotate } from '../../sim/math/quat.ts'
import {
  add,
  addScaled,
  cross,
  distance,
  length,
  normalize,
  perpendicular,
  scale,
  type Vec3,
} from '../../sim/math/vec3.ts'
import type { Rock } from '../../sim/belt.ts'
import type { Contact } from '../../sim/computer/contact.ts'
import { SETTINGS } from '../../sim/settings.ts'
import { componentsOf, type Ship } from '../../sim/ship.ts'
import { closestTo } from '../../sim/systems/steering.ts'
import type { Game } from '../game.ts'
import type { Target } from '../targeting.ts'
import type { Drawing } from '../ui/canvas.ts'
import { COLORS, fade } from '../ui/colors.ts'
import { clockText, distanceText, headingText } from '../ui/format.ts'
import { nameOf, SIGNAL_COLOR } from '../ui/signals.ts'
import { brackets, diamond } from '../ui/symbols.ts'
import { flatten, type MapView, type Point, toScreen } from './mapView.ts'

/** What the player has chosen to see. */
export interface Layers {
  echo: boolean
  radio: boolean
  infrared: boolean
  rocks: boolean
}

/** Something on the map that can be clicked. */
export interface Spot extends Point {
  radius: number
  position: Vec3 | null
  contactId?: string
  shipNumber?: number
  rockId?: number
  /** The waypoint of the piloted ship, which can be dragged. */
  isWaypoint?: boolean
}

/** Directions are drawn this long: further than anything in the belt. */
const BAND_LENGTH_M = 2.6 * SETTINGS.battleRadiusM
const NARROWEST_BAND_RAD = 0.013
const RING_STEPS_KM = [0.5, 1, 2, 5, 10, 20, 50, 100]

/** A little further from a rock than a waypoint must be. */
const BESIDE_ROCK_M = 30

/** A place next to a rock and level with it, on the side of a ship. From there it can be dragged round the rock. */
export function besideRock(rock: Rock, ship: Vec3): Vec3 {
  const towardsShip = normalize({ x: ship.x - rock.position.x, y: 0, z: ship.z - rock.position.z })
  return addScaled(rock.position, towardsShip, closestTo(rock) + BESIDE_ROCK_M)
}

/** Draws everything the team knows, from all of its ships together. Returns what can be clicked. */
export function drawMap(drawing: Drawing, view: MapView, game: Game, layers: Layers, target: Target | null): Spot[] {
  const { ctx } = drawing
  const now = game.time
  const spots: Spot[] = []
  const me = game.poseOf(game.piloted).position

  drawEdge(ctx, view)
  drawHill(drawing, view, game)
  drawRings(drawing, view, me)
  if (layers.rocks) drawRocks(ctx, view, game, spots)

  const contacts = [...game.contacts.values()].filter(({ signal }) => layers[signal])
  const isPicked = ({ id }: Contact) => id === game.selectedContact || id === target?.contact.id
  for (const contact of contacts) drawBands(drawing, view, contact, layers, now, isPicked(contact), spots)
  for (const contact of contacts) {
    if (contact.guess !== 'ship') {
      if (contact.guess !== 'rock' || layers.rocks) drawDot(ctx, view, contact, isPicked(contact), spots)
    } else if (contact.lost) drawLost(drawing, view, contact, isPicked(contact), spots)
    else drawContact(drawing, view, game, contact, isPicked(contact), spots)
  }

  for (const ship of game.ships) drawRoute(drawing, view, game, ship, spots)
  for (const ship of game.ships) drawLockBeam(ctx, view, game, ship)
  if (target) drawTarget(drawing, view, game, target)
  for (const ship of game.ships) drawShip(drawing, view, game, ship, spots)
  return spots
}

function ellipse(ctx: CanvasRenderingContext2D, view: MapView, middle: Point, radiusM: number): void {
  const across = radiusM / view.metresPerPixel
  ctx.beginPath()
  ctx.ellipse(middle.x, middle.y, across, across * Math.cos(view.tilt), 0, 0, 2 * Math.PI)
  ctx.stroke()
}

/** The edge of the battle, with north marked. */
function drawEdge(ctx: CanvasRenderingContext2D, view: MapView): void {
  ctx.strokeStyle = COLORS.line
  ellipse(ctx, view, toScreen(view, { x: 0, y: 0, z: 0 }), SETTINGS.battleRadiusM)
  ctx.fillStyle = COLORS.grey
  ctx.textAlign = 'center'
  for (let heading = 0; heading < 360; heading += 90) {
    const angle = (heading * Math.PI) / 180
    const out = SETTINGS.battleRadiusM + 11 * view.metresPerPixel
    const point = toScreen(view, { x: Math.sin(angle) * out, y: 0, z: -Math.cos(angle) * out })
    ctx.fillText(headingText(heading), point.x, point.y)
  }
  ctx.textAlign = 'left'
}

/** The area to hold. It is filled in while it earns this team points. */
function drawHill({ ctx, textSize }: Drawing, view: MapView, game: Game): void {
  const middle = toScreen(view, { x: 0, y: 0, z: 0 })
  ctx.strokeStyle = COLORS.white
  ellipse(ctx, view, middle, SETTINGS.hill.radiusM)
  if (game.holder === game.team) {
    ctx.fillStyle = fade(COLORS.green, 0.16)
    ctx.fill()
  }
  ctx.fillStyle = COLORS.white
  ctx.textAlign = 'center'
  const top = (SETTINGS.hill.radiusM * Math.cos(view.tilt)) / view.metresPerPixel
  ctx.fillText('HILL', middle.x, middle.y - top + textSize)
  ctx.textAlign = 'left'
}

/** Range rings around the piloted ship. */
function drawRings({ ctx, width, height, textSize }: Drawing, view: MapView, me: Vec3): void {
  const step = RING_STEPS_KM.find((km) => (km * 1000) / view.metresPerPixel > Math.min(width, height) * 0.17) ?? 100
  const middle = toScreen(view, me)
  ctx.strokeStyle = fade(COLORS.green, 0.4)
  ctx.fillStyle = fade(COLORS.green, 0.85)
  ctx.setLineDash([3, 6])
  for (let ring = 1; ring <= 3; ring++) {
    ellipse(ctx, view, middle, ring * step * 1000)
    ctx.fillText(
      String(ring * step),
      middle.x + 3,
      middle.y - (ring * step * 1000 * Math.cos(view.tilt)) / view.metresPerPixel - textSize * 0.6,
    )
  }
  ctx.setLineDash([])
}

function drawRocks(ctx: CanvasRenderingContext2D, view: MapView, game: Game, spots: Spot[]): void {
  ctx.fillStyle = fade(COLORS.blue, 0.45)
  ctx.strokeStyle = COLORS.blue
  for (const rock of game.rocks.values()) {
    const point = toScreen(view, rock.position)
    const radius = Math.max(2, rock.radiusM / view.metresPerPixel)
    ctx.beginPath()
    ctx.arc(point.x, point.y, radius, 0, 2 * Math.PI)
    ctx.fill()
    ctx.stroke()
    if (rock.id === game.selectedRock) square(ctx, point, radius + 5, COLORS.white)
    spots.push({ ...point, radius: radius + 3, position: rock.position, rockId: rock.id })
  }
}

function square(ctx: CanvasRenderingContext2D, { x, y }: Point, half: number, color: string): void {
  const before = ctx.strokeStyle
  ctx.strokeStyle = color
  ctx.strokeRect(Math.round(x - half) + 0.5, Math.round(y - half) + 0.5, Math.round(2 * half), Math.round(2 * half))
  ctx.strokeStyle = before
}

/** A direction without a distance: a band that widens with distance, because the direction isn't exact. */
function drawBands(
  { ctx, width, height, textSize, label }: Drawing,
  view: MapView,
  contact: Contact,
  layers: Layers,
  now: number,
  picked: boolean,
  spots: Spot[],
): void {
  const pinnedDown = contact.fix !== null && now - contact.fix.time < 10
  for (const bearing of contact.bearings) {
    if (!layers[bearing.sensor] || (pinnedDown && !picked)) continue
    const color = SIGNAL_COLOR[bearing.sensor]
    const freshness = Math.max(0.15, 1 - (now - bearing.time) / 8)
    const start = toScreen(view, bearing.origin)
    const along = flatten(view, bearing.direction)
    const reach = BAND_LENGTH_M / view.metresPerPixel
    if (pinnedDown) {
      // The position is known, so the lines are only there to show where it came from.
      ctx.strokeStyle = fade(color, 0.6 * freshness)
      ctx.setLineDash([2, 5])
      ctx.beginPath()
      ctx.moveTo(start.x, start.y)
      ctx.lineTo(start.x + along.x * reach, start.y + along.y * reach)
      ctx.stroke()
      ctx.setLineDash([])
      continue
    }
    const outline = coneOutline(
      view,
      bearing.origin,
      bearing.direction,
      Math.max(NARROWEST_BAND_RAD, 2 * bearing.errorRad),
    )
    ctx.beginPath()
    outline.forEach((point, i) => (i === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)))
    ctx.closePath()
    ctx.fillStyle = fade(color, (picked ? 0.42 : 0.24) * freshness)
    ctx.fill()
    ctx.strokeStyle = fade(color, (picked ? 1 : 0.65) * freshness)
    ctx.stroke()

    // Name it part of the way along, wherever that is still on the map.
    const steepness = Math.hypot(along.x, along.y)
    if (steepness < 0.05) continue
    const inside = distanceToEdge(start, along, width, height)
    const out = Math.min(reach, inside) * 0.72
    const x = start.x + along.x * out
    ctx.fillStyle = color
    const tag = { x, y: label(nameOf(contact), x + 8, start.y + along.y * out) }
    spots.push({ ...tag, radius: textSize * 1.6, position: null, contactId: contact.id })
    if (picked)
      ctx.strokeRect(Math.round(tag.x) + 3.5, Math.round(tag.y - textSize * 0.8) + 0.5, textSize * 2.6, textSize * 1.5)
  }
}

/** How far a line can go from a point before it leaves the map. */
function distanceToEdge(from: Point, along: Point, width: number, height: number): number {
  const limits = [
    along.x > 0 ? (width - from.x) / along.x : along.x < 0 ? -from.x / along.x : Infinity,
    along.y > 0 ? (height - from.y) / along.y : along.y < 0 ? -from.y / along.y : Infinity,
  ].filter((limit) => limit > 0)
  return limits.length > 0 ? Math.min(...limits) : 0
}

/** The outline of a cone as seen on the map: the smallest shape that holds its tip and its round far end. */
function coneOutline(view: MapView, tip: Vec3, direction: Vec3, halfAngle: number): Point[] {
  const sideways = perpendicular(direction)
  const upwards = normalize(cross(direction, sideways))
  const middle = addScaled(tip, direction, BAND_LENGTH_M)
  const radius = Math.tan(halfAngle) * BAND_LENGTH_M
  const points = [toScreen(view, tip)]
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * 2 * Math.PI
    const out = add(scale(sideways, Math.cos(angle) * radius), scale(upwards, Math.sin(angle) * radius))
    points.push(toScreen(view, add(middle, out)))
  }
  return outlineOf(points)
}

/** The corners of the smallest convex shape around some points. */
function outlineOf(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
  const half = (list: Point[]): Point[] => {
    const kept: Point[] = []
    for (const point of list) {
      while (kept.length >= 2 && turn(kept[kept.length - 2], kept[kept.length - 1], point) <= 0) kept.pop()
      kept.push(point)
    }
    return kept.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

/** Something that hasn't done anything a rock wouldn't do. It gets no name, because there are so many of them. */
function drawDot(
  ctx: CanvasRenderingContext2D,
  view: MapView,
  { id, guess, fix }: Contact,
  picked: boolean,
  spots: Spot[],
): void {
  if (!fix) return
  const point = toScreen(view, fix.position)
  // Hollow, because the computer only thinks it is a rock. The ones a ship has seen for itself are filled in.
  ctx.strokeStyle = guess === 'rock' ? COLORS.blue : fade(COLORS.white, 0.6)
  ctx.beginPath()
  ctx.arc(point.x, point.y, 2.5, 0, 2 * Math.PI)
  ctx.stroke()
  if (picked) square(ctx, point, 9, COLORS.white)
  spots.push({ ...point, radius: 6, position: fix.position, contactId: id })
}

/** A ship out of sight could be further from where it was last seen than this, but the circle would only fill the map. */
const LARGEST_SEARCH_M = 6000

/** A ship that went out of sight: a question mark where it was last seen, and a circle that grows with what it may have done since. */
function drawLost({ ctx, label }: Drawing, view: MapView, contact: Contact, picked: boolean, spots: Spot[]): void {
  const { fix, seenAt } = contact
  if (!fix || !seenAt) return
  const point = toScreen(view, seenAt)
  const color = SIGNAL_COLOR[contact.signal]
  ctx.globalAlpha = 0.75
  ctx.strokeStyle = ctx.fillStyle = color
  ctx.setLineDash([4, 4])
  ellipse(ctx, view, point, Math.min(LARGEST_SEARCH_M, distance(fix.position, seenAt) + 2 * fix.errorM))
  ctx.setLineDash([])
  drawHeight(ctx, view, seenAt, color)
  if (picked) square(ctx, point, 9, color)
  label(`${nameOf(contact)} ?`, point.x + (picked ? 13 : 0), point.y)
  ctx.globalAlpha = 1
  spots.push({ ...point, radius: 16, position: seenAt, contactId: contact.id })
}

/** The direction of a course is only worth drawing when it is known to about this share of the speed. */
const COURSE_KNOWN = 0.35

function drawContact(
  { ctx, textSize, label }: Drawing,
  view: MapView,
  game: Game,
  contact: Contact,
  picked: boolean,
  spots: Spot[],
): void {
  const { fix } = contact
  if (!fix) return
  const seen = game.seen.get(contact.id)
  const pose = seen && game.poseOf(seen)
  const position = pose?.position ?? fix.position
  const point = toScreen(view, position)
  const color = contact.wrecked ? COLORS.grey : SIGNAL_COLOR[contact.signal]
  ctx.globalAlpha = Math.max(0.4, 1 - (game.time - fix.time) / 90)
  drawHeight(ctx, view, position, color)

  // Where it could really be: twice the typical error covers it 19 times out of 20 along each direction.
  const longWay = flatten(view, fix.errorAxis)
  const spread = longWay.x ** 2 + longWay.y ** 2
  const along =
    (2 * Math.sqrt(fix.errorAcrossM ** 2 + (fix.errorM ** 2 - fix.errorAcrossM ** 2) * spread)) / view.metresPerPixel
  const across = (2 * fix.errorAcrossM) / view.metresPerPixel
  if (along > 8 && !seen) {
    ctx.strokeStyle = fade(color, 0.8)
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.ellipse(point.x, point.y, along, Math.max(1, across), Math.atan2(longWay.y, longWay.x), 0, 2 * Math.PI)
    ctx.stroke()
    ctx.setLineDash([])
  }

  ctx.strokeStyle = ctx.fillStyle = color
  ctx.lineWidth = 1.5
  const course = pose?.velocity ?? game.courseOf(contact.id)
  const courseKnown =
    pose || (contact.evidence.moved && fix.velocityErrorMps < COURSE_KNOWN * length(course ?? fix.velocity))
  if (course && courseKnown && length(course) > 5) drawVelocity(ctx, view, point, course)
  diamond(ctx, point.x, point.y, 5)
  ctx.lineWidth = 1
  label(nameOf(contact), point.x + 10, point.y - textSize * 0.6)
  if (picked) square(ctx, point, 9, color)
  ctx.globalAlpha = 1
  spots.push({ ...point, radius: 12, position, contactId: contact.id })
}

/** When the map is tilted, a line down (or up) to the middle of the belt shows how high something is. */
function drawHeight(ctx: CanvasRenderingContext2D, view: MapView, position: Vec3, color: string): void {
  if (view.tilt < 0.05) return
  const top = toScreen(view, position)
  const foot = toScreen(view, { ...position, y: 0 })
  ctx.strokeStyle = fade(color, 0.6)
  ctx.beginPath()
  ctx.moveTo(top.x, top.y)
  ctx.lineTo(foot.x, foot.y)
  ctx.moveTo(foot.x - 3, foot.y)
  ctx.lineTo(foot.x + 3, foot.y)
  ctx.stroke()
}

/** A line to where it will be in a minute. */
function drawVelocity(ctx: CanvasRenderingContext2D, view: MapView, from: Point, velocity: Vec3): void {
  const flat = flatten(view, velocity)
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(from.x + (flat.x * 60) / view.metresPerPixel, from.y + (flat.y * 60) / view.metresPerPixel)
  ctx.stroke()
}

function drawRoute({ ctx, label }: Drawing, view: MapView, game: Game, ship: Ship, spots: Spot[]): void {
  const { waypoint } = ship.nav
  if (!waypoint || ship.destroyed) return
  const piloted = ship.id === game.piloted.id
  const from = toScreen(view, game.poseOf(ship).position)
  const to = toScreen(view, waypoint)
  ctx.strokeStyle = ctx.fillStyle = fade(COLORS.purple, piloted ? 1 : 0.5)
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(to.x, to.y)
  ctx.stroke()
  ctx.setLineDash([])
  diamond(ctx, to.x, to.y, 6)
  if (piloted) {
    drawHeight(ctx, view, waypoint, COLORS.purple)
    label(distanceText(distance(waypoint, game.poseOf(ship).position)), to.x + 10, to.y)
    spots.push({ ...to, radius: 11, position: waypoint, isWaypoint: true })
  }
}

/** The narrow beam of a lock radar, in yellow like everything else that can be heard as radar. */
function drawLockBeam(ctx: CanvasRenderingContext2D, view: MapView, game: Game, ship: Ship): void {
  const radar = componentsOf(ship, 'lockRadar').find(({ state, energized }) => state.on && energized)
  const fix = ship.targetId === null ? null : game.contacts.get(ship.targetId)?.fix
  if (!radar || !fix || ship.destroyed) return
  const from = toScreen(view, game.poseOf(ship).position)
  const to = toScreen(view, fix.position)
  const away = Math.hypot(to.x - from.x, to.y - from.y)
  if (away < 1) return
  const half = Math.max(2, away * Math.tan(radar.spec.beamRad)) / away
  const [sideX, sideY] = [(to.y - from.y) * half, (from.x - to.x) * half]
  ctx.fillStyle = fade(COLORS.yellow, 0.3)
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(to.x + sideX, to.y + sideY)
  ctx.lineTo(to.x - sideX, to.y - sideY)
  ctx.closePath()
  ctx.fill()
}

/** Marks on a target's course are this far apart. */
const COURSE_MARK_S = 30
/** Show at least this much of the course, even if the meeting point is nearer or there is none. */
const COURSE_S = 60

/** The target of the piloted ship. With a lock, also the course it is on, and where the ship could catch up with it. */
function drawTarget({ ctx, textSize, label }: Drawing, view: MapView, game: Game, target: Target): void {
  const { contact, motion, lock, intercept } = target
  if (!motion || !contact.fix) return
  const locked = lock === 'locked'
  const exact = locked || game.seen.has(contact.id)
  const now = toScreen(
    view,
    exact ? motion.position : contact.lost && contact.seenAt ? contact.seenAt : contact.fix.position,
  )
  ctx.strokeStyle = contact.wrecked ? COLORS.grey : COLORS.white
  ctx.lineWidth = 1.5
  brackets(ctx, now.x, now.y, 11, locked)
  ctx.lineWidth = 1
  if (!locked) return

  const shownS = Math.max(COURSE_S, intercept?.seconds ?? 0)
  const steps = 40
  ctx.setLineDash([2, 4])
  ctx.beginPath()
  ctx.moveTo(now.x, now.y)
  for (let i = 1; i <= steps; i++) {
    const point = toScreen(view, courseAfter(motion, (shownS * i) / steps))
    ctx.lineTo(point.x, point.y)
  }
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = COLORS.white
  for (let seconds = COURSE_MARK_S; seconds < shownS; seconds += COURSE_MARK_S) {
    const point = toScreen(view, courseAfter(motion, seconds))
    ctx.fillRect(point.x - 1.5, point.y - 1.5, 3, 3)
  }
  const { autopilot, phase } = game.piloted.nav
  // No need to say where to meet once the ship is there.
  if (autopilot !== 'intercept' || !intercept || intercept.seconds === 0 || phase === 'holding') return

  const from = toScreen(view, game.poseOf(game.piloted).position)
  const meet = toScreen(view, intercept.meetsAt)
  ctx.strokeStyle = ctx.fillStyle = COLORS.purple
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(meet.x, meet.y)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(meet.x - 6, meet.y - 6)
  ctx.lineTo(meet.x + 6, meet.y + 6)
  ctx.moveTo(meet.x + 6, meet.y - 6)
  ctx.lineTo(meet.x - 6, meet.y + 6)
  ctx.stroke()
  ctx.lineWidth = 1
  label(`MEET ${clockText(intercept.seconds)}`, meet.x + 11, meet.y + textSize * 0.9)
}

function drawShip({ ctx, textSize, label }: Drawing, view: MapView, game: Game, ship: Ship, spots: Spot[]): void {
  const pose = game.poseOf(ship)
  const point = toScreen(view, pose.position)
  const piloted = ship.id === game.piloted.id
  const color = ship.destroyed ? COLORS.grey : COLORS.green
  drawHeight(ctx, view, pose.position, color)
  ctx.strokeStyle = ctx.fillStyle = color
  if (ship.destroyed) {
    ctx.beginPath()
    ctx.moveTo(point.x - 5, point.y - 5)
    ctx.lineTo(point.x + 5, point.y + 5)
    ctx.moveTo(point.x + 5, point.y - 5)
    ctx.lineTo(point.x - 5, point.y + 5)
    ctx.stroke()
  } else {
    ctx.lineWidth = 1.5
    if (length(pose.velocity) > 5) drawVelocity(ctx, view, point, pose.velocity)
    const ahead = flatten(view, rotate(pose.orientation, FORWARD))
    const angle = Math.atan2(ahead.y, ahead.x)
    ctx.save()
    ctx.translate(point.x, point.y)
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.moveTo(8, 0)
    ctx.lineTo(-6, 5.5)
    ctx.lineTo(-3, 0)
    ctx.lineTo(-6, -5.5)
    ctx.closePath()
    if (piloted) ctx.fill()
    else {
      ctx.fillStyle = COLORS.black
      ctx.fill()
    }
    ctx.stroke()
    ctx.restore()
    ctx.lineWidth = 1
    if (componentsOf(ship, 'radar').some((radar) => radar.state.transmitting && radar.energized)) {
      // Waves going out, so that you never forget who is giving themselves away.
      for (const offset of [0, 0.5]) {
        const phase = (game.time / 1.6 + offset) % 1
        ctx.strokeStyle = fade(COLORS.yellow, 1 - phase)
        ctx.beginPath()
        ctx.arc(point.x, point.y, 9 + phase * 16, 0, 2 * Math.PI)
        ctx.stroke()
      }
    }
  }
  ctx.fillStyle = piloted ? COLORS.white : color
  label(String(ship.number), point.x + 9, point.y + textSize)
  spots.push({ ...point, radius: 12, position: pose.position, shipNumber: ship.number })
}
