import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readClientMessage } from '../../src/net/protocol.ts'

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
      { type: 'autopilotSettings', shipId: 1, settings },
      { type: 'autopilotSettings', shipId: 1, settings: { ...settings, topSpeedMps: 250 } },
    ])
      assert.deepEqual(read({ type: 'command', command }), { type: 'command', command })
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
