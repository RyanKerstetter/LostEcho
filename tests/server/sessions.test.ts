import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import type { ClientMessage, ServerMessage } from '../../src/net/protocol.ts'
import { createAccounts } from '../../src/server/accounts.ts'
import { createLobbies } from '../../src/server/lobbies.ts'
import { createSessions, type Page } from '../../src/server/sessions.ts'
import { createSharedBelt } from '../../src/server/sharedBelt.ts'
import { createStore } from '../../src/server/store.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { smallShip } from '../sim/blueprints.ts'

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'space-game-test-'))
after(() => fs.rmSync(folder, { recursive: true, force: true }))

let folders = 0
const setUp = (data = path.join(folder, String(++folders))) => {
  const clock = { now: 0 }
  const now = () => clock.now
  const publicShips = [BRAWLER_PLANS]
  const store = createStore(data)
  const accounts = createAccounts({ store, publicShips })
  const lobbies = createLobbies({ now, seed: () => 1 })
  const file = {
    load: () => store.read('world/belt.json'),
    keep: (saved: unknown) => store.write('world/belt.json', saved),
  }
  const belt = createSharedBelt({ now, seed: () => 1, file })
  const sessions = createSessions({ accounts, belt, lobbies, publicShips, now })
  /** Opens a page in a browser that has this token, if any. */
  const visit = (token: string | null = null) => {
    const inbox: ServerMessage[] = []
    const page: Page = { send: (message) => inbox.push(message) }
    const say = (message: ClientMessage) => sessions.receive(page, message)
    say({ type: 'hello', token })
    return {
      inbox,
      say,
      close: () => sessions.disconnect(page),
      last: <T extends ServerMessage['type']>(type: T) =>
        inbox.filter((message) => message.type === type).at(-1) as Of<T> | undefined,
    }
  }
  const wait = (ms: number) => {
    for (let passed = 0; passed < ms; passed += 50) {
      clock.now += 50
      lobbies.update()
      belt.update()
    }
  }
  return { data, visit, wait, belt, lobbies }
}
const saveShip = ({ say }: ReturnType<ReturnType<typeof setUp>['visit']>) => {
  say({ type: 'save', ship: smallShip })
}

describe('logging in', () => {
  it('asks a new browser for a name, and remembers it by its token from then on', () => {
    const { visit } = setUp()
    const first = visit()
    assert.deepEqual(first.inbox, [{ type: 'nameless' }])
    first.say({ type: 'register', name: 'ADA' })
    const { account } = first.last('account')!
    assert.equal(account.name, 'ADA')

    const again = visit(account.token)
    assert.equal(again.last('nameless'), undefined)
    assert.deepEqual(again.last('account')?.account, account)
  })

  it('works after the server restarts', () => {
    const { data, visit } = setUp()
    const page = visit()
    page.say({ type: 'register', name: 'ADA' })
    saveShip(page)
    const back = setUp(data).visit(page.last('account')!.account.token)
    assert.equal(back.last('account')?.account.name, 'ADA')
    assert.deepEqual(back.last('account')?.account.mine, [smallShip])
  })

  it('asks a browser with a token nobody knows for a name too', () => {
    const { visit } = setUp()
    assert.ok(visit('made-up').last('nameless'))
  })

  it('shows everyone the public ships', () => {
    const { visit } = setUp()
    const page = visit()
    page.say({ type: 'register', name: 'ADA' })
    const { shared, mine } = page.last('account')!.account
    assert.deepEqual(shared, [BRAWLER_PLANS])
    assert.deepEqual(mine, [])
  })

  it('can’t be used to fill up the disk', () => {
    const { visit, wait } = setUp()
    const join = () => {
      const page = visit()
      page.say({ type: 'register', name: 'BOT' })
      return page.last('account') !== undefined
    }
    const joined = Array.from({ length: 500 }, join).filter(Boolean).length
    assert.ok(joined >= 10 && joined < 100, `${joined} got in`)
    wait(60_000)
    assert.ok(join(), 'others can get in again after a while')
  })
})

describe('saving a design', () => {
  it('tells every page that the player has open, and nobody else', () => {
    const { visit } = setUp()
    const first = visit()
    first.say({ type: 'register', name: 'ADA' })
    const second = visit(first.last('account')!.account.token)
    const stranger = visit()
    stranger.say({ type: 'register', name: 'BOB' })
    first.say({ type: 'save', ship: smallShip })
    for (const page of [first, second]) assert.deepEqual(page.last('saved')?.ship, smallShip)
    assert.equal(stranger.last('saved'), undefined)
    second.say({ type: 'delete', id: smallShip.id })
    assert.deepEqual(first.last('deleted')?.id, smallShip.id)
  })

  it('says why when it isn’t possible', () => {
    const { visit } = setUp()
    const page = visit()
    page.say({ type: 'register', name: 'ADA' })
    page.say({ type: 'save', ship: BRAWLER_PLANS })
    assert.deepEqual(page.last('notSaved'), { type: 'notSaved', id: BRAWLER_PLANS.id, reason: 'public' })
  })

  it('needs an account', () => {
    const { visit } = setUp()
    const nobody = visit()
    saveShip(nobody)
    nobody.say({ type: 'create' })
    assert.deepEqual(nobody.inbox, [{ type: 'nameless' }])
  })

  it('makes the ship ready to be spawned', () => {
    const { visit, wait } = setUp()
    const page = visit()
    page.say({ type: 'register', name: 'ADA' })
    page.say({ type: 'create' })
    page.say({ type: 'start', fresh: true })
    saveShip(page)
    page.say({ type: 'sandbox', action: { type: 'spawn', designId: smallShip.id, enemy: false, nearId: null } })
    wait(200)
    assert.equal(page.last('snapshot')?.snapshot.ships.length, 2)
  })
})

describe('the belt and the lobbies', () => {
  it('are two places, and a player is in one of them at a time', () => {
    const { visit, wait, belt, lobbies } = setUp()
    const page = visit()
    page.say({ type: 'belt' })
    assert.equal(belt.count(), 0, 'not without a name')
    page.say({ type: 'register', name: 'ADA' })
    page.say({ type: 'create' })
    page.say({ type: 'belt' })
    assert.deepEqual([belt.count(), lobbies.count()], [1, 0])
    assert.equal(page.last('match')?.mode, 'belt')
    wait(200)
    const [{ id }] = page.last('snapshot')!.snapshot.ships
    page.say({ type: 'command', command: { type: 'radar', shipId: id, on: true } })
    wait(200)
    const { components } = page.last('snapshot')!.snapshot.ships[0]
    assert.ok(components.some(({ state }) => 'transmitting' in state && state.transmitting))

    page.say({ type: 'create' })
    page.say({ type: 'start', fresh: true })
    assert.equal(page.last('match')?.mode, 'sandbox')
    wait(61_000)
    assert.equal(belt.count(), 0)
  })

  it('keep what a player has in the belt in their account, also when they just close the page', () => {
    const { data, visit, wait } = setUp()
    const page = visit()
    page.say({ type: 'register', name: 'ADA' })
    page.say({ type: 'belt' })
    page.say({ type: 'sandbox', action: { type: 'spawn', designId: 'brawler', enemy: false, nearId: null } })
    wait(2000)
    const where = page.last('snapshot')!.snapshot.ships.map(({ position }) => position)
    page.close()
    const later = setUp(data)
    const back = later.visit(page.last('account')!.account.token)
    back.say({ type: 'belt' })
    later.wait(200)
    assert.deepEqual(
      back.last('snapshot')!.snapshot.ships.map(({ position }) => position),
      where,
    )
  })
})

describe('progress', () => {
  it('is kept: the last ship and the sandbox are there when the player comes back', () => {
    const { data, visit, wait } = setUp()
    const page = visit()
    page.say({ type: 'register', name: 'ADA' })
    saveShip(page)
    page.say({ type: 'create' })
    page.say({ type: 'start', fresh: true })
    page.say({ type: 'sandbox', action: { type: 'spawn', designId: smallShip.id, enemy: false, nearId: null } })
    wait(5000)
    page.close()

    const later = setUp(data)
    const back = later.visit(page.last('account')!.account.token)
    assert.equal(back.last('account')?.account.lastShip, smallShip.id)
    back.say({ type: 'create' })
    assert.equal(back.last('lobby')?.lobby.hasSaved, true)
    back.say({ type: 'start', fresh: false })
    later.wait(200)
    const { ships, time } = back.last('snapshot')!.snapshot
    assert.equal(ships.length, 2)
    assert.ok(time > 5)
  })
})
