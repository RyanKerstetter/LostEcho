import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Account } from '../../src/client/account.ts'
import type { AccountView, ClientMessage } from '../../src/net/protocol.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { smallShip } from '../sim/blueprints.ts'

const view = (): AccountView => ({
  token: 'secret',
  name: 'ADA',
  mine: [smallShip],
  shared: [BRAWLER_PLANS],
  lastShip: null,
})
const setUp = () => {
  const sent: ClientMessage[] = []
  const account = new Account((message) => sent.push(message))
  account.receive({ type: 'account', account: view() })
  return { account, sent }
}

describe('the account as the page knows it', () => {
  it('is empty before the player has logged in', () => {
    const account = new Account(() => {})
    assert.deepEqual([account.name, account.mine], ['', []])
  })

  it('finds a ship among the player’s own and the public ones', () => {
    const { account } = setUp()
    assert.equal(account.find('ship-a'), smallShip)
    assert.equal(account.find('brawler'), BRAWLER_PLANS)
    assert.equal(account.find('nothing'), null)
    assert.equal(account.isPublic('brawler'), true)
    assert.equal(account.isPublic('ship-a'), false)
  })

  it('has saved a ship only once the server says so', () => {
    const { account, sent } = setUp()
    const changed = { ...smallShip, name: 'DART 2' }
    assert.equal(account.isSaved(smallShip), true)
    account.save(changed)
    assert.deepEqual(sent, [{ type: 'save', ship: changed }])
    assert.equal(account.isSaved(changed), false)
    const before = account.version
    account.receive({ type: 'saved', ship: changed })
    assert.equal(account.isSaved(changed), true)
    assert.equal(account.isSaved(smallShip), false)
    assert.deepEqual(account.mine, [changed])
    assert.ok(account.version > before)
  })

  it('compares ships by what is in them, in whatever order', () => {
    const { account } = setUp()
    const reversed = Object.fromEntries(Object.entries(smallShip).reverse()) as unknown as typeof smallShip
    assert.equal(account.isSaved(reversed), true)
  })

  it('takes out what was deleted, here or on another page', () => {
    const { account } = setUp()
    account.receive({ type: 'deleted', id: 'ship-a' })
    assert.deepEqual(account.mine, [])
    assert.equal(account.find('ship-a'), null)
  })

  it('knows why something was not saved, until the next try', () => {
    const { account } = setUp()
    account.receive({ type: 'notSaved', id: 'ship-a', reason: 'full' })
    assert.equal(account.problem, 'full')
    account.save(smallShip)
    assert.equal(account.problem, null)
  })
})
