import type { Game } from '../game.ts'
import type { Panel } from '../panels/panel.ts'
import { PANEL_IDS, type PanelId, SHORT_NAMES } from '../panels/panelIds.ts'
import { PANELS } from '../panels/panels.ts'
import { h, key, type Key, setText } from '../ui/dom.ts'
import { canGrow, grow, halfOf, isGrown, isVisible, type Layout, open, shrink, STARTING_LAYOUT } from './layout.ts'

/** One screen: a title bar with its menu key, and a panel (or nothing) below it. */
interface Screen {
  number: number
  panelId: PanelId | null
  panel: Panel | null
  element: HTMLElement
  shipTag: HTMLElement
  size: Key
}

/** The whole display: eight small screens, one of which can grow over the others in each half. */
export function createCockpit(game: Game) {
  const element = h('main', { class: 'cockpit' })
  let layout = STARTING_LAYOUT
  /** Made when they are first seen. A covered screen keeps its panel, so nothing on it is lost. */
  const screens = new Map<number, Screen>()
  let visible: Screen[] = []

  const change = (next: Layout) => {
    if (next === layout) return
    layout = next
    arrange()
  }

  /** Makes the screens match the layout. */
  const arrange = () => {
    visible = []
    layout.screens.forEach((panelId, number) => {
      let screen = screens.get(number)
      if (screen && screen.panelId !== panelId) {
        screen.panel?.dispose?.()
        screens.delete(number)
        screen = undefined
      }
      if (!isVisible(layout, number)) return
      if (!screen) screens.set(number, (screen = createScreen(number, panelId)))
      const grown = isGrown(layout, number)
      screen.element.className = grown ? `screen grown at-${halfOf(number)}` : `screen at-${number}`
      screen.size.element.hidden = !canGrow(layout, number)
      screen.size.set({ text: grown ? '\u2212' : '+' })
      screen.panel?.resize?.(grown)
      visible.push(screen)
    })
    element.replaceChildren(...visible.map((screen) => screen.element))
    update()
  }

  const createScreen = (number: number, panelId: PanelId | null): Screen => {
    const type = panelId ? PANELS[panelId] : null
    const panel = type?.create(game) ?? null
    const shipTag = h('span', { class: 'ship-tag' })
    const title = h('h2', { text: type?.title ?? '' })
    const body = h('div', { class: 'body' }, panel?.element ?? h('div'))
    const menu = createMenuPage(panelId, (chosen) => {
      showMenu(false)
      change(open(layout, number, chosen))
    })
    const showMenu = (shown: boolean) => {
      menu.hidden = !shown
      body.hidden = shown
      menuKey.set({ lit: shown })
      setText(title, shown ? '' : (type?.title ?? ''))
    }
    const menuKey = key('MENU', () => showMenu(menu.hidden === true))
    const size = key('+', () => change((isGrown(layout, number) ? shrink : grow)(layout, number)), { class: 'size' })
    const screen = h('section', {}, h('header', {}, menuKey.element, title, shipTag, size.element), body, menu)
    // A screen with nothing on it has nothing better to show.
    showMenu(panel === null)
    return { number, panelId, panel, element: screen, shipTag, size }
  }

  const update = () => {
    for (const { panel, panelId, shipTag } of visible) {
      panel?.update?.()
      setText(shipTag, panelId && PANELS[panelId].aboutShip ? `SHIP ${game.piloted.number}` : '')
    }
  }

  const keyboard = new AbortController()
  const { signal } = keyboard
  const isTyping = ({ target }: Event) => target instanceof HTMLInputElement
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event)) return
      const number = Number(event.key)
      if (number >= 1 && number <= game.ships.length) {
        game.pilot(number)
        update()
      }
    },
    { signal },
  )

  arrange()
  return {
    element,
    update,
    draw: () => {
      for (const screen of visible) screen.panel?.draw?.()
    },
    dispose: () => {
      keyboard.abort()
      for (const screen of screens.values()) screen.panel?.dispose?.()
    },
  }
}

/** A page of keys, one for every panel. It takes the place of whatever is on the screen until one of them is pressed. */
function createMenuPage(current: PanelId | null, onChoose: (panel: PanelId) => void): HTMLElement {
  const keys = PANEL_IDS.map((id) => {
    const item = key(SHORT_NAMES[id], () => onChoose(id))
    item.set({ lit: id === current })
    return item.element
  })
  return h('nav', { class: 'menu' }, ...keys)
}
