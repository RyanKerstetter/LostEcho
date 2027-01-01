import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readClientMessage } from '../../src/net/protocol.ts'
import { smallHull, smallShip } from '../sim/blueprints.ts'

const read = (value: unknown) => readClientMessage(JSON.stringify(value))
const settings = { topSpeedMps: null, stopAtWaypoint: true, flybySpeedMps: 300, flybyDistanceM: 500, standoffM: 1500 }

describe('messages from a browser', () => {
  it('are accepted when they make sense', () => {
    assert.deepEqual(read({ type: 'join', code: 'ABCDE', token: null }), { type: 'join', code: 'ABCDE', token: null })
    const command = { type: 'waypoint', shipId: 3, position: { x: 1, y: 2, z: 3 } }
    assert.deepEqual(read({ type: 'command', command }), { type: 'command', command })
  })

  it('can pick a target, lock on to it, let the guns fire, and set up the autopilot', () => {
    for (const command of [
      { type: 'target', shipId: 1, contactId: 'S04' },
      { type: 'target', shipId: 1, contactId: null },
      { type: 'lock', shipId: 1, on: true },
      { type: 'weapon', shipId: 1, weapon: 'autocannon', on: true },
      { type: 'weapon', shipId: 1, weapon: 'ciws', on: false },
      { type: 'fireFrom', shipId: 1, weapon: 'ciws', rangeM: 2000 },
      { type: 'fireFrom', shipId: 1, weapon: 'autocannon', rangeM: null },
      { type: 'noseOn', shipId: 1, on: true },
      { type: 'pointing', shipId: 1, mode: 'target' },
      { type: 'autopilot', shipId: 1, mode: 'intercept' },
      { type: 'autopilot', shipId: 1, mode: 'flyby' },
      { type: 'autopilot', shipId: 1, mode: 'evade' },
      { type: 'pointing', shipId: 1, mode: 'rock' },
      { type: 'mine', shipId: 1, rockId: '-3,2,0' },
      { type: 'mine', shipId: 1, rockId: null },
      { type: 'laser', shipId: 1, on: true },
      { type: 'scan', shipId: 1, rockId: '-3,2,0' },
      { type: 'saveRock', shipId: 1, rockId: '-3,2,0', saved: true },
      { type: 'dump', shipId: 1, item: 'ore--3,2,0' },
      { type: 'autopilotSettings', shipId: 1, settings },
      { type: 'autopilotSettings', shipId: 1, settings: { ...settings, topSpeedMps: 250 } },
    ])
      assert.deepEqual(read({ type: 'command', command }), { type: 'command', command })
  })

  it('can log a player in, save their ships and run a sandbox', () => {
    for (const message of [
      { type: 'hello', token: null },
      { type: 'hello', token: 'abc_-123' },
      { type: 'register', name: 'ADA' },
      { type: 'save', ship: smallShip },
      { type: 'delete', id: 'ship-a' },
      { type: 'belt' },
      { type: 'mode', mode: 'battle' },
      { type: 'fleet', side: 'host', designId: 'brawler', add: true },
      { type: 'fleet', side: 'guest', designId: 'ship-a', add: false },
      { type: 'sameShips', same: false },
      { type: 'start', fresh: true },
      { type: 'sandbox', action: { type: 'spawn', designId: 'brawler', enemy: false, nearId: 3 } },
      { type: 'sandbox', action: { type: 'spawn', designId: 'brawler', enemy: true, nearId: null } },
      { type: 'sandbox', action: { type: 'remove', shipId: 3 } },
      { type: 'sandbox', action: { type: 'developer', on: true } },
      { type: 'sandbox', action: { type: 'changeTeam', shipId: 3 } },
      { type: 'sandbox', action: { type: 'pilot', shipId: 3 } },
      { type: 'sandbox', action: { type: 'refill', shipId: 3 } },
      { type: 'command', command: { type: 'valve', shipId: 1, line: 'line-1', open: false } },
    ])
      assert.deepEqual(read(message), message, JSON.stringify(message))
    assert.deepEqual(read({ type: 'register', name: '  ADA  ' }), { type: 'register', name: 'ADA' })
  })

  it('are thrown away when they are broken, unknown or the wrong shape', () => {
    assert.equal(readClientMessage('{not json'), null)
    for (const bad of [
      null,
      7,
      [],
      { type: 'nonsense' },
      { type: 'join' },
      { type: 'join', code: 5, token: null },
      { type: 'command' },
      { type: 'hello' },
      { type: 'hello', token: 'x'.repeat(200) },
      { type: 'register', name: '' },
      { type: 'register', name: 'X'.repeat(100) },
      { type: 'save', ship: smallHull },
      { type: 'save', ship: { ...smallShip, name: '' } },
      { type: 'save', kind: 'planet', item: smallHull },
      { type: 'save', ship: { ...smallShip, hull: { ...smallHull, wallMm: -1 } } },
      { type: 'delete', id: '../..' },
      { type: 'mode', mode: 'race' },
      { type: 'start' },
      { type: 'sandbox', action: { type: 'spawn', designId: 'brawler', enemy: 'yes', nearId: null } },
      { type: 'sandbox', action: { type: 'remove' } },
      { type: 'sandbox', action: { type: 'cheat', shipId: 3 } },
      { type: 'command', command: { type: 'valve', shipId: 1, line: 'line-1' } },
      { type: 'command', command: { type: 'explode', shipId: 1 } },
      { type: 'command', command: { type: 'radar', shipId: '1', on: true } },
      { type: 'command', command: { type: 'radar', shipId: 1, on: 'yes' } },
      { type: 'command', command: { type: 'waypoint', shipId: 1, position: { x: 1, y: 2 } } },
      { type: 'command', command: { type: 'waypoint', shipId: 1, position: { x: 1e99, y: 0, z: 0 } } },
      { type: 'command', command: { type: 'attitude', shipId: 1, orientation: { x: 0, y: 0, z: 0, w: 0 } } },
      { type: 'command', command: { type: 'autopilot', shipId: 1, mode: 'win' } },
      { type: 'command', command: { type: 'weapon', shipId: 1, weapon: 'laser', on: true } },
      { type: 'command', command: { type: 'weapon', shipId: 1, weapon: 'ciws' } },
      { type: 'command', command: { type: 'fireFrom', shipId: 1, weapon: 'ciws', rangeM: -1 } },
      { type: 'command', command: { type: 'fireFrom', shipId: 1, weapon: 'laser', rangeM: 2000 } },
      { type: 'command', command: { type: 'fireFrom', shipId: 1, weapon: 'ciws' } },
      { type: 'command', command: { type: 'autopilotSettings', shipId: 1, settings: { topSpeedMps: 100 } } },
      { type: 'command', command: { type: 'autopilotSettings', shipId: 1, settings: { ...settings, topSpeedMps: 0 } } },
      { type: 'command', command: { type: 'autopilotSettings', shipId: 1, settings: { ...settings, standoffM: 1 } } },
      {
        type: 'command',
        command: { type: 'autopilotSettings', shipId: 1, settings: { ...settings, flybyDistanceM: -5 } },
      },
      { type: 'command', command: { type: 'target', shipId: 1 } },
      { type: 'command', command: { type: 'target', shipId: 1, contactId: 'S'.repeat(100) } },
      { type: 'command', command: { type: 'lock', shipId: 1 } },
      { type: 'command', command: { type: 'cruise', shipId: 1, mps: 500 } },
      { type: 'command', command: { type: 'repair', shipId: 1, slot: null } },
    ])
      assert.equal(read(bad), null, JSON.stringify(bad))
  })

  it('lose any extra fields, so nothing unexpected gets into the game', () => {
    assert.deepEqual(
      read({ type: 'command', command: { type: 'radar', shipId: 1, on: true, team: 1, __proto__x: 1 } }),
      {
        type: 'command',
        command: { type: 'radar', shipId: 1, on: true },
      },
    )
  })
})
