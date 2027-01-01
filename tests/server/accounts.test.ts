import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { type Account, createAccounts } from '../../src/server/accounts.ts'
import { createStore } from '../../src/server/store.ts'
import { readPublicShips } from '../../src/server/publicShips.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { smallConfig, smallHull, smallLayout, smallShip } from '../sim/blueprints.ts'

const folders: string[] = []
const newFolder = () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'space-game-test-'))
  folders.push(folder)
  return folder
}
after(() => folders.forEach((folder) => fs.rmSync(folder, { recursive: true, force: true })))

const publicShips = [BRAWLER_PLANS]
/** Opens the accounts in a folder, as the server does when it starts. */
const open = (folder: string) => createAccounts({ store: createStore(folder), publicShips })
const register = (accounts: ReturnType<typeof open>, name = 'ADA') => {
  const made = accounts.register(name)
  assert.ok(made)
  return made
}
const everyFile = (folder: string): string[] =>
  fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .flatMap((entry) => (entry.isFile() ? [path.join(entry.parentPath, entry.name)] : []))
const designsIn = (folder: string) => everyFile(folder).find((name) => name.endsWith('designs.json'))!
const saveShip = (accounts: ReturnType<typeof open>, account: Account) => {
  assert.equal(accounts.save(account, smallShip), null)
}

describe('an account', () => {
  it('is made from a name alone, and found again by its token', () => {
    const accounts = open(newFolder())
    const { account, token } = register(accounts, 'ADA')
    assert.equal(account.name, 'ADA')
    assert.equal(accounts.login(token), account)
    assert.notEqual(register(accounts, 'ADA').token, token, 'two players may have the same name')
  })

  it('can’t be opened with anything but its token', () => {
    const folder = newFolder()
    const accounts = open(folder)
    const { account } = register(accounts)
    for (const wrong of ['', 'nonsense', account.id, '../accounts', 'x'.repeat(1000)])
      assert.equal(accounts.login(wrong), null, wrong)
  })

  it('never writes the token down', () => {
    const folder = newFolder()
    const { token } = register(open(folder))
    for (const file of everyFile(folder)) {
      assert.ok(!file.includes(token))
      assert.ok(!fs.readFileSync(file, 'utf8').includes(token))
    }
  })

  it('is still there after the server restarts, with everything in it', () => {
    const folder = newFolder()
    const before = open(folder)
    const { account, token } = register(before)
    saveShip(before, account)
    before.setLastShip(account, 'ship-a')
    before.keepSandbox(account, { version: 1, seed: 5 })

    const again = open(folder).login(token)
    assert.ok(again)
    assert.equal(again.name, 'ADA')
    assert.deepEqual(again.ships, [smallShip])
    assert.equal(again.lastShip, 'ship-a')
    assert.deepEqual(open(folder).loadSandbox(again), { version: 1, seed: 5 })
  })
})

describe('saved ships', () => {
  it('replace an older version of the same one', () => {
    const accounts = open(newFolder())
    const { account } = register(accounts)
    saveShip(accounts, account)
    assert.equal(accounts.save(account, { ...smallShip, name: 'DART 2' }), null)
    assert.deepEqual(
      account.ships.map(({ name }) => name),
      ['DART 2'],
    )
  })

  it('are in one file, in the same format as a ship that is shared', () => {
    const folder = newFolder()
    const accounts = open(folder)
    const { account } = register(accounts)
    saveShip(accounts, account)
    assert.deepEqual(JSON.parse(fs.readFileSync(designsIn(folder), 'utf8')), { version: 2, ships: [smallShip] })
  })

  it('never replace a public one', () => {
    const accounts = open(newFolder())
    const { account } = register(accounts)
    assert.equal(accounts.save(account, { ...smallShip, id: 'brawler' }), 'public')
    assert.equal(accounts.findShip(account, 'brawler'), BRAWLER_PLANS)
  })

  it('belong to one player', () => {
    const accounts = open(newFolder())
    const { account: ada } = register(accounts, 'ADA')
    const { account: bob } = register(accounts, 'BOB')
    saveShip(accounts, ada)
    assert.ok(accounts.findShip(ada, 'ship-a'))
    assert.equal(accounts.findShip(bob, 'ship-a'), null)
  })

  it('are limited in number', () => {
    const accounts = open(newFolder())
    const { account } = register(accounts)
    account.ships = Array.from({ length: 399 }, (_, i) => ({ ...smallShip, id: `s-${i}` }))
    assert.equal(accounts.save(account, { ...smallShip, id: 's-399' }), null)
    assert.equal(accounts.save(account, { ...smallShip, id: 's-400' }), 'full')
    assert.equal(accounts.save(account, { ...smallShip, id: 's-1', name: 'NEW NAME' }), null)
  })

  it('are gone when they are deleted', () => {
    const folder = newFolder()
    const accounts = open(folder)
    const { account, token } = register(accounts)
    saveShip(accounts, account)
    accounts.save(account, { ...smallShip, id: 'ship-b' })
    assert.equal(accounts.remove(account, 'ship-b'), true)
    assert.deepEqual(account.ships, [smallShip])
    assert.equal(accounts.remove(account, 'ship-b'), false)
    assert.deepEqual(open(folder).login(token)?.ships, [smallShip])
  })
})

describe('an account from when hulls, layouts and configurations were saved one by one', () => {
  const old = {
    version: 1,
    hulls: [{ id: 'hull-a', name: 'DART', ...smallHull }],
    layouts: [{ id: 'layout-a', name: 'DART 2', hullId: 'hull-a', ...smallLayout }],
    configs: [
      { id: 'ship-a', name: 'DART 2', layoutId: 'layout-a', ...smallConfig },
      { id: 'mine', name: 'MY BRAWLER', layoutId: 'brawler-standard', ...BRAWLER_PLANS.config },
    ],
  }
  const setUp = () => {
    const folder = newFolder()
    const before = open(folder)
    const { account, token } = register(before)
    before.setLastShip(account, 'ship-a')
    const file = path.join(folder, 'accounts', account.id, 'designs.json')
    fs.writeFileSync(file, JSON.stringify(old))
    const accounts = open(folder)
    return { file, folder, token, accounts, account: accounts.login(token)! }
  }

  it('has every ship whole, and still knows the one that was flown last', () => {
    const { accounts, account } = setUp()
    assert.deepEqual(account.ships, [smallShip, { ...BRAWLER_PLANS, id: 'mine', name: 'MY BRAWLER' }])
    assert.equal(accounts.findShip(account, account.lastShip!), account.ships[0])
  })

  it('is left alone on the disk until something is saved, and then a copy of the old file stays', () => {
    const { file, folder, token, accounts, account } = setUp()
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), old)
    accounts.save(account, { ...smallShip, name: 'NEW' })
    accounts.save(account, { ...smallShip, name: 'NEWER' })
    assert.deepEqual(JSON.parse(fs.readFileSync(file.replace('.json', '-1.json'), 'utf8')), old)
    assert.deepEqual(
      open(folder)
        .login(token)
        ?.ships.map(({ name }) => name),
      ['NEWER', 'MY BRAWLER'],
    )
  })
})

describe('files on the disk', () => {
  it('are never half written: the old one stays until the new one is complete', () => {
    const folder = newFolder()
    const store = createStore(folder)
    store.write('a/b.json', { n: 1 })
    store.write('a/b.json', { n: 2 })
    assert.deepEqual(store.read('a/b.json'), { n: 2 })
    assert.deepEqual(
      everyFile(folder).map((file) => path.basename(file)),
      ['b.json'],
      'no temporary files are left',
    )
  })

  it('that are damaged are put aside, not overwritten', () => {
    const folder = newFolder()
    const accounts = open(folder)
    const { account, token } = register(accounts)
    saveShip(accounts, account)
    const file = designsIn(folder)
    fs.writeFileSync(file, '{"version":2,"ships":[{"id"')
    const again = open(folder)
    const back = again.login(token)
    assert.ok(back, 'the player can still log in')
    assert.deepEqual(back.ships, [])
    again.save(back, smallShip)
    assert.ok(
      everyFile(folder).some((name) => name.includes('damaged') && fs.readFileSync(name, 'utf8').includes('{"id"')),
    )
  })

  it('keep what this version can’t read, for a newer one that can', () => {
    const folder = newFolder()
    const accounts = open(folder)
    const { account, token } = register(accounts)
    saveShip(accounts, account)
    const file = designsIn(folder)
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    const thrusters = [{ id: 't', part: 'warp-drive', at: [0, 0, 9] }]
    const fromTheFuture = { ...smallShip, id: 'ship-z', hull: { ...smallHull, thrusters } }
    fs.writeFileSync(file, JSON.stringify({ ...saved, ships: [...saved.ships, fromTheFuture] }))
    const again = open(folder)
    const back = again.login(token)!
    assert.equal(back.ships.length, 1)
    again.save(back, { ...smallShip, name: 'CHANGED' })
    const now = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.deepEqual(now.ships, [{ ...smallShip, name: 'CHANGED' }, fromTheFuture])
  })
})

describe('the public ships', () => {
  it('are read from every file in their folder', () => {
    const folder = newFolder()
    fs.writeFileSync(path.join(folder, 'a.json'), JSON.stringify({ version: 2, ships: [smallShip] }))
    fs.writeFileSync(path.join(folder, 'b.json'), JSON.stringify({ version: 2, ships: [BRAWLER_PLANS] }))
    fs.writeFileSync(path.join(folder, 'c.json'), 'broken')
    fs.writeFileSync(path.join(folder, 'notes.txt'), 'hello')
    assert.deepEqual(readPublicShips(folder), [smallShip, BRAWLER_PLANS])
    assert.deepEqual(readPublicShips(path.join(folder, 'missing')), [])
  })

  it('include the brawler', () => {
    const ships = readPublicShips(path.resolve(import.meta.dirname, '../../public-ships'))
    assert.ok(ships.some(({ id }) => id === 'brawler'))
  })
})
