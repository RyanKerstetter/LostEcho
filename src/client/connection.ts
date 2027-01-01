import { type ClientMessage, type ServerMessage, SOCKET_PATH } from '../net/protocol.ts'

export interface Connection {
  send(message: ClientMessage): void
}

interface Handlers {
  onOpen(): void
  onMessage(message: ServerMessage): void
  onLost(): void
}

/** Keeps a connection to the server the page came from, and reconnects whenever it drops. */
export function connect({ onOpen, onMessage, onLost }: Handlers): Connection {
  let socket: WebSocket
  const open = () => {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
    socket = new WebSocket(`${scheme}://${location.host}${SOCKET_PATH}`)
    socket.addEventListener('open', onOpen)
    socket.addEventListener('message', (event) => onMessage(JSON.parse(event.data as string) as ServerMessage))
    socket.addEventListener('close', () => {
      onLost()
      setTimeout(open, 1000)
    })
  }
  open()
  return {
    send: (message) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    },
  }
}

/** The secret that logs this browser in to its player's account. */
export const accountToken = {
  get: (): string | null => localStorage.getItem('account'),
  set: (token: string): void => localStorage.setItem('account', token),
}

/**
 * The secret that gets a player their own seat back after reloading. Each browser tab keeps its own, so two tabs can play
 * against each other.
 */
export const seatToken = {
  get: (code: string): string | null => sessionStorage.getItem(`seat-${code}`),
  set: (code: string, token: string): void => sessionStorage.setItem(`seat-${code}`, token),
}

/** The shared belt, where the code of a lobby would be. Those have five letters. */
export const BELT = 'BELT'

/** Where the player is: the code of a lobby, the shared belt, or null on the start page. */
export function placeInAddress(): string | null {
  const query = new URLSearchParams(location.search)
  return query.has('belt') ? BELT : query.get('lobby')
}

/** Puts it in the address bar, so that a reload goes back there, and copying the address is all it takes to invite someone. */
export function setPlaceInAddress(place: string | null): void {
  const wanted = place === BELT ? '/?belt' : place ? `/?lobby=${place}` : '/'
  if (location.pathname + location.search !== wanted) history.replaceState(null, '', wanted)
}
