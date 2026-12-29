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

/**
 * The secret that gets a player their own seat back after reloading. Each browser tab keeps its own, so two tabs can play
 * against each other.
 */
export const savedToken = {
  get: (code: string): string | null => sessionStorage.getItem(`seat-${code}`),
  set: (code: string, token: string): void => sessionStorage.setItem(`seat-${code}`, token),
}

export const codeInAddress = (): string | null => new URLSearchParams(location.search).get('lobby')

/** Puts the lobby's code in the address bar, so that copying the address is all it takes to invite someone. */
export function setCodeInAddress(code: string | null): void {
  const wanted = code ? `/?lobby=${code}` : '/'
  if (location.pathname + location.search !== wanted) history.replaceState(null, '', wanted)
}
