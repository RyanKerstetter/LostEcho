import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { listDesigns } from '../../../src/client/editor/openPage.ts'
import { BRAWLER_PLANS } from '../../../src/sim/ships/brawler.ts'
import { smallShip } from '../../sim/blueprints.ts'
import { OUTPOST } from '../../sim/stations.ts'

describe('the list of saved ships', () => {
  it('has one line for each, the own ones first', () => {
    assert.deepEqual(listDesigns({ mine: [smallShip, OUTPOST], shared: [BRAWLER_PLANS] }), [
      { id: 'ship-a', name: 'DART', station: false, isPublic: false },
      { id: 'outpost', name: 'OUTPOST', station: true, isPublic: false },
      { id: 'brawler', name: 'BRAWLER', station: false, isPublic: true },
    ])
  })
})
