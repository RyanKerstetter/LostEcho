import type { LobbyView, RefusedReason, SeatState } from '../../net/protocol.ts'
import { h, key, setColor, setText } from '../ui/dom.ts'

export const REFUSED_TEXT: Record<RefusedReason, string> = {
  'not-found': 'LOBBY NOT FOUND',
  full: 'LOBBY FULL',
  closed: 'LOBBY CLOSED',
}

interface FrontActions {
  create(): void
  join(code: string): void
}

/** The first page: create a lobby, or join one by its code. */
export function createFrontScreen({ create, join }: FrontActions, message: string | null): HTMLElement {
  const code = h('input', { class: 'code' })
  code.maxLength = 5
  code.placeholder = 'CODE'
  code.autocomplete = 'off'
  code.spellcheck = false
  code.setAttribute('aria-label', 'Lobby code')
  const submit = key('JOIN LOBBY', () => {})
  submit.element.type = 'submit'
  const form = h('form', {}, code, submit.element)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (code.value.trim()) join(code.value.trim())
    else code.focus()
  })
  return h(
    'main',
    { class: 'front' },
    h(
      'div',
      { class: 'front-box' },
      h('h1', { text: 'SPACE GAME' }),
      message && h('p', { class: 'notice', color: 'yellow', text: message }),
      key('CREATE LOBBY', create, { class: 'big' }).element,
      form,
    ),
  )
}

const SEAT_TEXT: Record<SeatState, string> = { empty: 'EMPTY', connected: 'READY', away: 'RECONNECTING' }

/** The waiting room: the code, who is here, and the host's start key. The computer plays for an empty seat. */
export function createLobbyScreen(actions: { start(): void; leave(): void }) {
  const codeText = h('strong', { class: 'lobby-code' })
  const seats = [0, 1].map((seat) => {
    const state = h('span')
    const you = h('span', { class: 'you' })
    return { row: h('li', {}, h('span', { text: seat === 0 ? 'HOST' : 'GUEST' }), you, state), state, you }
  })
  const start = key('START MATCH', actions.start, { class: 'big', color: 'green' })
  const element = h(
    'main',
    { class: 'front' },
    h(
      'div',
      { class: 'front-box' },
      h('h1', {}, 'LOBBY ', codeText),
      h('ul', { class: 'seats' }, ...seats.map((seat) => seat.row)),
      h('div', { class: 'actions' }, start.element, key('LEAVE', actions.leave).element),
    ),
  )
  return {
    element,
    update(lobby: LobbyView) {
      setText(codeText, lobby.code)
      const host = lobby.you === 0
      seats.forEach(({ state, you }, seat) => {
        const here = lobby.players[seat]
        setText(state, seat === 1 && here === 'empty' ? 'AI' : SEAT_TEXT[here])
        setColor(state, here === 'connected' ? 'green' : 'grey')
        setText(you, lobby.you === seat ? 'YOU' : '')
      })
      // Only the host can start. The guest sees the same key, but can't press it.
      start.set({ disabled: !host })
    },
  }
}
