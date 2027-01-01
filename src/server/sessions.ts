import type { AccountView, ClientMessage, ServerMessage } from '../net/protocol.ts'
import type { Blueprint } from '../sim/ships/blueprint.ts'
import type { Account, Accounts } from './accounts.ts'
import type { Client, Lobbies, Player } from './lobbies.ts'
import type { SharedBelt } from './sharedBelt.ts'

/** A page that is open in somebody's browser. The real one is a WebSocket; tests use a stand-in. */
export interface Page {
  send(message: ServerMessage): void
}

interface Session extends Client {
  account: Account | null
  mayWrite: () => boolean
}

interface Options {
  accounts: Accounts
  belt: SharedBelt
  lobbies: Lobbies
  publicShips: Blueprint[]
  now(): number
}

/** New accounts: this many at once, and then one more every few seconds, so that nobody can fill up the disk with them. */
const NEW_ACCOUNTS = { atOnce: 20, everyMs: 3000 }
/** The same for what one page saves and deletes. */
const WRITES = { atOnce: 20, everyMs: 200 }

/** Knows who is at each page. It looks after logging in and saving designs, and leaves the rest to the lobbies. */
export function createSessions({ accounts, belt, lobbies, publicShips, now }: Options) {
  const sessions = new Map<Page, Session>()

  /** Says yes a limited number of times. */
  const limit = ({ atOnce, everyMs }: typeof WRITES) => {
    let left = atOnce
    let countedAt = now()
    return () => {
      left = Math.min(atOnce, left + (now() - countedAt) / everyMs)
      countedAt = now()
      if (left < 1) return false
      left--
      return true
    }
  }
  const mayRegister = limit(NEW_ACCOUNTS)

  const playerOf = (account: Account): Player => ({
    id: account.id,
    name: account.name,
    get lastShip() {
      return account.lastShip
    },
    setLastShip: (designId) => accounts.setLastShip(account, designId),
    findShip: (designId) => accounts.findShip(account, designId),
    hasSandbox: () => accounts.hasSandbox(account),
    loadSandbox: () => accounts.loadSandbox(account),
    keepSandbox: (sandbox) => accounts.keepSandbox(account, sandbox),
    loadBelt: () => accounts.loadBelt(account),
    keepBelt: (fleet) => accounts.keepBelt(account, fleet),
  })

  const enter = (session: Session, account: Account, token: string) => {
    session.account = account
    session.player = playerOf(account)
    const { name, lastShip, ships } = account
    const view: AccountView = { token, name, lastShip, mine: ships, shared: publicShips }
    session.send({ type: 'account', account: view })
  }

  const tellPages = (account: Account, message: ServerMessage) => {
    for (const session of sessions.values()) if (session.account === account) session.send(message)
  }

  const save = (session: Session, account: Account, ship: Blueprint) => {
    const problem = session.mayWrite() ? accounts.save(account, ship) : 'disk'
    if (problem) session.send({ type: 'notSaved', id: ship.id, reason: problem })
    else tellPages(account, { type: 'saved', ship })
  }

  const receive = (session: Session, message: ClientMessage) => {
    const { account } = session
    if (!account) {
      if (message.type === 'hello') {
        const known = message.token === null ? null : accounts.login(message.token)
        if (known) enter(session, known, message.token as string)
        else session.send({ type: 'nameless' })
      }
      if (message.type === 'register') {
        const made = mayRegister() ? accounts.register(message.name) : null
        if (made) enter(session, made.account, made.token)
        else session.send({ type: 'nameless' })
      }
      return
    }
    switch (message.type) {
      case 'hello':
      case 'register':
        return
      case 'save':
        return save(session, account, message.ship)
      case 'delete':
        if (session.mayWrite() && accounts.remove(account, message.id))
          tellPages(account, { type: 'deleted', id: message.id })
        return
      case 'belt':
        if (!session.player) return
        lobbies.receive(session, { type: 'leave' })
        return belt.enter(session, session.player)
      case 'create':
      case 'join':
        belt.leave(session)
        return lobbies.receive(session, message)
      default:
        if (belt.has(session)) belt.receive(session, message)
        else lobbies.receive(session, message)
    }
  }

  return {
    receive(page: Page, message: ClientMessage): void {
      let session = sessions.get(page)
      if (!session) {
        session = { send: (reply) => page.send(reply), player: null, account: null, mayWrite: limit(WRITES) }
        sessions.set(page, session)
      }
      receive(session, message)
    },

    disconnect(page: Page): void {
      const session = sessions.get(page)
      if (!session) return
      belt.leave(session)
      lobbies.disconnect(session)
      sessions.delete(page)
      const { account } = session
      if (account && ![...sessions.values()].some((other) => other.account === account)) accounts.forget(account)
    },
  }
}
