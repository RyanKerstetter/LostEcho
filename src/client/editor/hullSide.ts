import type { HardpointSize } from '../../sim/components/kinds.ts'
import { getPart, PARTS } from '../../sim/components/parts.ts'
import { HARDPOINT_SIZES, largestOf, tilesOf, WALLS_MM } from '../../sim/ships/blueprint.ts'
import { hullProblems, type Problem } from '../../sim/ships/checks.ts'
import { shipEcho } from '../../sim/ships/echo.ts'
import { boxAround } from '../../sim/ships/tiles.ts'
import { stepFrom } from '../panels/autopilot.ts'
import { createReadings, createStepper } from '../ui/checklist.ts'
import { h, key, setText } from '../ui/dom.ts'
import { SLAG_FACTS } from '../partFacts.ts'
import { createFactList, createFacts } from '../ui/facts.ts'
import { countText } from '../ui/format.ts'
import { createEcho } from './echo.ts'
import { sizeText } from './gestures.ts'
import type { HullMode, HullTool } from './hullMode.ts'
import { numbersOf } from './layoutEdit.ts'
import { partName } from './palette.ts'
import { createFiller } from './widgets.ts'
import type { Workspace } from './workspace.ts'

/** The keys and numbers beside a hull that is being drawn. */

export interface ToolChoice {
  text: string
  /** Only ships have it. */
  flies?: boolean
  pick(): void
  isOn(): boolean
}

/** Everything that can be drawn with, as keys for the edge of the screen and for the menu. */
export function hullTools(mode: HullMode): ToolChoice[] {
  const simple = (tool: HullTool, text: string): ToolChoice => ({
    text,
    pick: () => mode.setTool(tool),
    isOn: () => mode.tool === tool,
  })
  const hardpoint = (size: HardpointSize): ToolChoice => ({
    text: `HARDPOINT ${size[0].toUpperCase()}`,
    pick: () => mode.setTool('hardpoint', { size }),
    isOn: () => mode.tool === 'hardpoint' && mode.size === size,
  })
  const thrusters = PARTS.filter(({ goes }) => goes === 'thruster').map(({ id, model }): ToolChoice => ({
    text: `THRUSTER ${model.replace(' KN', '')}`,
    flies: true,
    pick: () => mode.setTool('thruster', { part: id }),
    isOn: () => mode.tool === 'thruster' && mode.part === id,
  }))
  return [
    simple('select', 'SELECT'),
    simple('box', 'BOX'),
    simple('slag', 'SLAG ARMOUR'),
    ...HARDPOINT_SIZES.map(hardpoint),
    ...thrusters,
    simple('wall', 'WALL'),
  ]
}

/** What is wrong, as keys that select what each problem is about. */
export function createProblems(select: (ids: string[]) => void, nameOf: (id: string) => string) {
  const element = h('div', { class: 'problems' })
  const fill = createFiller(element)
  return {
    element,
    show(problems: readonly Problem[]): void {
      fill(JSON.stringify(problems), () =>
        problems.map(({ text, ids }) => {
          const words = [...ids.map(nameOf), text].join(' ')
          const pick = () => {
            select(ids)
            item.blur()
          }
          const item = h('button', { text: words, color: 'red', onclick: pick })
          item.type = 'button'
          item.disabled = ids.length === 0
          return item
        }),
      )
    },
  }
}

const tonnes = (kg: number): string => `${(kg / 1000).toFixed(kg < 100_000 ? 1 : 0)} T`

/** 'hardpoint-3' in words. */
const spoken = (id: string): string => id.replace('-', ' ').toUpperCase()

export function createHullSide(work: Workspace, mode: HullMode) {
  const readings = createReadings({ size: 'SIZE', tiles: 'TILES', mass: 'MASS', thrust: 'THRUST' })
  const echo = createEcho()
  const stepWall = (by: 1 | -1) => () => {
    const from = mode.tool === 'wall' ? mode.wallMm : (mode.wallOfSelection ?? work.hull.wallMm)
    const next = stepFrom(WALLS_MM, from, by)
    if (mode.tool === 'wall') {
      mode.wallMm = next
      mode.version++
    } else mode.setWallOfSelection(next)
  }
  const wall = createStepper(key('\u2212', stepWall(-1)).element, key('+', stepWall(1)).element)
  const all = key('ALL', () => mode.coatAll(mode.wallMm))
  const mirror = key('MIRROR', () => mode.toggleMirror())
  const xray = key('X-RAY', () => mode.key('z', { alt: true }))
  const chosen = h('output')
  const details = h('section')
  const fillDetails = createFiller(details)
  const problems = createProblems((ids) => mode.select(ids), spoken)
  const element = h(
    'aside',
    { class: 'side' },
    readings.element,
    echo.element,
    h('section', {}, h('h3', { text: 'WALL' }), h('div', { class: 'group' }, wall.element, all.element)),
    h('div', { class: 'group' }, mirror.element, xray.element),
    chosen,
    details,
    problems.element,
  )
  return {
    element,
    update(): void {
      const { hull, selection, tool } = mode
      const { size } = boxAround(tilesOf(hull))
      const isStation = work.hull.station === true
      const { massKg, thrustN } = numbersOf(hull, null)
      readings.set('size', sizeText(size))
      readings.set('tiles', `${countText(tilesOf(hull).size)} / ${countText(largestOf(hull).tiles)}`)
      readings.set('mass', tonnes(massKg))
      readings.set('thrust', `${Math.round(thrustN / 1000)} KN`)
      readings.show('thrust', !isStation)
      echo.set(shipEcho(hull))
      const wallMm = tool === 'wall' ? mode.wallMm : mode.wallOfSelection
      setText(wall.value, wallMm === null ? 'MIXED' : wallMm === 0 ? 'SLAG' : `${wallMm} MM`)
      all.element.hidden = tool !== 'wall'
      mirror.set({ lit: mode.mirror !== null, color: mode.mirror === null ? 'cyan' : 'green' })
      xray.set({ lit: mode.xray, color: mode.xray ? 'green' : 'cyan' })
      const words = [
        ...(selection.tiles.size > 0 ? [`${selection.tiles.size} TILE${selection.tiles.size > 1 ? 'S' : ''}`] : []),
        ...[...selection.ids].slice(0, 6).map(spoken),
        ...(selection.ids.size > 6 ? [`+${selection.ids.size - 6}`] : []),
      ]
      chosen.hidden = words.length === 0
      setText(chosen, words.join('\n'))
      // The numbers of the thruster or the slag that is selected, or of what is about to be placed.
      const [id, ...others] = selection.ids
      const picked = others.length === 0 ? hull.thrusters.find((item) => item.id === id)?.part : undefined
      const part = tool === 'thruster' ? mode.part : picked
      const isSlag = tool === 'slag' || (tool === 'select' && mode.wallOfSelection === 0)
      details.hidden = !part && !isSlag
      fillDetails(part ?? String(isSlag), () => {
        if (part) return [h('h3', { text: partName(getPart(part)) }), createFacts(getPart(part))]
        return isSlag ? [h('h3', { text: 'SLAG ARMOUR' }), createFactList(SLAG_FACTS)] : []
      })
      problems.show(hullProblems(work.hull))
    },
  }
}
