import { getPart } from '../../sim/components/parts.ts'
import { type Config, partBox, thrusterBox } from '../../sim/ships/blueprint.ts'
import { canCool } from '../../sim/ships/config.ts'
import type { Box } from '../../sim/ships/tiles.ts'
import { togglePart } from './configEdit.ts'
import type { Pointer, Tools } from './gestures.ts'
import { boxOfMount } from './layoutMode.ts'
import { pickBox } from './pick.ts'
import type { Workspace } from './workspace.ts'

export type Page = 'coolant' | 'power' | 'start'

/** Everything on a ship that a configuration can be about, with the space it takes up. */
export function fittings({ hull, layout }: Workspace): { id: string; part: string; box: Box }[] {
  return [
    ...hull.thrusters.map((item) => ({ id: item.id, part: item.part, box: thrusterBox(item) })),
    ...(layout?.parts ?? []).map((item) => ({ id: item.id, part: item.part, box: partBox(item) })),
    ...(layout?.mounts ?? []).flatMap((item) => {
      const box = boxOfMount(hull, item)
      return box ? [{ id: item.id, part: item.part, box }] : []
    }),
  ]
}

/** What clicks on the ship do while it is being configured. */
export class ConfigMode implements Tools {
  page: Page = 'coolant'
  /** The component that was clicked last. */
  picked: string | null = null
  version = 0
  readonly isBusy = false
  readonly isSelecting = false
  readonly isStroking = false
  readonly readout = ''
  readonly selectedBox = null

  private readonly work: Workspace
  private chosenLine: string | null = null
  private pointer: Pointer | null = null

  constructor(work: Workspace) {
    this.work = work
  }

  get config(): Config {
    return this.work.config
  }

  /** The coolant line that clicks put components on. */
  get line(): string | null {
    const lines = this.config.lines
    return (lines.find(({ id }) => id === this.chosenLine) ?? lines[0])?.id ?? null
  }

  get hovered(): string | null {
    return this.pointer && this.thingAt(this.pointer)
  }

  show(page: Page): void {
    this.page = page
    this.version++
  }

  pickLine(id: string): void {
    this.chosenLine = id
    this.version++
  }

  /** Works with a component: puts it on the line or takes it off, or goes to the lines of a tank. */
  use(id: string): void {
    this.picked = id
    this.version++
    const { config, line, page } = this
    const part = fittings(this.work).find((item) => item.id === id)?.part
    if (!part || page !== 'coolant') return
    if (getPart(part).kind === 'coolant') {
      const own = config.lines.filter(({ tank }) => tank === id).map((item) => item.id)
      if (own.length > 0) this.pickLine(own[(own.indexOf(line ?? '') + 1) % own.length])
    } else if (line && canCool(part)) this.work.change({ config: togglePart(config, line, id) })
  }

  move(pointer: Pointer): void {
    this.pointer = pointer
    this.version++
  }

  leave(): void {
    this.pointer = null
    this.version++
  }

  down(pointer: Pointer): void {
    this.move(pointer)
  }

  up(pointer: Pointer): void {
    const id = this.thingAt(pointer)
    if (id) this.use(id)
  }

  grab = (): boolean => false
  doubleClick(): void {}
  selectWithin(): void {}
  key = (): boolean => false

  cancel(): boolean {
    const hadPicked = this.picked !== null
    this.picked = null
    this.version++
    return hadPicked
  }

  private thingAt({ ray }: Pointer): string | null {
    let nearest = Infinity
    let found: string | null = null
    for (const { id, box } of fittings(this.work)) {
      const hit = pickBox(box, ray)
      if (hit && hit.distance < nearest) [nearest, found] = [hit.distance, id]
    }
    return found
  }
}
