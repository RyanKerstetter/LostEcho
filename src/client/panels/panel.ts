import type { Game } from '../game.ts'

/**
 * What goes inside a screen. To add a panel: write one of these, give it an id in panelIds.ts, and list it in panels.ts.
 * See docs/screens-and-panels.md.
 */
export interface Panel {
  element: HTMLElement
  /** Called after every update from the server, about ten times a second. Good for text and keys. */
  update?(): void
  /** Called for every frame the screen draws. Good for anything that moves. */
  draw?(): void
  /** Called when the panel grows to fill half of the display, and when it goes back to a small screen. */
  resize?(grown: boolean): void
  /** Called when the panel is taken off its screen. */
  dispose?(): void
}

export interface PanelType {
  title: string
  /** Whether it shows the ship being piloted, so that its title should say which one that is. */
  aboutShip: boolean
  create(game: Game): Panel
}
