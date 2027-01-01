import { tilesOf } from '../../sim/ships/blueprint.ts'
import { shipProblems } from '../../sim/ships/checks.ts'
import { type Box, boxAround } from '../../sim/ships/tiles.ts'
import type { Game } from '../game.ts'
import type { Panel } from '../panels/panel.ts'
import { h, key, setText } from '../ui/dom.ts'
import { ConfigMode, fittings } from './configMode.ts'
import { createConfigPage } from './configPage.ts'
import { boxAroundAll, type Tools } from './gestures.ts'
import { HullMode } from './hullMode.ts'
import { createHullSide, hullTools } from './hullSide.ts'
import { createKeyList } from './keyList.ts'
import { LayoutMode } from './layoutMode.ts'
import { createLayoutSide } from './layoutSide.ts'
import { createOpenPage } from './openPage.ts'
import { createPalette } from './palette.ts'
import { configPicture, hullPicture, layoutPicture } from './picture.ts'
import { createViewport } from './viewport.ts'
import { createField, createSureKey } from './widgets.ts'
import { type Stage, STAGES, workspaceOf } from './workspace.ts'

const STAGE_TEXT: Record<Stage, string> = { hull: 'HULL', layout: 'LAYOUT', config: 'CONFIG' }

/** Where ships are designed. Three tabs show the same ship: its hull, what is in it, and how all that works together. */
export function createEditorPanel(game: Game): Panel {
  const { account } = game
  const work = workspaceOf(account)
  const modes = { hull: new HullMode(work), layout: new LayoutMode(work), config: new ConfigMode(work) }
  const tools = (): Tools => modes[work.stage]

  const viewport = createViewport({
    tools,
    picture() {
      if (work.stage === 'hull') return hullPicture(modes.hull)
      return work.stage === 'layout' ? layoutPicture(work, modes.layout) : configPicture(work, modes.config)
    },
    state: () => `${work.version}/${work.stage}/${tools().version}`,
    bounds(): Box {
      const box = boxAroundAll([boxAround(tilesOf(work.hull)), ...fittings(work).map((item) => item.box)])
      return box && work.hull.tiles.length > 0 ? box : { min: [-5, 0, -9], size: [11, 4, 18] }
    },
    onMenu: (x, y) => showMenu(x, y),
  })

  // The bar at the top.
  const tabs = STAGES.map((stage) => ({ stage, item: key(STAGE_TEXT[stage], () => work.enter(stage)) }))
  const name = h('div', { class: 'design-name' })
  const problem = h('output', { color: 'red' })
  const save = key('SAVE', () => saveNow())
  const saveAs = key('SAVE AS', () => saveCopy())
  const open = key('OPEN', () => showPage(page === 'open' ? null : 'open'))
  const createFresh = (text: string, station: boolean) =>
    createSureKey(
      text,
      () => work.isAtRisk,
      () => {
        work.startNew({ station })
        showPage(null)
        viewport.frameAll()
      },
    )
  const fresh = createFresh('NEW SHIP', false)
  const freshStation = createFresh('NEW STATION', true)
  const undo = key('UNDO', () => work.undo())
  const redo = key('REDO', () => work.redo())
  const spawn = key('SPAWN', () => game.spawn(work.ship.id), { color: 'green' })
  const help = key('?', () => showPage(page === 'keys' ? null : 'keys'))
  const bar = h(
    'header',
    { class: 'editor-bar' },
    h('div', { class: 'choices' }, ...tabs.map(({ item }) => item.element)),
    name,
    h(
      'div',
      { class: 'group' },
      save.element,
      saveAs.element,
      open.element,
      fresh.element,
      freshStation.element,
      problem,
    ),
    h('div', { class: 'group' }, undo.element, redo.element),
    h('div', { class: 'group end' }, spawn.element, help.element),
  )

  // The bars beside the picture.
  /** Thrusters are a part of the hull. */
  const drawThruster = (part: string) => {
    work.enter('hull')
    modes.hull.setTool('thruster', { part })
  }
  const palette = createPalette(modes.layout, { drawThruster })
  const toolsHere = () => hullTools(modes.hull).filter(({ flies }) => !flies || !work.hull.station)
  const choices = hullTools(modes.hull).map((choice) => ({ ...choice, item: key(choice.text, choice.pick) }))
  const hullKeys = h('nav', { class: 'tools' }, ...choices.map(({ item }) => item.element))
  const hullSide = createHullSide(work, modes.hull)
  const layoutSide = createLayoutSide(work, modes.layout)
  const configPage = createConfigPage(work, modes.config)
  const readout = h('output', { class: 'readout' })
  const middle = h('div', { class: 'middle' }, viewport.element, readout)
  const bench = h(
    'div',
    { class: 'bench' },
    hullKeys,
    palette.element,
    middle,
    hullSide.element,
    layoutSide.element,
    configPage.element,
  )
  const openPage = createOpenPage(account, work, () => {
    showPage(null)
    viewport.frameAll()
  })
  const keyPage = h('div', { class: 'key-page' })
  const menu = h('div', { class: 'popup' })
  menu.hidden = true
  const element = h('div', { class: 'editor' }, bar, bench, openPage.element, keyPage, menu)

  let page: 'open' | 'keys' | null = null
  const bars = { left: true, right: true }
  let shown = ''

  const showPage = (next: typeof page) => {
    page = next
    if (page === 'open') openPage.start()
    if (page === 'keys') keyPage.replaceChildren(createKeyList(work.stage))
    shown = ''
  }

  const saveNow = () => {
    if (work.save() === 'NAME') name.querySelector('input')?.focus()
  }

  /** Asks for a name and saves a copy under that. */
  const saveCopy = () => {
    if (work.hull.tiles.length === 0) return
    const field = createField('save as', work.ship.name, () => {}, 'NAME')
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') work.save({ asNew: true, name: field.value })
    })
    field.addEventListener('blur', () => {
      saveAs.set({ lit: false })
      shown = ''
    })
    name.replaceChildren(field)
    field.focus()
    field.select()
    saveAs.set({ lit: true })
  }

  /** The things to add, at the pointer. */
  const showMenu = (x: number, y: number) => {
    if (work.stage === 'config') return
    const close = () => (menu.hidden = true)
    if (work.stage === 'hull') {
      // Neither the first tool, SELECT, nor the last one, WALL, adds anything.
      const items = toolsHere().slice(1, -1)
      menu.replaceChildren(
        ...items.map(
          ({ text, pick }) =>
            key(text, () => {
              pick()
              close()
            }).element,
        ),
      )
    } else {
      const list = createPalette(modes.layout, { drawThruster, onPick: close })
      list.update(work.hull.station === true)
      menu.replaceChildren(list.element)
    }
    menu.hidden = false
    const box = element.getBoundingClientRect()
    const { offsetWidth, offsetHeight } = menu
    menu.style.left = `${Math.max(0, Math.min(x - box.left, box.width - offsetWidth))}px`
    menu.style.top = `${Math.max(0, Math.min(y - box.top, box.height - offsetHeight))}px`
  }
  element.addEventListener('pointerdown', (event) => {
    if (!menu.contains(event.target as Node)) menu.hidden = true
  })

  const showStage = () => {
    const { stage } = work
    bench.dataset.stage = stage
    hullKeys.hidden = stage !== 'hull' || !bars.left
    palette.element.hidden = stage !== 'layout' || !bars.left
    hullSide.element.hidden = stage !== 'hull' || !bars.right
    layoutSide.element.hidden = stage !== 'layout' || !bars.right
    configPage.element.hidden = stage !== 'config'
    bench.hidden = page !== null
    openPage.element.hidden = page !== 'open'
    keyPage.hidden = page !== 'keys'
  }

  const showName = () => {
    const { ship } = work
    const field = name.querySelector('input')
    if (field && document.activeElement === field) return
    if (field?.defaultValue === ship.name && field.value === ship.name) return
    const next = createField('name', ship.name, (value) => work.rename(value), 'NAME')
    next.defaultValue = ship.name
    name.replaceChildren(next)
  }

  const refresh = () => {
    const now = [work.version, work.stage, tools().version, account.version, page, bars.left, bars.right].join('/')
    const room = game.hasRoomFor(work.hull.station === true) && !game.isStuck
    if (`${now}/${room}` === shown) return
    shown = `${now}/${room}`
    showStage()
    showName()
    for (const { stage, item } of tabs) item.set({ lit: stage === work.stage })
    const { isSaved } = work
    save.set({ disabled: work.hull.tiles.length === 0 || isSaved })
    saveAs.set({ disabled: work.hull.tiles.length === 0 })
    open.set({ lit: page === 'open' })
    help.set({ lit: page === 'keys' })
    undo.set({ disabled: !work.canUndo })
    redo.set({ disabled: !work.canRedo })
    setText(problem, work.problem ?? '')
    problem.hidden = work.problem === null
    const isReady = isSaved && shipProblems(work.ship).length === 0
    spawn.element.hidden = game.mode === 'battle'
    spawn.set({ disabled: !isReady || !room })
    setText(readout, tools().readout)
    if (page === 'open') openPage.update()
    if (work.stage === 'hull') {
      for (const { item, isOn, flies } of choices) {
        item.set({ lit: isOn() })
        item.element.hidden = flies === true && work.hull.station === true
      }
      hullSide.update()
    } else if (work.stage === 'layout') {
      palette.update(work.hull.station === true)
      layoutSide.update()
    } else configPage.update()
  }

  /** Returns whether the key did anything. */
  const press = (event: KeyboardEvent): boolean => {
    const { shiftKey: shift, altKey: alt } = event
    const ctrl = event.ctrlKey || event.metaKey
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1]
    const name =
      digit ?? (event.code === 'NumpadDecimal' ? '.' : event.key.length === 1 ? event.key.toLowerCase() : event.key)
    if (name === 'Escape' && (page || !menu.hidden)) {
      menu.hidden = true
      showPage(null)
      return true
    }
    if (tools().isBusy) return tools().key(name, { shift, ctrl, alt }) || viewport.key(name, shift || ctrl)
    if (ctrl && name === 'z') return act(() => (shift ? work.redo() : work.undo()))
    if (ctrl && name === 'y') return act(() => work.redo())
    if (ctrl && name === 's') return act(shift ? saveCopy : saveNow)
    if (ctrl && name === 'o') return act(() => showPage(page === 'open' ? null : 'open'))
    if (name === '?' || name === 'F1') return act(() => showPage(page === 'keys' ? null : 'keys'))
    if (page) return false
    if (name === 'F2')
      return act(() =>
        modes.layout.selection.size === 1 && work.stage === 'layout'
          ? layoutSide.rename()
          : bar.querySelector('input')?.focus(),
      )
    if (name === 'Tab')
      return act(() => work.enter(STAGES[(STAGES.indexOf(work.stage) + (shift ? 2 : 1)) % STAGES.length]))
    if (shift && name === 'a') {
      const { x, y } = viewport.place ?? { x: 0, y: 0 }
      return act(() => showMenu(x, y))
    }
    if (!ctrl && !alt && name === 't') return act(() => (bars.left = !bars.left))
    if (!ctrl && !alt && name === 'n') return act(() => (bars.right = !bars.right))
    return tools().key(name, { shift, ctrl, alt }) || viewport.key(name, shift || ctrl)
  }

  // The keyboard belongs to the editor while the pointer is on it.
  let isOver = false
  element.addEventListener('pointerenter', () => (isOver = true))
  element.addEventListener('pointerleave', () => (isOver = false))
  const listening = new AbortController()
  const isTyping = ({ target }: Event) => target instanceof HTMLInputElement || target instanceof HTMLSelectElement
  const onKey = (event: KeyboardEvent) => {
    if (!isOver || isTyping(event)) return
    // It would open the menu of some browsers.
    if (event.key === 'Alt') event.preventDefault()
    if (event.type === 'keyup' || event.key === 'Control' || event.key === 'Shift') {
      viewport.refresh(event)
      return
    }
    const isUsed = press(event)
    // A plain key would do something elsewhere on the display.
    if (isUsed || (!event.ctrlKey && !event.altKey && !event.metaKey && event.key.length === 1)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  for (const type of ['keydown', 'keyup'] as const)
    window.addEventListener(type, onKey, { capture: true, signal: listening.signal })

  return {
    element,
    update: refresh,
    draw(): void {
      refresh()
      if (page === null) viewport.draw()
    },
    resize(grown): void {
      bars.right = grown
      shown = ''
    },
    dispose(): void {
      listening.abort()
      viewport.dispose()
    },
  }
}

function act(what: () => unknown): true {
  what()
  return true
}
