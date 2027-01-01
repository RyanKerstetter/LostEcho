import type { HardpointSize } from '../../sim/components/kinds.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'
import { hardpointBoxes, type Hull, largestOf, thrusterBox, tilesOf, wallAt } from '../../sim/ships/blueprint.ts'
import {
  ALL_SIDES,
  axisOf,
  type Box,
  boxAround,
  boxTiles,
  faceKey,
  facesOf,
  placeOf,
  type Side,
  sideOfFace,
  SIDES,
  STEP,
  type TileAt,
  tileKey,
  TILE_M,
  tileOfFace,
} from '../../sim/ships/tiles.ts'
import {
  along,
  boxAroundAll,
  type Frame,
  type Held,
  middleOf,
  NOWHERE,
  type Pointer,
  sizeText,
  type Tools,
  Typed,
} from './gestures.ts'
import {
  attach,
  carveBox,
  coatAll,
  type Edited,
  extrude,
  fillBox,
  type Fixture,
  flatRegion,
  isEmpty,
  type Mirror,
  mirrorOf,
  mirrorPlane,
  moveSelection,
  NOTHING,
  putHardpoint,
  putThruster,
  removeSelection,
  selectAll,
  type Selection,
  setWall,
  turnSelection,
} from './hullEdit.ts'
import { type Axis, onPlane, pickBox, pickTile, type Spot, toArray, TURN_KEYS } from './pick.ts'
import type { Workspace } from './workspace.ts'

/** The tools for drawing a hull, without anything that depends on how it is shown. */

export type HullTool = 'select' | 'box' | 'slag' | 'hardpoint' | 'thruster' | 'wall'

/** Something that shows what a click would do. */
export type HullGhost = { type: 'box'; box: Box; cuts: boolean; ok: boolean } | (Fixture & { ok: boolean })

/** What the pointer is on. */
export type Thing = { tile: number; side: Side } | { id: string }

/** What is being done right now. It ends with a click or Enter, and Escape takes it back. */
type Act =
  | { type: 'move'; copy: boolean; from: Pointer; middle: Vec3; typed: Typed; preview: Edited; by: TileAt }
  /** `held` means by dragging: it ends when the button is let go of. */
  | { type: 'extrude'; held: boolean; from: Pointer; middle: Vec3; typed: Typed; preview: Edited; amount: number }
  /** A hardpoint or thruster that goes where the pointer is. */
  | { type: 'carry'; id: string; held: boolean }
  | { type: 'box'; side: Side; cuts: boolean; start: TileAt; end: TileAt; depth: Depth | null }
  | { type: 'paint'; preview: Edited; last: number | null }

/** The second half of drawing a box: how far it goes out from the wall, or into the hull if it is negative. */
interface Depth {
  from: Pointer
  middle: Vec3
  typed: Typed
  tiles: number
}

/** How thick the plate is that shows where a hardpoint is, in tiles. */
export const PAD = 0.15
/** How far the handle for extruding stands out from what is selected, and how wide it is to the pointer. */
export const HANDLE = { out: 1.8, across: 0.6 }

export class HullMode implements Tools {
  tool: HullTool
  size: HardpointSize = 'small'
  part = 'thruster-150'
  wallMm = 30
  mirror: Mirror
  /** Shows the inside of the hull, and selects what is behind something else as well. */
  xray = false
  /** The side that was clicked last. Extruding goes that way. */
  facing: Side = 'top'
  /** Goes up with every change to what is shown, apart from changes to the design itself. */
  version = 0

  private readonly work: Workspace
  private pointer: Pointer | null = null
  private act: Act | null = null
  private chosen: Selection = NOTHING
  /** The hull that all this is about, and the ship it belongs to. */
  private known: Hull
  private knownShip: string
  /** The button was pressed for something else than selecting. */
  private isUsed = false

  constructor(work: Workspace) {
    this.work = work
    this.known = work.hull
    this.knownShip = work.ship.id
    this.tool = work.hull.tiles.length === 0 ? 'box' : 'select'
    this.mirror = mirrorOf(work.hull)
  }

  /** Keeps up with changes that were made without these tools, such as undoing something or opening another hull. */
  private follow(): void {
    const { hull, ship } = this.work
    if (hull === this.known) return
    const isOther = ship.id !== this.knownShip && hull.tiles !== this.known.tiles
    this.known = hull
    this.knownShip = ship.id
    this.act = null
    if (isOther) {
      this.chosen = NOTHING
      this.mirror = mirrorOf(hull)
      this.tool = hull.tiles.length === 0 ? 'box' : 'select'
      return
    }
    const tiles = tilesOf(hull)
    const ids = new Set([...hull.hardpoints, ...hull.thrusters].map(({ id }) => id))
    this.choose({
      tiles: new Set([...this.chosen.tiles].filter((key) => tiles.has(key))),
      ids: new Set([...this.chosen.ids].filter((id) => ids.has(id))),
    })
  }

  /** The hull as it would be if you clicked now. */
  get hull(): Hull {
    this.follow()
    const { act } = this
    if (act?.type === 'carry') {
      const carried = this.carried()
      // Without a place to go to, only its ghost shows.
      return carried?.hull ?? without(this.work.hull, act.id)
    }
    return act && 'preview' in act ? act.preview.hull : this.work.hull
  }

  get selection(): Selection {
    this.follow()
    return this.act && 'preview' in this.act ? this.act.preview.selection : this.chosen
  }

  get isBusy(): boolean {
    this.follow()
    return this.act !== null
  }

  get isSelecting(): boolean {
    this.follow()
    return this.tool === 'select' && !this.act
  }

  get isStroking(): boolean {
    this.follow()
    return this.act?.type === 'paint'
  }

  get selectedBox(): Box | null {
    const { hull, selection } = this
    return boxAroundAll([
      ...[...selection.tiles].map((key): Box => ({ min: placeOf(key), size: [1, 1, 1] })),
      ...hull.hardpoints.filter(({ id }) => selection.ids.has(id)).map((item) => hardpointBoxes(item).base),
      ...hull.thrusters.filter(({ id }) => selection.ids.has(id)).map(thrusterBox),
    ])
  }

  /** The handle to pull the selected tiles out of the hull with, or to push them in. */
  get handle(): { box: Box; side: Side } | null {
    this.follow()
    const isPulled = this.act?.type === 'extrude'
    if ((!this.isSelecting && !isPulled) || this.selection.tiles.size === 0) return null
    const { min, size } = boxAroundAll(
      [...this.selection.tiles].map((key) => ({ min: placeOf(key), size: [1, 1, 1] })),
    )!
    const axis = axisOf(this.facing)
    const isUp = SIDES[this.facing][axis] > 0
    const [x, y, z] = min.map((value, i) => {
      if (i !== axis) return value + size[i] / 2 - HANDLE.across / 2
      return isUp ? value + size[i] : value - HANDLE.out
    })
    const [w, h, l] = size.map((_, i) => (i === axis ? HANDLE.out : HANDLE.across))
    return { side: this.facing, box: { min: [x, y, z], size: [w, h, l] } }
  }

  get readout(): string {
    this.follow()
    const { act } = this
    if (act?.type === 'move') return `${act.copy ? 'COPY' : 'MOVE'} ${act.typed.describe(act.by)}`
    if (act?.type === 'extrude') return `EXTRUDE ${act.amount}`
    if (act?.type !== 'box') return ''
    const { size } = this.boxOf(act)
    return `${this.isCutting(act) ? 'CUT ' : ''}${sizeText(size)}`
  }

  get ghosts(): HullGhost[] {
    this.follow()
    const { act, tool, pointer } = this
    if (act?.type === 'box') return this.mirrored(this.boxOf(act), this.isCutting(act))
    if (act?.type === 'carry') return this.carried()?.ghosts.filter(({ ok }) => !ok) ?? []
    if (act || !pointer) return []
    if (tool === 'hardpoint' || tool === 'thruster') return this.attached()?.ghosts ?? []
    const spot = this.drawsBoxes ? this.spotAt(pointer) : null
    if (!spot) return []
    const min = this.cellAt(spot, pointer.ctrl)
    return this.mirrored({ min, size: [1, 1, 1] }, pointer.ctrl)
  }

  private get drawsBoxes(): boolean {
    return this.tool === 'box' || this.tool === 'slag'
  }

  /** What a click would select or paint. */
  get hovered(): Thing | null {
    this.follow()
    if (this.act || !this.pointer) return null
    if (this.tool === 'wall') return pickTile(tilesOf(this.work.hull), this.pointer.ray)
    return this.tool === 'select' ? this.thingAt(this.pointer) : null
  }

  setTool(tool: HullTool, { size = this.size, part = this.part }: { size?: HardpointSize; part?: string } = {}): void {
    this.cancel()
    Object.assign(this, { tool, size, part })
    this.version++
  }

  toggleMirror(): void {
    this.mirror = this.mirror === null ? mirrorPlane(this.work.hull) : null
    this.version++
  }

  move(pointer: Pointer): void {
    this.follow()
    this.pointer = pointer
    this.version++
    const { act } = this
    if (act?.type === 'box' && !act.depth) act.end = this.cellIn(act, pointer)
    else if (act?.type === 'paint') this.paint(act, pointer)
    else this.refresh()
  }

  /** The pointer has left the picture. */
  leave(): void {
    this.pointer = null
    this.version++
  }

  down(pointer: Pointer): void {
    this.move(pointer)
    this.isUsed = true
    if (this.act) {
      this.confirm()
      return
    }
    if (this.drawsBoxes) {
      const spot = this.spotAt(pointer)
      if (!spot) return
      const start = this.cellAt(spot, pointer.ctrl)
      this.act = { type: 'box', side: spot.side, cuts: pointer.ctrl, start, end: start, depth: null }
    } else if (this.tool === 'wall') {
      const act: Act = { type: 'paint', preview: { hull: this.work.hull, selection: this.chosen }, last: null }
      this.act = act
      this.paint(act, pointer)
    } else if (this.tool === 'select') this.isUsed = false
    else this.place()
  }

  up(pointer: Pointer): void {
    const { act } = this
    if (act?.type === 'box' && !act.depth) {
      this.move(pointer)
      this.liftBox(act, pointer)
    } else if (act?.type === 'paint') this.confirm()
    else if (act && 'held' in act && act.held) {
      this.move(pointer)
      if (!this.confirm()) this.cancel()
    } else if (!this.isUsed) this.pick(pointer)
    this.isUsed = false
  }

  grab(pointer: Pointer): boolean {
    if (!this.isSelecting) return false
    if (this.isOnHandle(pointer)) {
      this.startExtrude({ held: true, from: pointer })
      return true
    }
    const thing = this.thingAt(pointer)
    if (!thing || 'tile' in thing) return false
    this.choose({ tiles: new Set(), ids: new Set([thing.id]) })
    this.act = { type: 'carry', id: thing.id, held: true }
    return true
  }

  select(ids: Iterable<string>): void {
    this.follow()
    this.choose({ tiles: new Set(), ids: new Set(ids) })
  }

  doubleClick(pointer: Pointer): void {
    this.follow()
    const isPainting = this.tool === 'wall'
    const spot =
      (this.tool === 'select' || isPainting) && !this.act ? pickTile(tilesOf(this.work.hull), pointer.ray) : null
    if (!spot) return
    this.facing = spot.side
    const region = flatRegion(tilesOf(this.work.hull), spot.tile, spot.side)
    if (isPainting) {
      const faces = new Set([...region].map((tile) => faceKey(tile, spot.side)))
      return this.apply({ hull: setWall(this.work.hull, faces, this.wallMm, this.mirror), selection: this.chosen })
    }
    this.choose(
      pointer.shift
        ? { ...this.chosen, tiles: new Set([...this.chosen.tiles, ...region]) }
        : { tiles: region, ids: new Set() },
    )
  }

  /** Selects everything whose middle is in the frame. */
  selectWithin(frame: Frame): void {
    this.follow()
    const { hull } = this.work
    const all = tilesOf(hull)
    /** Whether one of a tile's sides can be seen, instead of being behind something else. */
    const isSeen = (key: number) =>
      ALL_SIDES.some((side) => {
        if (all.has(key + STEP[side])) return false
        const place = placeOf(key)
        const [x, y, z] = place.map((value, axis) => value + 0.5 + SIDES[side][axis] / 2)
        const hit = pickTile(all, frame.rayTo({ x, y, z }))
        return hit?.tile === key && hit.side === side
      })
    const tiles = [...all.keys()].filter(
      (key) => frame.has(middleOf({ min: placeOf(key), size: [1, 1, 1] })) && (this.xray || isSeen(key)),
    )
    const ids = [
      ...hull.hardpoints.filter((item) => frame.has(middleOf(padOf(hull, item)))),
      ...hull.thrusters.filter((item) => frame.has(middleOf(thrusterBox(item)))),
    ].map(({ id }) => id)
    const before = frame.isMore ? this.chosen : NOTHING
    if (tiles.length > 0) this.facing = frame.facing
    this.choose({ tiles: new Set([...before.tiles, ...tiles]), ids: new Set([...before.ids, ...ids]) })
  }

  key(key: string, held: Held = {}): boolean {
    this.follow()
    const { act } = this
    if (act) {
      if (key === 'Enter') this.confirm()
      else if (key === 'Escape') this.cancel()
      else if (!this.type(act, key, held)) return false
      this.refresh()
      return true
    }
    if (held.ctrl) {
      if (key !== 'i') return false
      this.invert()
      return true
    }
    if (key === 'a') this.choose(held.alt ? NOTHING : selectAll(this.work.hull))
    else if (key === 'z' && held.alt) this.xray = !this.xray
    else if (held.alt) return false
    else if (key === 'b' || key === 'w') this.setTool('select')
    else if (key === 'g') this.startMove(false)
    else if (key === 'd' && held.shift) this.startMove(true)
    else if (key === 'e') this.startExtrude({ held: false })
    else if (key === 'r' || key in TURN_KEYS) this.turn(TURN_KEYS[key])
    else if (key === 'x' || key === 'Delete') this.remove()
    else if (key === 'Escape') this.cancel()
    else return false
    this.version++
    return true
  }

  /** Takes back what is being done, or puts the tool away, or lets go of the selection. Returns whether there was any of that. */
  cancel(): boolean {
    this.follow()
    this.version++
    if (this.act) this.act = null
    else if (this.tool !== 'select') this.tool = 'select'
    else if (!isEmpty(this.chosen)) this.chosen = NOTHING
    else return false
    return true
  }

  /** Does what is being shown. Returns false if that can't be done. */
  confirm(): boolean {
    this.follow()
    const { act } = this
    if (!act) return false
    if (act.type === 'carry') {
      const carried = this.carried()
      if (!carried) return false
      this.apply(carried)
    } else if (act.type === 'box') {
      const { hull } = this.work
      const { mirror } = this
      const box = this.boxOf(act)
      const changed = this.isCutting(act)
        ? carveBox(hull, box, mirror)
        : fillBox(hull, box, mirror, this.tool === 'slag' ? 'slag' : null)
      this.apply({ hull: act.depth?.tiles === 0 ? hull : changed, selection: this.chosen })
    } else this.apply(act.preview)
    return true
  }

  /** The walls that are selected: the side that was clicked if all the tiles have one there, or else all their sides. */
  private get walls(): Set<number> {
    const tiles = tilesOf(this.hull)
    const selected = [...this.selection.tiles]
    const isOpen = (key: number) => !tiles.has(key + STEP[this.facing])
    return selected.every(isOpen) ? new Set(selected.map((key) => faceKey(key, this.facing))) : facesOf(selected)
  }

  /**
   * The thickness of the selected walls, or of the whole hull if nothing is selected. Null if they aren't all the same, and 0 if
   * all of it is slag.
   */
  get wallOfSelection(): number | null {
    const { hull } = this
    if (this.walls.size === 0) return hull.wallMm
    const tiles = tilesOf(hull)
    const walls = [...this.walls].filter((face) => tiles.get(tileOfFace(face)) !== 'slag')
    if (walls.length === 0) return 0
    const outside = walls.filter((face) => !tiles.has(tileOfFace(face) + STEP[sideOfFace(face)]))
    const thick = new Set(
      (outside.length > 0 ? outside : walls).map((face) => wallAt(hull, tileOfFace(face), sideOfFace(face))),
    )
    return thick.size === 1 ? [...thick][0] : null
  }

  setWallOfSelection(wallMm: number): void {
    const { walls, selection } = this
    this.apply({ hull: setWall(this.work.hull, walls.size > 0 ? walls : null, wallMm, this.mirror), selection })
  }

  coatAll(wallMm: number): void {
    this.apply({ hull: coatAll(this.work.hull, wallMm), selection: this.selection })
  }

  private apply({ hull, selection }: Edited): void {
    this.act = null
    this.chosen = selection
    if (hull !== this.work.hull) this.work.change({ hull })
    this.follow()
    this.version++
  }

  private choose(selection: Selection): void {
    this.chosen = isEmpty(selection) ? NOTHING : selection
    this.version++
  }

  private pick(pointer: Pointer): void {
    const thing = this.thingAt(pointer)
    if (!thing) {
      if (!pointer.shift) this.choose(NOTHING)
      return
    }
    if ('tile' in thing) this.facing = thing.side
    if (!pointer.shift) {
      const tiles = 'tile' in thing ? [thing.tile] : []
      return this.choose({ tiles: new Set(tiles), ids: new Set('id' in thing ? [thing.id] : []) })
    }
    const next = { tiles: new Set(this.chosen.tiles), ids: new Set(this.chosen.ids) }
    if ('tile' in thing) toggle(next.tiles, thing.tile)
    else toggle(next.ids, thing.id)
    this.choose(next)
  }

  private isOnHandle({ ray }: Pointer): boolean {
    const { handle } = this
    return handle !== null && pickBox(handle.box, ray) !== null
  }

  /** The tile, hardpoint or thruster under the pointer. */
  private thingAt({ ray }: Pointer): Thing | null {
    const { hull } = this.work
    const tile = pickTile(tilesOf(hull), ray)
    let nearest = tile?.distance ?? Infinity
    let thing: Thing | null = tile
    const boxes = [
      ...hull.hardpoints.map((item) => ({ id: item.id, box: padOf(hull, item) })),
      ...hull.thrusters.map((item) => ({ id: item.id, box: thrusterBox(item) })),
    ]
    for (const { id, box } of boxes) {
      const hit = pickBox(box, ray)
      if (hit && hit.distance < nearest) [nearest, thing] = [hit.distance, { id }]
    }
    return thing
  }

  /** The height of the ground, which is always right under the hull. */
  get ground(): number {
    return boxAround(tilesOf(this.work.hull)).min[1]
  }

  /** The wall under the pointer, or else the ground, as if there were tiles below it. */
  private spotAt({ ray }: Pointer): Spot | null {
    const hit = pickTile(tilesOf(this.work.hull), ray)
    if (hit) return hit
    const point = onPlane(ray, 1, this.ground)
    if (!point) return null
    const [x, z] = [Math.floor(point.x), Math.floor(point.z)]
    const { across, along } = largestOf(this.work.hull)
    if (Math.abs(x) > across || Math.abs(z) > along) return null
    return { tile: tileKey([x, this.ground - 1, z]), side: 'top', point }
  }

  /** Where the next tile goes: in front of the wall, or into it. */
  private cellAt({ tile, side }: Spot, cuts: boolean): TileAt {
    const [x, y, z] = placeOf(tile)
    const way = SIDES[side]
    return cuts ? [x, y, z] : [x + way[0], y + way[1], z + way[2]]
  }

  /** The other end of the floor of a box: where the pointer is in the plane of the wall. */
  private cellIn({ side, start, cuts }: Extract<Act, { type: 'box' }>, { ray }: Pointer): TileAt {
    const axis = axisOf(side)
    const isUp = SIDES[side][axis] > 0
    const wall = start[axis] + (isUp === cuts ? 1 : 0)
    const point = onPlane(ray, axis, wall)
    if (!point) return start
    const [x, y, z] = toArray(point).map((value, i) => (i === axis ? start[i] : Math.floor(value)))
    return [x, y, z]
  }

  /** The button was let go of after drawing the floor of a box. A mere click makes a single tile. */
  private liftBox(act: Extract<Act, { type: 'box' }>, pointer: Pointer): void {
    if (act.start.every((value, axis) => value === act.end[axis])) {
      this.confirm()
      return
    }
    const [x, y, z] = act.end.map((value) => value + 0.5)
    act.depth = { from: pointer, middle: { x, y, z }, typed: new Typed(), tiles: act.cuts ? -1 : 1 }
  }

  private isCutting({ cuts, depth }: Extract<Act, { type: 'box' }>): boolean {
    return depth ? depth.tiles < 0 : cuts
  }

  private boxOf({ side, start, end, cuts, depth }: Extract<Act, { type: 'box' }>): Box {
    const axis = axisOf(side)
    const way = SIDES[side][axis]
    const tiles = depth?.tiles ?? (cuts ? -1 : 1)
    // The first layer in front of the wall. A box that goes into the hull begins one behind it.
    const front = cuts ? start[axis] + way : start[axis]
    const layers = [front + (tiles > 0 ? 0 : -way), front + (tiles > 0 ? tiles - 1 : tiles) * way]
    const from = start.map((value, i) => (i === axis ? Math.min(...layers) : Math.min(value, end[i])))
    const to = start.map((value, i) => (i === axis ? Math.max(...layers) : Math.max(value, end[i])))
    return {
      min: [from[0], from[1], from[2]],
      size: [to[0] - from[0] + 1, to[1] - from[1] + 1, to[2] - from[2] + 1],
    }
  }

  private mirrored(box: Box, cuts: boolean): HullGhost[] {
    const ghost: HullGhost = { type: 'box', box, cuts, ok: true }
    const { mirror } = this
    if (mirror === null) return [ghost]
    const min: TileAt = [mirror + 1 - box.min[0] - box.size[0], box.min[1], box.min[2]]
    return min[0] === box.min[0] ? [ghost] : [ghost, { ...ghost, box: { ...box, min } }]
  }

  private paint(act: Extract<Act, { type: 'paint' }>, { ray }: Pointer): void {
    const { hull, selection } = act.preview
    const spot = pickTile(tilesOf(hull), ray)
    const face = spot && faceKey(spot.tile, spot.side)
    if (face === null || face === act.last) return
    act.last = face
    act.preview = { selection, hull: setWall(hull, new Set([face]), this.wallMm, this.mirror) }
  }

  /** What the pointer would attach to the hull: a new hardpoint or thruster, or the one with this id. */
  private attached(id = ''): (Edited & { ghosts: HullGhost[] }) | null {
    const { hull } = this.work
    const spot = this.pointer && pickTile(tilesOf(id ? without(hull, id) : hull), this.pointer.ray)
    if (!spot) return null
    const known = [...hull.hardpoints, ...hull.thrusters].find((item) => item.id === id)
    const isThruster = known ? 'part' in known : this.tool === 'thruster'
    const fixture: Fixture = isThruster
      ? {
          type: 'thruster',
          item: putThruster(hull, { part: known && 'part' in known ? known.part : this.part, id }, spot).item,
        }
      : {
          type: 'hardpoint',
          item: putHardpoint(hull, { size: known && 'size' in known ? known.size : this.size, id }, spot).item,
        }
    const { hull: next, put } = attach(hull, fixture, this.mirror)
    return {
      hull: next,
      selection: {
        tiles: new Set(),
        ids: new Set(put.flatMap(({ item, problem }) => (problem ? [] : [item.item.id]))),
      },
      ghosts: put.map(({ item, problem }): HullGhost => ({ ...item, ok: !problem })),
    }
  }

  private place(): void {
    const attached = this.attached()
    if (attached?.ghosts[0].ok) this.apply({ hull: attached.hull, selection: this.chosen })
  }

  /** The hull with the hardpoint or thruster that is being carried in its new place, or null if it can't go there. */
  private carried(): (Edited & { ghosts: HullGhost[] }) | null {
    if (this.act?.type !== 'carry') return null
    const attached = this.attached(this.act.id)
    return attached?.ghosts[0].ok ? { ...attached, selection: this.chosen } : null
  }

  private startMove(copy: boolean): void {
    const { selection } = this
    if (isEmpty(selection)) return
    const [only] = selection.ids
    if (selection.tiles.size === 0 && selection.ids.size === 1 && !copy) {
      this.act = { type: 'carry', id: only, held: false }
    } else {
      const typed = new Typed()
      const preview = { hull: this.work.hull, selection }
      this.act = { type: 'move', copy, ...this.held(), typed, preview, by: [0, 0, 0] }
    }
    this.refresh()
  }

  private startExtrude({ held, from = this.pointer ?? NOWHERE }: { held: boolean; from?: Pointer }): void {
    const { selection } = this
    if (selection.tiles.size === 0) return
    const preview = { hull: this.work.hull, selection }
    this.act = { type: 'extrude', held, ...this.held(), from, typed: new Typed(), preview, amount: 0 }
    this.refresh()
  }

  /** Where the pointer is now, and the middle of what is selected. */
  private held(): { from: Pointer; middle: Vec3 } {
    return { from: this.pointer ?? NOWHERE, middle: middleOf(this.selectedBox!) }
  }

  private type(act: Act, key: string, held: Held): boolean {
    if (act.type === 'move') return act.typed.key(key, held)
    if (act.type === 'extrude') return act.typed.key(key)
    if (act.type === 'box') return act.depth?.typed.key(key) ?? false
    if (act.type === 'carry' && !act.held && 'xyz'.includes(key)) {
      // Once it has to keep to an axis, it moves like everything else.
      const typed = new Typed()
      typed.key(key, held)
      const preview = { hull: this.work.hull, selection: this.chosen }
      this.act = { type: 'move', copy: false, ...this.held(), typed, preview, by: [0, 0, 0] }
      return true
    }
    return false
  }

  /** Works out again what is being done, after the pointer has moved or something was typed. */
  private refresh(): void {
    this.version++
    const { act, mirror } = this
    const now = this.pointer ?? NOWHERE
    const { hull } = this.work
    if (act?.type === 'move') {
      act.by = act.typed.move(act.from, now, act.middle)
      act.preview = moveSelection(hull, this.chosen, act.by, { copy: act.copy, mirror })
    } else if (act?.type === 'extrude') {
      act.amount = act.typed.number ?? outwards(act.from, now, act.middle, this.facing)
      act.preview = extrude(hull, this.chosen, this.facing, act.amount, mirror)
    } else if (act?.type === 'box' && act.depth) {
      const { depth } = act
      const by = outwards(depth.from, now, depth.middle, act.side)
      // One tile deep to begin with, and never none at all.
      const pulled = act.cuts ? (by <= 0 ? by - 1 : by) : by >= 0 ? by + 1 : by
      depth.tiles = depth.typed.number ?? pulled
    }
  }

  /** Turns the selected tiles, usually around the line of sight. */
  private turn(axis: Axis = (this.pointer ?? NOWHERE).view.axis): void {
    const { selection } = this
    if (selection.tiles.size === 0) return
    this.apply(turnSelection(this.work.hull, selection, axis, { copy: false, mirror: this.mirror }))
  }

  private remove(): void {
    if (isEmpty(this.selection)) return
    this.apply({ hull: removeSelection(this.work.hull, this.selection, this.mirror), selection: NOTHING })
  }

  private invert(): void {
    const all = selectAll(this.work.hull)
    this.choose({
      tiles: new Set([...all.tiles].filter((key) => !this.chosen.tiles.has(key))),
      ids: new Set([...all.ids].filter((id) => !this.chosen.ids.has(id))),
    })
  }
}

/** How far the pointer has gone out from a wall. */
const outwards = (from: Pointer, now: Pointer, middle: Vec3, side: Side): number =>
  along(from, now, middle, axisOf(side)) * SIDES[side][axisOf(side)] + 0

/** How far a wall stands out from its tile, in tiles. */
export const plateAt = (hull: Hull, tile: number, side: Side): number => wallAt(hull, tile, side) / 1000 / TILE_M

/** The sides of tiles that hardpoints and thrusters stand on. The armour stays flat there. */
export function facesHeld(hull: Hull): Set<number> {
  const tiles = tilesOf(hull)
  const held = hull.hardpoints.flatMap((item) =>
    boxTiles(hardpointBoxes(item).base).map((at) => faceKey(tileKey(at), item.side)),
  )
  const against = hull.thrusters.flatMap((item) => {
    const { min, size } = thrusterBox(item)
    return boxTiles({ min: [min[0], min[1], min[2] - 1], size: [size[0], size[1], 1] }).map((at) =>
      faceKey(tileKey(at), 'back'),
    )
  })
  return new Set([...held, ...against].filter((face) => tiles.has(tileOfFace(face))))
}

/** The plate that shows where a hardpoint is. */
export function padOf(hull: Hull, hardpoint: Hull['hardpoints'][number]): Box {
  const { base } = hardpointBoxes(hardpoint)
  const axis = axisOf(hardpoint.side)
  const isUp = SIDES[hardpoint.side][axis] > 0
  const out = plateAt(hull, tileKey(hardpoint.at), hardpoint.side)
  const [x, y, z] = base.min.map((value, i) => (i === axis ? (isUp ? value + 1 + out : value - PAD - out) : value))
  const [w, h, l] = base.size.map((value, i) => (i === axis ? PAD : value))
  return { min: [x, y, z], size: [w, h, l] }
}

const without = (hull: Hull, id: string): Hull => ({
  ...hull,
  hardpoints: hull.hardpoints.filter((item) => item.id !== id),
  thrusters: hull.thrusters.filter((item) => item.id !== id),
})

function toggle<T>(set: Set<T>, value: T): void {
  if (!set.delete(value)) set.add(value)
}
