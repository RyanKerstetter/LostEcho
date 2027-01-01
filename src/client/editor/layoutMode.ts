import { getPart } from '../../sim/components/parts.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'
import {
  type Axes,
  type Hull,
  type Layout,
  type Mount,
  mountedBox,
  partBox,
  type PlacedPart,
  rootsOf,
  tilesOf,
  turnedSize,
} from '../../sim/ships/blueprint.ts'
import { mountProblem, partProblem } from '../../sim/ships/checks.ts'
import { add, type Box, boxAround, SIDES, type TileAt, tileKey, TILE_M } from '../../sim/ships/tiles.ts'
import {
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
import { nearestFit } from './hullEdit.ts'
import { plateAt } from './hullMode.ts'
import {
  addMount,
  addPart,
  hardpointUnder,
  isAbove,
  type Layer,
  moveParts,
  putMount,
  putPart,
  removeParts,
  rename,
  turnedAxes,
  turnParts,
} from './layoutEdit.ts'
import { type Axis, pickBox, TURN_KEYS } from './pick.ts'
import type { Workspace } from './workspace.ts'

/** The tools for putting components into a hull, without anything that depends on how it is shown. */

/** Something that shows what a click would do. */
export type LayoutGhost = ({ type: 'part'; item: PlacedPart } | { type: 'mount'; item: Mount }) & { ok: boolean }

/** What is being done right now. `held` means by dragging. */
type Act =
  | {
      type: 'move'
      copy: boolean
      held: boolean
      from: Pointer
      middle: Vec3
      typed: Typed
      by: TileAt
      /** The quarter turns it got on the way, each around one axis. */
      turns: Axis[]
      preview: Edited
    }
  /** Something from one hardpoint that goes to the one under the pointer. */
  | { type: 'carry'; id: string; held: boolean }

interface Edited {
  layout: Layout
  ids: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()

export class LayoutMode implements Tools {
  /** The part that every click places another one of. */
  placing: string | null = null
  /** The one layer that shows, or null for all of them. */
  layer: Layer | null = null
  /** Goes up with every change to what is shown, apart from changes to the design itself. */
  version = 0

  private readonly work: Workspace
  private pointer: Pointer | null = null
  /** The side that the player looks at, also after the pointer has gone. */
  private view = NOWHERE.view
  private act: Act | null = null
  private chosen: ReadonlySet<string> = NONE
  private readonly hidden = new Set<string>()
  /** The way the next component lies. */
  private axes: Axes = 'xyz'
  private turned = false
  private known: Layout
  private knownShip: string
  /** The button was pressed for something else than selecting. */
  private isUsed = false

  constructor(work: Workspace) {
    this.work = work
    this.known = work.layout
    this.knownShip = work.ship.id
  }

  /** Keeps up with changes that were made without these tools. */
  private follow(): void {
    const { layout, ship } = this.work
    if (layout === this.known) return
    if (ship.id !== this.knownShip) {
      this.hidden.clear()
      this.layer = null
    }
    this.known = layout
    this.knownShip = ship.id
    this.act = null
    const ids = new Set([...layout.parts, ...layout.mounts].map(({ id }) => id))
    // The next one with the same name shows again.
    for (const id of this.hidden) if (!ids.has(id)) this.hidden.delete(id)
    this.choose([...this.chosen].filter((id) => ids.has(id)))
  }

  private get base(): Layout {
    return this.work.layout
  }

  /** The layout as it would be if you clicked now. */
  get layout(): Layout {
    this.follow()
    const { act, base } = this
    if (act?.type === 'carry') return this.carried()?.layout ?? base
    return act?.preview.layout ?? base
  }

  get selection(): ReadonlySet<string> {
    this.follow()
    return this.act?.type === 'move' ? this.act.preview.ids : this.chosen
  }

  get isBusy(): boolean {
    this.follow()
    return this.act !== null
  }

  readonly isStroking = false

  get isSelecting(): boolean {
    this.follow()
    return !this.placing && !this.act
  }

  get selectedBox(): Box | null {
    const { selection } = this
    return boxAroundAll(this.boxes().flatMap(({ id, box }) => (selection.has(id) ? [box] : [])))
  }

  get readout(): string {
    this.follow()
    const { act } = this
    if (act?.type === 'move') return `${act.copy ? 'COPY' : 'MOVE'} ${act.typed.describe(act.by)}`
    const part = this.placing && getPart(this.placing)
    return part && part.goes === 'inside' ? sizeText(turnedSize(part, this.axes)) : ''
  }

  /** The number of the layer that shows, counted from the outside in. */
  get layerText(): string {
    this.follow()
    if (!this.layer) return 'ALL'
    const { axis, index, up } = this.layer
    const { min, size } = boxAround(tilesOf(this.work.hull))
    return `${up ? min[axis] + size[axis] - index : index - min[axis] + 1} / ${size[axis]}`
  }

  get ghosts(): LayoutGhost[] {
    this.follow()
    const { act, pointer, placing } = this
    if (!pointer) return []
    if (act?.type === 'carry') {
      const ghost = this.carriedTo()
      return ghost && !ghost.ok ? [ghost] : []
    }
    const ghost = placing && !act ? this.placedAt(pointer, placing) : null
    return ghost ? [ghost] : []
  }

  /** The hardpoints that are free for what is being placed. */
  get fitting(): Set<string> {
    const { placing, base } = this
    const { hull } = this.work
    if (!placing || getPart(placing).goes === 'inside') return new Set()
    const free = hull.hardpoints.filter(({ id }) => !putMount(hull, base, { part: placing, turned: false }, id).problem)
    return new Set(free.map(({ id }) => id))
  }

  get hovered(): string | null {
    this.follow()
    return this.act || this.placing || !this.pointer ? null : this.thingAt(this.pointer)
  }

  /** Whether a component can be seen, and so clicked on. */
  isShown(id: string): boolean {
    const part = this.base.parts.find((item) => item.id === id)
    const mount = this.base.mounts.find((item) => item.id === id)
    const box = part ? partBox(part) : mount && boxOfMount(this.work.hull, mount)
    return this.isBoxShown(id, box)
  }

  /** Whether the player has hidden it. It is still there, so its outline shows. */
  isHidden(id: string): boolean {
    return this.hidden.has(id)
  }

  private isBoxShown(id: string, box: Box | null | undefined): boolean {
    return !this.hidden.has(id) && (!this.layer || !box || !isAbove(box, this.layer))
  }

  /** What can be seen of how far things on hardpoints reach into the hull. */
  roots({ mounts } = this.layout): { id: string; part: string; box: Box }[] {
    return mounts.flatMap((item) =>
      rootsOf(this.work.hull, item)
        .filter((box) => this.isBoxShown(item.id, box))
        .map((box) => ({ id: item.id, part: item.part, box })),
    )
  }

  place(part: string | null): void {
    this.cancelAct()
    this.placing = part
    this.axes = 'xyz'
    this.turned = false
    this.version++
  }

  select(ids: Iterable<string>): void {
    this.follow()
    this.choose(ids)
  }

  /** Shows one layer further in, or further out if `by` is negative. Outside of the first one there are all of them. */
  stepLayer(by: 1 | -1): void {
    this.version++
    const { min, size } = boxAround(tilesOf(this.work.hull))
    const { axis, up } = this.layer ?? this.view
    const last = min[axis] + size[axis] - 1
    if (!this.layer) {
      if (by > 0) this.layer = { axis, up, index: up ? last : min[axis] }
      return
    }
    const index = this.layer.index + (up ? -by : by)
    if (up ? index > last : index < min[axis]) this.layer = null
    else this.layer = { axis, up, index: Math.max(min[axis], Math.min(last, index)) }
  }

  move(pointer: Pointer): void {
    this.follow()
    this.pointer = pointer
    this.view = pointer.view
    this.refresh()
  }

  leave(): void {
    this.pointer = null
    this.version++
  }

  down(pointer: Pointer): void {
    this.move(pointer)
    this.isUsed = true
    if (this.act) this.confirm()
    else if (this.placing) {
      const ghost = this.placedAt(pointer, this.placing)
      if (!ghost?.ok) return
      const added = ghost.type === 'part' ? addPart(this.base, ghost.item) : addMount(this.base, ghost.item)
      this.apply({ layout: added.layout, ids: new Set([added.id]) })
    } else this.isUsed = false
  }

  up(pointer: Pointer): void {
    if (this.act?.held) {
      this.move(pointer)
      if (!this.confirm()) this.cancel()
    } else if (!this.isUsed) this.pick(pointer)
    this.isUsed = false
  }

  grab(pointer: Pointer): boolean {
    if (this.placing || this.act) return false
    const id = this.thingAt(pointer)
    if (!id) return false
    if (!this.chosen.has(id)) this.choose([id])
    this.startMove({ copy: false, held: true }, pointer)
    return true
  }

  doubleClick(_pointer: Pointer): void {}

  /** Selects everything whose middle is in the frame. */
  selectWithin(frame: Frame): void {
    this.follow()
    const inside = this.boxes().filter(({ box }) => frame.has(middleOf(box)))
    this.choose([...(frame.isMore ? this.chosen : []), ...inside.map(({ id }) => id)])
  }

  key(key: string, held: Held = {}): boolean {
    this.follow()
    const { act } = this
    if (act) {
      if (key === 'Enter') this.confirm()
      else if (key === 'Escape') this.cancel()
      else if (key === 'r' || key in TURN_KEYS) this.turn(TURN_KEYS[key])
      else if (act.type !== 'move' || !act.typed.key(key, held)) return false
      this.refresh()
      return true
    }
    const all = [...this.base.parts, ...this.base.mounts].map(({ id }) => id)
    if (held.ctrl) {
      if (key !== 'i') return false
      this.choose(all.filter((id) => !this.chosen.has(id)))
      return true
    }
    if (key === 'a') this.choose(held.alt ? [] : all.filter((id) => this.isShown(id)))
    else if (key === 'h' && held.alt) this.showAll()
    else if (key === 'h') this.hide()
    else if (held.alt) return false
    else if (key === 'g') this.startMove({ copy: false, held: false })
    else if (key === 'd' && held.shift) this.startMove({ copy: true, held: false })
    else if (key === 'r' || key in TURN_KEYS) this.turn(TURN_KEYS[key])
    else if (key === 'x' || key === 'Delete') {
      this.apply({ layout: removeParts(this.base, this.chosen), ids: NONE })
    } else if (key === 'PageDown') this.stepLayer(1)
    else if (key === 'PageUp') this.stepLayer(-1)
    else if (key === 'Escape') this.cancel()
    else return false
    return true
  }

  /** Takes back what is being done, or puts the component away, or lets go of the selection. Returns whether there was any of that. */
  cancel(): boolean {
    this.follow()
    this.version++
    if (this.cancelAct()) return true
    if (this.placing) this.placing = null
    else if (this.chosen.size > 0) this.chosen = NONE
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
      return true
    }
    // What is dropped with the pointer has to fit. The keyboard is for those who know what they are doing.
    if (act.held && !this.fits(act.preview)) return false
    this.apply(act.preview)
    return true
  }

  rename(id: string, label: string): void {
    this.apply({ layout: rename(this.base, id, label), ids: this.chosen })
  }

  private cancelAct(): boolean {
    const wasBusy = this.act !== null
    this.act = null
    return wasBusy
  }

  private apply({ layout, ids }: Edited): void {
    this.act = null
    if (layout !== this.work.layout) this.work.change({ layout })
    this.known = layout
    this.choose(ids)
  }

  private choose(ids: Iterable<string>): void {
    const next = new Set(ids)
    this.chosen = next.size > 0 ? next : NONE
    this.version++
  }

  private pick(pointer: Pointer): void {
    const id = this.thingAt(pointer)
    if (!pointer.shift) return this.choose(id ? [id] : [])
    if (!id) return
    const next = new Set(this.chosen)
    if (!next.delete(id)) next.add(id)
    this.choose(next)
  }

  /** Everything that can be clicked on. */
  private boxes(): { id: string; box: Box }[] {
    const { base, work } = this
    return [
      ...base.parts.map((item) => ({ id: item.id, box: partBox(item) })),
      ...base.mounts.flatMap((item) => {
        const box = boxOfMount(work.hull, item)
        return box ? [{ id: item.id, box }] : []
      }),
    ].filter(({ id }) => this.isShown(id))
  }

  private thingAt({ ray }: Pointer): string | null {
    let nearest = Infinity
    let found: string | null = null
    for (const { id, box } of [...this.boxes(), ...this.roots(this.base)]) {
      const hit = pickBox(box, ray)
      if (hit && hit.distance < nearest) [nearest, found] = [hit.distance, id]
    }
    return found
  }

  /** Where a new component would go. */
  private placedAt({ ray }: Pointer, part: string): LayoutGhost | null {
    const { hull } = this.work
    if (getPart(part).goes === 'inside') {
      const put = putPart(hull, this.base, { part, axes: this.axes }, ray, this.layer)
      return put && { type: 'part', item: put.item, ok: !put.problem }
    }
    const hardpoint = hardpointUnder(hull, part, ray)
    if (!hardpoint) return null
    const { item, problem } = putMount(hull, this.base, { part, turned: this.turned }, hardpoint)
    return { type: 'mount', item, ok: !problem }
  }

  /** Where something on a hardpoint is being taken. */
  private carriedTo(): (LayoutGhost & { type: 'mount' }) | null {
    const { act, pointer } = this
    const mount = act?.type === 'carry' ? this.base.mounts.find(({ id }) => id === act.id) : undefined
    const hardpoint = mount && pointer && hardpointUnder(this.work.hull, mount.part, pointer.ray)
    if (!hardpoint) return null
    const { item, problem } = putMount(this.work.hull, this.base, mount, hardpoint)
    return { type: 'mount', item: { ...mount, ...item }, ok: !problem }
  }

  private carried(): Edited | null {
    const ghost = this.carriedTo()
    if (!ghost?.ok) return null
    const mounts = this.base.mounts.map((item) => (item.id === ghost.item.id ? ghost.item : item))
    return { layout: { ...this.base, mounts }, ids: this.chosen }
  }

  private startMove({ copy, held }: { copy: boolean; held: boolean }, from = this.pointer ?? NOWHERE): void {
    const { base, chosen } = this
    const parts = base.parts.filter(({ id }) => chosen.has(id))
    if (parts.length === 0) {
      const [only] = chosen
      if (chosen.size === 1 && !copy) this.act = { type: 'carry', id: only, held }
      return this.refresh()
    }
    this.act = {
      type: 'move',
      copy,
      held,
      from,
      middle: middleOf(boxAroundAll(parts.map(partBox))!),
      typed: new Typed(),
      by: [0, 0, 0],
      turns: [],
      preview: { layout: base, ids: chosen },
    }
    this.refresh()
  }

  /** Works out again what is being done, after the pointer has moved or something was typed. */
  private refresh(): void {
    this.version++
    const { act, base, chosen } = this
    if (act?.type !== 'move') return
    act.by = act.typed.move(act.from, this.pointer ?? NOWHERE, act.middle)
    act.preview = moveParts(base, chosen, act.by, { copy: act.copy })
    for (const axis of act.turns)
      act.preview = { ...act.preview, layout: turnParts(act.preview.layout, act.preview.ids, axis) }
    if (act.held && !this.fits(act.preview)) act.preview = this.slide(act.preview)
  }

  private fits({ layout, ids }: Edited): boolean {
    return layout.parts.every((item) => !ids.has(item.id) || !partProblem(this.work.hull, layout, item))
  }

  /** Moves a single component by another tile if that makes it fit. */
  private slide(edited: Edited): Edited {
    const { layout, ids } = edited
    const item = ids.size === 1 ? layout.parts.find(({ id }) => ids.has(id)) : undefined
    if (!item) return edited
    const put = nearestFit(
      item.at,
      [1, 1, 1],
      (at): PlacedPart => ({ ...item, at }),
      (moved) => partProblem(this.work.hull, layout, moved),
    )
    return put.problem
      ? edited
      : { ids, layout: { ...layout, parts: layout.parts.map((other) => (other === item ? put.item : other)) } }
  }

  /** Whether there is anything to turn. */
  get canTurn(): boolean {
    this.follow()
    return this.placing !== null || this.chosen.size > 0
  }

  /** Turns what is about to be placed, or is being moved, or else the selection. Usually around the line of sight. */
  turn(axis: Axis = this.view.axis): void {
    this.follow()
    const { act } = this
    if (act?.type === 'move') {
      act.turns.push(axis)
      return this.refresh()
    }
    if (act) return
    if (this.placing) {
      this.axes = turnedAxes(this.axes, axis)
      this.turned = !this.turned
      this.version++
      return
    }
    if (this.chosen.size === 0) return
    const turned: Edited = { layout: turnParts(this.base, this.chosen, axis), ids: this.chosen }
    this.apply(this.fits(turned) ? turned : this.slide(turned))
  }

  /** Hides what is selected, but not what was only just placed: H is right beside the keys that turn the next one. */
  private hide(): void {
    if (this.placing) return
    for (const id of this.chosen) this.hidden.add(id)
    this.choose([])
  }

  get hiddenCount(): number {
    this.follow()
    return this.hidden.size
  }

  showAll(): void {
    this.hidden.clear()
    this.version++
  }
}

/** The space that something on a hardpoint takes up, on top of the armour, which need not be whole tiles. */
export function boxOfMount(hull: Hull, { part, hardpoint, turned }: Mount): Box | null {
  const under = hull.hardpoints.find(({ id }) => id === hardpoint)
  if (!under) return null
  const { centre, size } = mountedBox(under, getPart(part), turned, TILE_M)
  const [x, y, z] = add(centre, SIDES[under.side], plateAt(hull, tileKey(under.at), under.side))
  return { size, min: [x - size[0] / 2, y - size[1] / 2, z - size[2] / 2] }
}

/** Whether something of a layout is where it can't be. */
export const isWrong = (hull: Hull, layout: Layout, id: string): boolean => {
  const part = layout.parts.find((item) => item.id === id)
  if (part) return partProblem(hull, layout, part) !== null
  const mount = layout.mounts.find((item) => item.id === id)
  return mount !== undefined && mountProblem(hull, layout, mount) !== null
}
