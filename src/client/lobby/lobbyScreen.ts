import type { LobbyView, Mode, RefusedReason, SeatState, Side } from '../../net/protocol.ts'
import { LONGEST_NAME } from '../../sim/reading.ts'
import type { Account } from '../account.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'
import { createFleets } from './fleet.ts'

export const REFUSED_TEXT: Record<RefusedReason, string> = {
  'not-found': 'LOBBY NOT FOUND',
  full: 'LOBBY FULL',
  closed: 'LOBBY CLOSED',
  elsewhere: 'OPENED IN ANOTHER WINDOW',
}

const screen = (...children: (Node | null)[]): HTMLElement =>
  h('main', { class: 'front' }, h('div', { class: 'front-box' }, ...children))

/** One line to type in, with a key beside it. */
function createField(name: string, longest: number, keyText: string, onEnter: (typed: string) => void): HTMLElement {
  const input = h('input')
  input.maxLength = longest
  input.placeholder = name
  input.autocomplete = 'off'
  input.spellcheck = false
  input.setAttribute('aria-label', name)
  const submit = key(keyText, () => {})
  submit.element.type = 'submit'
  const form = h('form', {}, input, submit.element)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (input.value.trim()) onEnter(input.value.trim())
    else input.focus()
  })
  return form
}

/** What a new player sees first. */
export function createNameScreen(register: (name: string) => void): HTMLElement {
  return screen(
    h('h1', { text: 'SPACE GAME' }),
    createField('NAME', LONGEST_NAME, 'PLAY', (name) => register(name.toUpperCase())),
  )
}

interface FrontActions {
  enterBelt(): void
  create(): void
  join(code: string): void
}

/** Go to the belt that everyone shares, or create a lobby, or join one by its code. */
export function createFrontScreen(
  { enterBelt, create, join }: FrontActions,
  playerName: string,
  message: string | null,
): HTMLElement {
  return screen(
    h('h1', { text: 'SPACE GAME' }),
    h('p', { color: 'green', text: playerName }),
    message ? h('p', { color: 'yellow', text: message }) : null,
    key('BELT', enterBelt, { class: 'big', color: 'green' }).element,
    key('CREATE LOBBY', create, { class: 'big' }).element,
    createField('CODE', 5, 'JOIN LOBBY', join),
  )
}

const SEAT_TEXT: Record<SeatState, string> = { empty: 'EMPTY', connected: 'READY', away: 'RECONNECTING' }
const MODES: [Mode, string][] = [
  ['sandbox', 'SANDBOX'],
  ['battle', 'BATTLE'],
]

interface LobbyActions {
  setMode(mode: Mode): void
  /** Whether both sides of a battle get the same ships. */
  setSameShips(same: boolean): void
  /** Gives one side of a battle one more or one less of a ship. */
  changeFleet(side: Side, designId: string, add: boolean): void
  /** `fresh` gives up the saved sandbox for a new one. */
  start(fresh: boolean): void
  leave(): void
}

/** The waiting room: the code, what to play and with which ships, who is here, and the host's start key. */
export function createLobbyScreen(actions: LobbyActions, account: Account) {
  const code = h('strong', { class: 'lobby-code' })
  const modes = MODES.map(([mode, text]) => ({ mode, ...key(text, () => actions.setMode(mode)) }))
  const seats = [0, 1].map((seat) => {
    const state = h('span')
    const name = h('span', { class: 'you' })
    return { row: h('li', {}, h('span', { text: seat === 0 ? 'HOST' : 'GUEST' }), name, state), state, name }
  })
  const fleets = createFleets(account, actions)
  const start = key('START', () => actions.start(false), { class: 'big', color: 'green' })
  // A new sandbox replaces the saved one, so this key has to be pressed twice.
  let sure = false
  const fresh = key('NEW', () => {
    if (sure) actions.start(true)
    sure = !sure
    showFresh()
  })
  const showFresh = () => fresh.set({ text: sure ? 'DELETE OLD' : 'NEW', color: sure ? 'red' : 'cyan' })
  return {
    element: screen(
      h('h1', {}, 'LOBBY ', code),
      h('div', { class: 'choices' }, ...modes.map((mode) => mode.element)),
      fleets.element,
      h('ul', { class: 'seats' }, ...seats.map((seat) => seat.row)),
      h('div', { class: 'actions' }, start.element, fresh.element, key('LEAVE', actions.leave).element),
    ),
    /** The player has saved or deleted a design, maybe in another window. */
    designsChanged: () => fleets.update(),
    update(lobby: LobbyView) {
      const isHost = lobby.you === 0
      const canContinue = lobby.mode === 'sandbox' && lobby.hasSaved
      setText(code, lobby.code)
      fleets.element.hidden = lobby.mode !== 'battle'
      fleets.update(lobby)
      for (const { mode, set } of modes) set({ lit: mode === lobby.mode, disabled: !isHost && mode !== lobby.mode })
      seats.forEach(({ state, name }, seat) => {
        const here = lobby.players[seat]
        // In a battle, the computer plays for an empty seat.
        const isAi = here.state === 'empty' && lobby.mode === 'battle'
        setText(state, isAi ? 'AI' : SEAT_TEXT[here.state])
        setColor(state, here.state === 'connected' ? 'green' : 'grey')
        setText(name, here.name ?? '')
        setColor(name, lobby.you === seat ? 'green' : 'white')
      })
      // Only the host can start. The guest sees the same key, but can't press it.
      const isEmpty = lobby.mode === 'battle' && Object.values(lobby.fleets).some((fleet) => fleet.length === 0)
      start.set({ text: canContinue ? 'CONTINUE' : 'START', disabled: !isHost || isEmpty })
      sure = false
      showFresh()
      fresh.element.hidden = !canContinue || !isHost
    },
  }
}
