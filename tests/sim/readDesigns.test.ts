import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { designFile, readBlueprint, readConfig, readDesigns, readHull, readLayout } from '../../src/sim/ships/read.ts'
import { blockRows, smallConfig, smallHull, smallLayout, smallShip } from './blueprints.ts'

/** What arrives after a trip through a file or over the network. */
const sent = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

describe('reading a hull, layout or configuration', () => {
  it('gives back what was saved', () => {
    assert.deepEqual(readHull(sent(smallHull)), smallHull)
    assert.deepEqual(readLayout(sent(smallLayout)), smallLayout)
    assert.deepEqual(readConfig(sent(smallConfig)), smallConfig)
    const labelled = { ...smallLayout, parts: [{ ...smallLayout.parts[0], label: 'BRAIN' }], mounts: [] }
    assert.deepEqual(readLayout(sent(labelled)), labelled)
    const unregulated = { ...smallConfig, lines: [{ ...smallConfig.lines[0], valve: null }] }
    assert.deepEqual(readConfig(sent(unregulated)), unregulated)
  })

  it('leaves out anything it doesn’t know', () => {
    assert.deepEqual(readHull({ ...smallHull, colour: 'red' }), smallHull)
  })

  it('reads tiles with one kind of wall all around, as they were always saved, and with others on each side', () => {
    const tiles = [
      [0, 0, 0, 2, 80],
      [0, 0, 2, 1, [null, null, 5, null, 300, 80]],
    ]
    assert.deepEqual(readHull(sent({ ...smallHull, tiles }))?.tiles, tiles)
  })

  it('reads tiles of solid slag', () => {
    const tiles = [...smallHull.tiles, [0, 0, -5, 1, 'slag']]
    assert.deepEqual(readHull(sent({ ...smallHull, tiles }))?.tiles, tiles)
    assert.equal(readHull(sent({ ...smallHull, tiles: [[0, 0, 0, 1, 'gold']] })), null)
  })

  it('refuses a hull that makes no sense', () => {
    const wrong: [string, object][] = [
      ['no walls', { wallMm: 0 }],
      ['walls that are too thick', { wallMm: 501 }],
      ['walls that are not a number', { wallMm: '10' }],
      ['a tile with five sides', { tiles: [[0, 0, 0, 1, [1, 1, 1, 1, 1]]] }],
      ['a side that is too thick', { tiles: [[0, 0, 0, 1, [1, 1, 1, 1, 1, 501]]] }],
      ['tiles too far out', { tiles: [[13, 0, 0, 1]] }],
      ['a row that is too long', { tiles: [[0, 0, 0, 40]] }],
      ['half a tile', { tiles: [[0, 0, 0.5, 1]] }],
      ['a tile twice', { tiles: [...smallHull.tiles, [0, 0, 0, 1]] }],
      ['too many tiles', { tiles: blockRows([-12, -12, -10], [25, 25, 10]) }],
      ['tiles that are not a list', { tiles: 'all' }],
      ['a side that does not exist', { hardpoints: [{ ...smallHull.hardpoints[0], side: 'up' }] }],
      ['two hardpoints with one id', { hardpoints: [smallHull.hardpoints[0], smallHull.hardpoints[0]] }],
      ['a thruster that is a reactor', { thrusters: [{ ...smallHull.thrusters[0], part: 'reactor-250' }] }],
      ['an unknown thruster', { thrusters: [{ ...smallHull.thrusters[0], part: 'warp-drive' }] }],
      ['a thruster a long way off', { thrusters: [{ ...smallHull.thrusters[0], at: [1e9, 0, 0] }] }],
    ]
    for (const [what, changes] of wrong) assert.equal(readHull(sent({ ...smallHull, ...changes })), null, what)
    for (const nothing of [null, 7, 'hull', [], {}]) assert.equal(readHull(nothing), null)
  })

  it('refuses a layout that makes no sense', () => {
    const [part] = smallLayout.parts
    const wrong: [string, object][] = [
      ['an unknown part', { parts: [{ ...part, part: 'cloak' }] }],
      ['a turn that does not exist', { parts: [{ ...part, axes: 'xxz' }] }],
      ['two parts with one id', { parts: [part, part] }],
      ['a part and a mount with one id', { parts: [part], mounts: [{ ...smallLayout.mounts[0], id: part.id }] }],
      ['the id of the hull', { parts: [{ ...part, id: 'hull' }] }],
      ['too many parts', { parts: Array.from({ length: 401 }, (_, i) => ({ ...part, id: `part-${i}` })) }],
    ]
    for (const [what, changes] of wrong) assert.equal(readLayout(sent({ ...smallLayout, ...changes })), null, what)
  })

  it('reads configurations from before there were railguns, which are then allowed to fire', () => {
    const old = {
      ...smallConfig,
      start: {
        radiatorsOut: true,
        weaponsFree: { autocannon: true, ciws: false },
        fireFromM: { autocannon: null, ciws: 2000 },
      },
    }
    assert.deepEqual(readConfig(sent(old))?.start.weaponsFree, { autocannon: true, ciws: false, railgun: true })
    assert.deepEqual(readConfig(sent(old))?.start.fireFromM, { autocannon: null, ciws: 2000, railgun: null })
    const far = { ...smallConfig.start, fireFromM: { autocannon: null, ciws: null, railgun: 500_000 } }
    assert.equal(readConfig(sent({ ...smallConfig, start: far }))?.start.fireFromM.railgun, 500_000)
  })

  it('refuses a configuration that makes no sense', () => {
    const [line] = smallConfig.lines
    const wrong: [string, object][] = [
      ['two lines with one id', { lines: [line, line] }],
      ['a regulator without a number', { lines: [{ ...line, valve: { block: 'regulator-1' } }] }],
      ['a line that is neither open nor shut', { lines: [{ ...line, open: 'yes' }] }],
      [
        'a range out of reach',
        { start: { ...smallConfig.start, fireFromM: { autocannon: -5, ciws: null, railgun: null } } },
      ],
      ['a feed that is not a name', { feeds: { 'thruster-1': 7 } }],
      ['no settings', { start: null }],
    ]
    for (const [what, changes] of wrong) assert.equal(readConfig(sent({ ...smallConfig, ...changes })), null, what)
  })
})

describe('reading a ship', () => {
  it('gives back what was saved', () => assert.deepEqual(readBlueprint(sent(smallShip)), smallShip))

  it('refuses one that makes no sense', () => {
    const wrong: [string, object][] = [
      ['no name', { name: '' }],
      ['only spaces for a name', { name: '   ' }],
      ['a very long name', { name: 'X'.repeat(25) }],
      ['a line break in the name', { name: 'A\nB' }],
      ['an odd id', { id: '../../secrets' }],
      ['no layout', { layout: undefined }],
      ['a hull without walls', { hull: { ...smallHull, wallMm: 0 } }],
    ]
    for (const [what, changes] of wrong) assert.equal(readBlueprint(sent({ ...smallShip, ...changes })), null, what)
  })

  it('reads the plans of a ship from when each of its parts had a name', () => {
    const old = {
      hull: { id: 'hull-a', name: 'DART', ...smallHull },
      layout: { id: 'layout-a', name: 'STANDARD', hullId: 'hull-a', ...smallLayout },
      config: { id: 'ship-a', name: 'DART ONE', layoutId: 'layout-a', ...smallConfig },
    }
    assert.deepEqual(readBlueprint(sent(old)), smallShip)
  })
})

describe('a file of ships', () => {
  it('comes back as it was saved', () => {
    assert.deepEqual(readDesigns(sent(designFile([smallShip]))), { ships: [smallShip], unread: { ships: [] } })
  })

  it('is still of use if something in it can’t be read, which is kept as it is', () => {
    const wrong = { ...smallShip, hull: 'thick' }
    const { ships, unread } = readDesigns(sent({ version: 2, ships: [wrong, smallShip] }))
    assert.deepEqual([ships, unread], [[smallShip], { ships: [wrong] }])
    assert.deepEqual(readDesigns('nonsense'), { ships: [], unread: { ships: [] } })
  })
})

describe('a file from when hulls, layouts and configurations were saved one by one', () => {
  const hull = (id: string, name: string) => ({ id, name, ...smallHull })
  const layout = (id: string, name: string, hullId: string) => ({ id, name, hullId, ...smallLayout })
  const config = (id: string, name: string, layoutId: string) => ({ id, name, layoutId, ...smallConfig })
  const read = (file: object, others = [BRAWLER_PLANS]) => readDesigns(sent({ version: 1, ...file }), others)
  const names = (file: object) => read(file).ships.map(({ id, name }) => [id, name])

  it('gives one ship for the three, with the name of the hull', () => {
    const { ships, unread } = read({
      hulls: [hull('hull-a', 'DART')],
      layouts: [layout('layout-a', 'DART 2', 'hull-a')],
      configs: [config('ship-a', 'DART 2', 'layout-a')],
    })
    assert.deepEqual([ships, unread], [[smallShip], { ships: [] }])
  })

  it('gives a ship for every configuration, each with a name of its own', () => {
    const file = {
      hulls: [hull('h', 'DART')],
      layouts: [layout('l', 'STANDARD', 'h'), layout('m', 'MINER', 'h')],
      configs: [config('a', 'HOT', 'l'), config('b', 'COLD', 'l'), config('c', 'cold', 'm'), config('d', 'dart', 'm')],
    }
    assert.deepEqual(names(file), [
      ['a', 'DART'],
      ['b', 'COLD'],
      ['c', 'MINER'],
      ['d', 'DART 2'],
    ])
  })

  it('gives a ship for a hull or a layout that was never finished', () => {
    const { ships } = read({
      hulls: [hull('bare', 'BARE'), hull('h', 'HALF')],
      layouts: [layout('l', 'HALF', 'h')],
    })
    assert.deepEqual(
      ships.map(({ id, name, layout: { parts } }) => [id, name, parts.length]),
      [
        ['bare', 'BARE', 0],
        ['l', 'HALF', 8],
      ],
    )
    assert.ok(ships[1].config.lines.length > 0, 'with coolant lines that work')
  })

  it('finds the public ship that something was based on', () => {
    const file = {
      layouts: [layout('l', 'MINE', 'brawler-hull')],
      configs: [config('c', 'WARM', 'l'), config('d', 'COOL', 'brawler-standard')],
    }
    const { ships, unread } = read(file)
    assert.deepEqual(names(file), [
      ['c', 'WARM'],
      ['d', 'COOL'],
    ])
    assert.ok(ships.every((ship) => ship.hull === BRAWLER_PLANS.hull))
    assert.deepEqual([ships[0].layout, ships[1].layout], [smallLayout, BRAWLER_PLANS.layout])
    assert.deepEqual(unread, { ships: [] })
  })

  it('keeps what can’t be made into a ship', () => {
    const wrong = { ...hull('w', 'WARP'), thrusters: [{ id: 't', part: 'warp-drive', at: [0, 0, 9] }] }
    const file = {
      hulls: [wrong],
      layouts: [layout('l', 'WARP', 'w')],
      configs: [config('c', 'WARP', 'l'), config('d', 'LOST', 'gone')],
    }
    const { ships, unread } = read(file)
    assert.deepEqual([ships, unread], [[], { ships: [], ...file }])
    const again = readDesigns(sent({ version: 2, ...unread }), [BRAWLER_PLANS])
    assert.deepEqual(again.unread, unread)
  })
})
