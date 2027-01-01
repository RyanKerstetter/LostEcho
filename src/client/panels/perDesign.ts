import type { ShipDesign } from '../../sim/ships/designs.ts'
import type { Game } from '../game.ts'
import { h } from '../ui/dom.ts'
import type { Panel } from './panel.ts'

/** For panels with a row for each component: makes them again whenever a ship of another design is piloted. */
export const perDesign =
  (create: (game: Game) => Panel) =>
  (game: Game): Panel => {
    const element = h('div', { class: 'whole' })
    let design: ShipDesign | null = null
    let panel: Panel | null = null
    return {
      element,
      update() {
        if (design !== game.piloted.design) {
          design = game.piloted.design
          panel?.dispose?.()
          panel = create(game)
          element.replaceChildren(panel.element)
        }
        panel?.update?.()
      },
      draw: () => panel?.draw?.(),
      dispose: () => panel?.dispose?.(),
    }
  }
