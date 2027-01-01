import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { battleShips, fleetRows } from '../../src/client/lobby/fleet.ts'
import type { FleetEntry } from '../../src/net/protocol.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { smallShip } from '../sim/blueprints.ts'
import { OUTPOST } from '../sim/stations.ts'
import { noAccount } from './match.ts'

const account = noAccount()
account.shared = [BRAWLER_PLANS, OUTPOST]
const loose = { parts: smallShip.layout.parts.slice(0, 1), mounts: [] }
account.mine = [smallShip, { ...smallShip, id: 'two', name: 'TWO', layout: loose }]
const lobby = (fleet: FleetEntry[], you: 0 | 1 = 0) => ({ fleet, you })
const BRAWLERS: FleetEntry = { designId: 'brawler', name: 'BRAWLER', count: 2 }

describe('the menu of ships for a battle', () => {
  it('has the own ones of the host and the public ones, but no stations', () => {
    const { mine, shared } = battleShips(account)
    assert.deepEqual(
      mine.map(({ id, ready }) => [id, ready]),
      [
        ['ship-a', true],
        ['two', false],
      ],
    )
    assert.deepEqual(
      shared.map(({ id, ready }) => [id, ready]),
      [['brawler', true]],
    )
  })
})

describe('the ships picked for a battle', () => {
  const DARTS: FleetEntry = { designId: 'ship-a', name: 'DART', count: 1 }

  it('are listed with how many there are of each, and nothing else is', () => {
    const { rows, total } = fleetRows(account, lobby([BRAWLERS, DARTS]))
    assert.equal(total, 3)
    assert.deepEqual(rows, [
      { ...BRAWLERS, canAdd: true },
      { ...DARTS, canAdd: true },
    ])
  })

  it('stay in the list when they were deleted, and can only be taken out', () => {
    const gone: FleetEntry = { designId: 'gone', name: 'OLD ONE', count: 1 }
    assert.deepEqual(fleetRows(account, lobby([gone])).rows, [{ ...gone, canAdd: false }])
  })

  it('can not be more than there is room for', () => {
    const full = [{ ...BRAWLERS, count: SETTINGS.mostShipsPerTeam - 1 }, DARTS]
    assert.ok(fleetRows(account, lobby(full)).rows.every(({ canAdd }) => !canAdd))
  })

  it('are only shown to the guest', () => {
    assert.deepEqual(fleetRows(account, lobby([BRAWLERS], 1)).rows, [{ ...BRAWLERS, canAdd: false }])
  })
})
