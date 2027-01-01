import type { MatchMode } from '../../net/protocol.ts'
import { EXPANDABLE, OPENS_GROWN, type PanelId } from '../panels/panelIds.ts'

/**
 * Which panel is on which screen. The eight screens are numbered like this, and in each half one of them can grow over the
 * other three:
 *
 *   0 1 | 2 3
 *   4 5 | 6 7
 */
export interface Layout {
  screens: readonly (PanelId | null)[]
  /** For each half, the screen that fills it, or null while it shows its four small screens. */
  grown: Readonly<Record<Half, number | null>>
}

export type Half = 'left' | 'right'

/** What is on the screens at first. In a battle there is nothing to mine, and out in the belt there is seldom anyone to fight. */
export const startingLayout = (mode: MatchMode): Layout => ({
  screens:
    mode === 'battle'
      ? ['flight', 'electrical', 'radar', 'autopilot', 'damage', 'coolant', 'weapons', 'feedback']
      : ['flight', 'electrical', 'radar', 'nav', 'damage', 'coolant', 'weapons', 'cargo'],
  grown: { left: 0, right: null },
})

export const halfOf = (screen: number): Half => (screen % 4 < 2 ? 'left' : 'right')

export const isGrown = (layout: Layout, screen: number): boolean => layout.grown[halfOf(screen)] === screen

/** Whether a screen can be seen, or is covered by one that has grown over it. */
export const isVisible = (layout: Layout, screen: number): boolean =>
  isGrown(layout, screen) || layout.grown[halfOf(screen)] === null

export function canGrow(layout: Layout, screen: number): boolean {
  const panel = layout.screens[screen]
  return panel !== null && EXPANDABLE.includes(panel)
}

export const grow = (layout: Layout, screen: number): Layout =>
  canGrow(layout, screen) ? { ...layout, grown: { ...layout.grown, [halfOf(screen)]: screen } } : layout

export const shrink = (layout: Layout, screen: number): Layout =>
  isGrown(layout, screen) ? { ...layout, grown: { ...layout.grown, [halfOf(screen)]: null } } : layout

/** Puts a panel on a screen. A screen that has grown shrinks again if the new panel can't fill it. */
export function open(layout: Layout, screen: number, panel: PanelId): Layout {
  const next = { ...layout, screens: layout.screens.map((current, i) => (i === screen ? panel : current)) }
  if (OPENS_GROWN.includes(panel)) return grow(next, screen)
  return canGrow(next, screen) ? next : shrink(next, screen)
}
