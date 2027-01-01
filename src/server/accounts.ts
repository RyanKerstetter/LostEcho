import { createHash, randomBytes } from 'node:crypto'
import { type Blueprint, findBlueprint } from '../sim/ships/blueprint.ts'
import { attempt, fields, id, name, object } from '../sim/reading.ts'
import { designFile, type ReadDesigns, readDesigns } from '../sim/ships/read.ts'
import type { SaveProblem } from '../net/protocol.ts'
import type { Store } from './store.ts'

/** One player: their name, their ships and how far they have got. */
export interface Account {
  /** The name of their folder. It follows from their token, but the token can't be worked out from it. */
  id: string
  name: string
  ships: Blueprint[]
  /** The ship they spawned last. */
  lastShip: string | null
  /** What is in their file of ships that this version of the game can't read. It is saved again as it was. */
  unread: ReadDesigns['unread']
  /** Their file of ships, if it is from an older version. A copy is kept before it is replaced. */
  oldFile: unknown
}

export type Accounts = ReturnType<typeof createAccounts>

/** The most that one player can keep. */
const MOST_SHIPS = 400
const MOST_BYTES = 4_000_000
/** In the first version, a ship was saved in three parts. */
const OLD_VERSION = 1

const readAccount = attempt(object<{ name: string }>({ name }))
const readLastShip = attempt(object<{ lastShip: string }>({ lastShip: id }))

interface Options {
  store: Store
  publicShips: readonly Blueprint[]
}

/**
 * Everyone who has ever given their name. There are no passwords: a browser proves who it belongs to with a token, a long random
 * secret that it got back then. Each player has a folder with their files: account.json, designs.json, sandbox.json for their own
 * sandbox, and belt.json for what they have in the belt that everyone shares.
 */
export function createAccounts({ store, publicShips }: Options) {
  const known = new Map<string, Account>()

  const idOf = (token: string) => createHash('sha256').update(token).digest('hex').slice(0, 40)
  const file = (account: Pick<Account, 'id'>, name: string) => `accounts/${account.id}/${name}.json`

  const saveAccount = (account: Account) =>
    store.write(file(account, 'account'), { version: 1, name: account.name, lastShip: account.lastShip })

  const saveShips = (account: Account) => {
    const { ships: unreadShips, ...oldParts } = account.unread
    if (account.oldFile) {
      if (!store.write(file(account, `designs-${OLD_VERSION}`), account.oldFile)) return false
      account.oldFile = null
    }
    const { version, ships } = designFile(account.ships)
    return store.write(file(account, 'designs'), { version, ships: [...ships, ...unreadShips], ...oldParts })
  }

  const load = (accountId: string): Account | null => {
    const basicsFile = store.read(file({ id: accountId }, 'account'))
    const basics = readAccount(basicsFile)
    if (!basics) return null
    const saved = store.read(file({ id: accountId }, 'designs'))
    const { ships, unread } = readDesigns(saved, publicShips)
    const isOld = attempt(fields)(saved)?.version === OLD_VERSION
    return {
      id: accountId,
      name: basics.name,
      lastShip: readLastShip(basicsFile)?.lastShip ?? null,
      ships,
      unread,
      oldFile: isOld ? saved : null,
    }
  }

  return {
    /** Makes an account for someone new. The token has to be kept by their browser, because it isn't written down here. */
    register(playerName: string): { account: Account; token: string } | null {
      const token = randomBytes(32).toString('base64url')
      const account: Account = {
        id: idOf(token),
        name: playerName,
        lastShip: null,
        ships: [],
        unread: { ships: [] },
        oldFile: null,
      }
      if (!saveAccount(account)) return null
      known.set(account.id, account)
      return { account, token }
    },

    login(token: string): Account | null {
      const accountId = idOf(token)
      const account = known.get(accountId) ?? load(accountId)
      if (account) known.set(accountId, account)
      return account
    },

    /** Takes an account out of memory, once nobody uses it any more. It is all on the disk. */
    forget(account: Account): void {
      known.delete(account.id)
    },

    /** Saves a ship, in place of the one with the same id if there is one. Returns what went wrong, or null. */
    save(account: Account, ship: Blueprint): SaveProblem | null {
      if (findBlueprint(ship.id, publicShips)) return 'public'
      const before = account.ships
      const isNew = !findBlueprint(ship.id, before)
      if (isNew && before.length >= MOST_SHIPS) return 'full'
      account.ships = isNew ? [...before, ship] : before.map((other) => (other.id === ship.id ? ship : other))
      const fits = JSON.stringify(account.ships).length <= MOST_BYTES
      if (fits && saveShips(account)) return null
      account.ships = before
      return fits ? 'disk' : 'full'
    },

    /** Deletes a ship. Returns whether there was one. */
    remove(account: Account, shipId: string): boolean {
      const left = account.ships.filter(({ id }) => id !== shipId)
      if (left.length === account.ships.length) return false
      account.ships = left
      saveShips(account)
      return true
    },

    /** Finds a ship that a player may use: one of their own, or a public one. */
    findShip: (account: Account, designId: string): Blueprint | null =>
      findBlueprint(designId, account.ships, publicShips),

    setLastShip(account: Account, designId: string): void {
      if (account.lastShip === designId) return
      account.lastShip = designId
      saveAccount(account)
    },

    hasSandbox: (account: Account): boolean => store.exists(file(account, 'sandbox')),
    loadSandbox: (account: Account): unknown => store.read(file(account, 'sandbox')),
    keepSandbox: (account: Account, sandbox: unknown): boolean => store.write(file(account, 'sandbox'), sandbox),
    loadBelt: (account: Account): unknown => store.read(file(account, 'belt')),
    keepBelt: (account: Account, fleet: unknown): boolean => store.write(file(account, 'belt'), fleet),
  }
}
