import '@fontsource/b612-mono/400.css'
import '@fontsource/b612-mono/700.css'
import './styles.css'
import type { SeatState, ServerMessage } from '../net/protocol.ts'
import { Account } from './account.ts'
import { accountToken, BELT, connect, placeInAddress, seatToken, setPlaceInAddress } from './connection.ts'
import { Game } from './game.ts'
import { createFrontScreen, createLobbyScreen, createNameScreen, REFUSED_TEXT } from './lobby/lobbyScreen.ts'
import { createCockpit } from './screens/cockpit.ts'
import { h } from './ui/dom.ts'
import { installPullScroll } from './ui/pullScroll.ts'

const app = document.getElementById('app')!
const offline = h('div', { class: 'offline', text: 'RECONNECTING' })
offline.hidden = true
const ending = h('div', { class: 'ending' })
ending.hidden = true
const page = h('div', { class: 'page' })
app.append(page, ending, offline)
installPullScroll(app)

let game: Game | null = null
let otherPlayer: SeatState = 'empty'
let cockpit: ReturnType<typeof createCockpit> | null = null
/** The page has come back to its match, so the next update starts from nothing again. */
let isBack = false

const connection = connect({
  onOpen: () => connection.send({ type: 'hello', token: accountToken.get() }),
  onMessage,
  onLost: () => (offline.hidden = false),
})
const account = new Account((message) => connection.send(message))

const enterBelt = () => connection.send({ type: 'belt' })
const join = (code: string) => connection.send({ type: 'join', code, token: seatToken.get(code.toUpperCase()) })

const leave = () => {
  connection.send({ type: 'leave' })
  setPlaceInAddress(null)
  showFront(null)
}

const lobbyScreen = createLobbyScreen(
  {
    setMode: (mode) => connection.send({ type: 'mode', mode }),
    setSameShips: (same) => connection.send({ type: 'sameShips', same }),
    changeFleet: (side, designId, add) => connection.send({ type: 'fleet', side, designId, add }),
    start: (fresh) => connection.send({ type: 'start', fresh }),
    leave,
  },
  account,
)

function showFront(message: string | null): void {
  endMatch()
  const create = () => connection.send({ type: 'create' })
  page.replaceChildren(createFrontScreen({ enterBelt, create, join }, account.name, message))
}

function onMessage(message: ServerMessage): void {
  switch (message.type) {
    case 'nameless':
      offline.hidden = true
      endMatch()
      page.replaceChildren(createNameScreen((name) => connection.send({ type: 'register', name })))
      break
    case 'account': {
      offline.hidden = true
      accountToken.set(message.account.token)
      account.receive(message)
      // An address with a code in it joins that lobby straight away. It is also how a reload gets back into a match.
      const place = placeInAddress()
      if (place === BELT) enterBelt()
      else if (place) join(place)
      else showFront(null)
      break
    }
    case 'saved':
    case 'deleted':
    case 'notSaved':
      account.receive(message)
      lobbyScreen.designsChanged()
      break
    case 'lobby':
      setPlaceInAddress(message.lobby.code)
      seatToken.set(message.lobby.code, message.lobby.token)
      lobbyScreen.update(message.lobby)
      otherPlayer = message.lobby.players[message.lobby.you === 0 ? 1 : 0].state
      if (game) game.otherPlayer = otherPlayer
      if (!message.lobby.started) page.replaceChildren(lobbyScreen.element)
      break
    case 'refused':
      setPlaceInAddress(null)
      // The match is gone because the server was started again, maybe with a newer version of the game.
      if (game && message.reason === 'not-found') location.reload()
      else showFront(REFUSED_TEXT[message.reason])
      break
    case 'match':
      if (message.mode === 'belt') {
        setPlaceInAddress(BELT)
        otherPlayer = 'empty'
      }
      if (game) isBack = true
      else game = new Game(message, account, (reply) => connection.send(reply))
      game.otherPlayer = otherPlayer
      break
    case 'snapshot':
      if (!game) return
      if (isBack) game.startOver(message.snapshot.team)
      isBack = false
      game.receive(message.snapshot)
      if (!cockpit) {
        cockpit = createCockpit(game, leave)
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
  isBack = false
  ending.hidden = true
}

function showEnding({ winner, team, score }: Game): void {
  if (winner === null || !score || !ending.hidden) return
  ending.dataset.color = winner === team ? 'green' : 'red'
  ending.textContent = `${winner === team ? 'YOU WIN' : 'YOU LOSE'}  ${score.map(Math.floor).join(' : ')}`
  ending.hidden = false
}

const frame = () => {
  cockpit?.draw()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
