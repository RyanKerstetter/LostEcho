import '@fontsource/b612-mono/latin-400.css'
import '@fontsource/b612-mono/latin-700.css'
import './styles.css'
import type { SeatState, ServerMessage } from '../net/protocol.ts'
import { codeInAddress, connect, savedToken, setCodeInAddress } from './connection.ts'
import { Game } from './game.ts'
import { createFrontScreen, createLobbyScreen, REFUSED_TEXT } from './lobby/lobbyScreen.ts'
import { createCockpit } from './screens/cockpit.ts'
import { h } from './ui/dom.ts'

const app = document.getElementById('app')!
const offline = h('div', { class: 'offline', text: 'RECONNECTING' })
offline.hidden = true
const ending = h('div', { class: 'ending' })
ending.hidden = true
const page = h('div', { class: 'page' })
app.append(page, ending, offline)

let game: Game | null = null
let otherPlayer: SeatState = 'empty'
let cockpit: ReturnType<typeof createCockpit> | null = null

const connection = connect({
  onOpen: () => {
    offline.hidden = true
    // An address with a code in it joins that lobby straight away. It is also how a reload gets back into a match.
    const code = codeInAddress()
    if (code) join(code)
    else showFront(null)
  },
  onMessage,
  onLost: () => (offline.hidden = false),
})

const join = (code: string) => connection.send({ type: 'join', code, token: savedToken.get(code.toUpperCase()) })

const lobbyScreen = createLobbyScreen({
  start: () => connection.send({ type: 'start' }),
  leave: () => {
    connection.send({ type: 'leave' })
    setCodeInAddress(null)
    showFront(null)
  },
})

function showFront(message: string | null): void {
  endMatch()
  page.replaceChildren(createFrontScreen({ create: () => connection.send({ type: 'create' }), join }, message))
}

function onMessage(message: ServerMessage): void {
  switch (message.type) {
    case 'lobby':
      setCodeInAddress(message.lobby.code)
      savedToken.set(message.lobby.code, message.lobby.token)
      lobbyScreen.update(message.lobby)
      otherPlayer = message.lobby.players[message.lobby.you === 0 ? 1 : 0]
      if (game) game.otherPlayer = otherPlayer
      if (!message.lobby.started) page.replaceChildren(lobbyScreen.element)
      break
    case 'refused':
      setCodeInAddress(null)
      showFront(REFUSED_TEXT[message.reason])
      break
    case 'match':
      endMatch()
      game = new Game(message.team, message.sun, (command) => connection.send({ type: 'command', command }))
      game.otherPlayer = otherPlayer
      break
    case 'snapshot':
      if (!game) return
      game.receive(message.snapshot)
      if (!cockpit) {
        cockpit = createCockpit(game)
        page.replaceChildren(cockpit.element)
      }
      cockpit.update()
      showEnding(game)
  }
}

function endMatch(): void {
  cockpit?.dispose()
  cockpit = null
  game = null
  ending.hidden = true
}

function showEnding({ winner, team, score }: Game): void {
  if (winner === null || !ending.hidden) return
  ending.dataset.color = winner === team ? 'green' : 'red'
  ending.textContent = `${winner === team ? 'YOU WIN' : 'YOU LOSE'}  ${score.map(Math.floor).join(' : ')}`
  ending.hidden = false
}

const frame = () => {
  cockpit?.draw()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
