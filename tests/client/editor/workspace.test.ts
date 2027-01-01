import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Account } from '../../../src/client/account.ts'
import { fillBox } from '../../../src/client/editor/hullEdit.ts'
import { Workspace } from '../../../src/client/editor/workspace.ts'
import type { ClientMessage } from '../../../src/net/protocol.ts'
import { type Blueprint, type Hull, tilesOf } from '../../../src/sim/ships/blueprint.ts'
import { BRAWLER_PLANS } from '../../../src/sim/ships/brawler.ts'
import { shipProblems } from '../../../src/sim/ships/checks.ts'
import { designFile } from '../../../src/sim/ships/read.ts'
import { smallConfig, smallHull, smallLayout, smallShip } from '../../sim/blueprints.ts'
import { OUTPOST } from '../../sim/stations.ts'

const more = (hull: Hull) => fillBox(hull, { min: [0, 2, 0], size: [1, 1, 1] }, null)

/** An editor with a server that saves everything it is asked to. */
function open({ mine = [smallShip], isDown = false } = {}) {
  const kept = new Map<string, string>()
  const memory = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  }
  const server = { isDown }
  const account: Account = new Account((message: ClientMessage) => {
    if (message.type === 'save' && !server.isDown) account.receive({ type: 'saved', ship: message.ship })
  })
  account.receive({
    type: 'account',
    account: { token: 't', name: 'ANN', mine, shared: [BRAWLER_PLANS], lastShip: null },
  })
  let ids = 0
  const start = () => new Workspace(account, memory, () => `ship-new-${++ids}`)
  return { account, server, kept, start, work: start() }
}

describe('designing a station', () => {
  it('starts with an empty hull that may get larger than that of a ship, and stays one', () => {
    const { work, start } = open()
    work.startNew({ station: true })
    assert.equal(work.hull.station, true)
    const wide = { min: [-20, 0, 0], size: [41, 1, 1] } as const
    const box = { min: [...wide.min], size: [...wide.size] } as Parameters<typeof fillBox>[1]
    work.change({ hull: fillBox(work.hull, box, null) })
    assert.equal(tilesOf(work.hull).size, 41)
    assert.equal(start().hull.station, true, 'as a draft')
    work.startNew()
    assert.equal(work.hull.station, undefined)
    work.change({ hull: fillBox(work.hull, box, null) })
    assert.equal(tilesOf(work.hull).size, 25, 'a ship is no wider than this')
  })
})

describe('designing a ship from nothing', () => {
  it('takes one name and one save for all of it, with every tab open from the start', () => {
    const { work, account } = open({ mine: [] })
    assert.equal(work.stage, 'hull')
    work.enter('config')
    work.enter('layout')
    assert.equal(work.stage, 'layout')
    work.enter('hull')
    work.change({ hull: smallHull })
    work.enter('layout')
    work.change({ layout: smallLayout })
    assert.equal(work.save(), 'NAME')
    work.rename('dart')
    assert.equal(work.save(), null)
    assert.deepEqual(
      account.mine.map(({ name }) => name),
      ['dart'],
    )
    const ship = account.find(work.ship.id)!
    assert.deepEqual(shipProblems(ship), [])
    assert.ok(ship.config.lines.length > 0, 'it has coolant lines that work, although CONFIG was never opened')
    assert.ok(ship.config.lines.some(({ parts }) => parts.includes('thruster-1')))
    assert.equal(work.isSaved, true)
  })
})

describe('the configuration', () => {
  const withRadar = {
    ...smallLayout,
    parts: [...smallLayout.parts, { id: 'radar-1', part: 'radar-short', at: [-1, -1, 0], axes: 'xyz' } as const],
  }
  const cooled = (work: Workspace) => work.config.lines.some(({ parts }) => parts.includes('radar-1'))

  it('takes in new components by itself until the player changes it', () => {
    const { work } = open({ mine: [] })
    work.change({ hull: smallHull })
    work.change({ layout: smallLayout })
    work.change({ layout: withRadar })
    assert.equal(cooled(work), true)
  })

  it('stays as the player made it, without what is gone and with what is new', () => {
    const { work } = open()
    work.open('ship-a')
    work.change({ layout: withRadar })
    assert.equal(cooled(work), false, 'the player decides on which line it goes')
    assert.ok(work.config.powerOrder.includes('radar-1'))
    assert.deepEqual(
      work.config.lines.map(({ name }) => name),
      smallConfig.lines.map(({ name }) => name),
    )
    work.change({ layout: { ...smallLayout, parts: smallLayout.parts.filter(({ id }) => id !== 'gyro-1') } })
    assert.ok(work.config.lines.every(({ parts }) => !parts.includes('gyro-1')))
    work.undo()
    assert.ok(work.config.lines.some(({ parts }) => parts.includes('gyro-1')))
  })
})

describe('undo', () => {
  it('goes back and forth, also from one tab to another', () => {
    const { work } = open()
    work.open('ship-a')
    work.enter('layout')
    work.change({ layout: { ...work.layout, parts: [] } })
    work.enter('hull')
    work.change({ hull: more(work.hull) })
    assert.equal(tilesOf(work.hull).size, 73)
    work.undo()
    assert.equal(tilesOf(work.hull).size, 72)
    work.undo()
    assert.deepEqual([work.stage, work.layout.parts.length], ['layout', 8])
    work.redo()
    assert.equal(work.layout.parts.length, 0)
    work.redo()
    assert.equal(work.stage, 'hull')
    assert.deepEqual([work.canUndo, work.canRedo], [true, false])
  })

  it('forgets what was undone when something else is done instead', () => {
    const { work } = open()
    work.open('ship-a')
    work.change({ hull: more(work.hull) })
    work.undo()
    work.change({ hull: { ...work.hull, wallMm: 50 } })
    assert.equal(work.canRedo, false)
  })
})

describe('saved ships', () => {
  it('open whole, on the tab that was shown', () => {
    const { work } = open()
    work.enter('config')
    work.open('ship-a')
    assert.deepEqual([work.stage, work.ship, work.isSaved], ['config', smallShip, true])
    work.open('nothing')
    assert.equal(work.ship.id, 'ship-a')
  })

  it('are saved over when they are the player’s own', () => {
    const { work, account } = open()
    work.open('ship-a')
    work.change({ hull: more(work.hull) })
    assert.equal(work.isSaved, false)
    work.save()
    assert.deepEqual(
      account.mine.map(({ id, hull }) => [id, tilesOf(hull).size]),
      [['ship-a', 73]],
    )
  })

  it('are copied when they are everyone’s', () => {
    const { work, account } = open()
    work.open('brawler')
    work.change({ hull: { ...work.hull, wallMm: 20 } })
    work.save()
    const { id, name } = work.ship
    assert.deepEqual([name, account.isPublic(id), work.isSaved], ['BRAWLER 2', false, true])
    work.undo()
    assert.equal(work.ship.id, id, 'undo changes the copy, not the original')
    assert.equal(work.hull.wallMm, BRAWLER_PLANS.hull.wallMm)
  })

  it('keep the name that a copy was given before it was saved', () => {
    const { work } = open()
    work.open('brawler')
    work.rename('TANK')
    work.save()
    assert.equal(work.ship.name, 'TANK')
  })

  it('can be saved as something new, under a name that is free', () => {
    const { work, account } = open()
    work.open('ship-a')
    work.save({ asNew: true })
    work.save({ asNew: true, name: 'lance' })
    work.save({ asNew: true, name: 'DART' })
    assert.deepEqual(
      account.mine.map(({ name }) => name),
      ['DART', 'DART 2', 'lance', 'DART 3'],
    )
  })
})

describe('a ship file from somebody else', () => {
  const fileOf = (...ships: Blueprint[]) => JSON.stringify(designFile(ships))
  const names = ({ mine }: Account) => mine.map(({ name }) => name)

  it('becomes a ship of the player’s own, which is saved and opens', () => {
    const { work, account } = open({ mine: [] })
    assert.equal(work.take(fileOf(smallShip)), null)
    assert.deepEqual(account.mine, [{ ...smallShip, id: 'ship-new-2' }])
    assert.deepEqual([work.ship.id, work.isSaved], ['ship-new-2', true])
  })

  it('never takes the place of a ship that is there, even with the same id and name', () => {
    const { work, account } = open()
    work.take(fileOf({ ...smallShip, hull: more(smallHull) }))
    work.take(fileOf(BRAWLER_PLANS))
    assert.deepEqual(names(account), ['DART', 'DART 2', 'BRAWLER 2'])
    assert.deepEqual(account.mine[0], smallShip)
    assert.ok(account.mine.every(({ id }) => !account.isPublic(id)))
  })

  it('can have several ships, which join the list', () => {
    const { work, account } = open({ mine: [] })
    const before = work.ship
    assert.equal(work.take(fileOf(smallShip, smallShip, OUTPOST)), null)
    assert.deepEqual(names(account), ['DART', 'DART 2', 'OUTPOST'])
    assert.equal(work.ship, before)
  })

  it('leaves work that isn’t saved open', () => {
    const { work, account } = open({ mine: [] })
    work.change({ hull: smallHull })
    const before = work.ship
    assert.equal(work.take(fileOf(smallShip)), null)
    assert.deepEqual([work.ship, names(account)], [before, ['DART']])
  })

  it('can be from the first version', () => {
    const { work, account } = open({ mine: [] })
    const old = {
      version: 1,
      hulls: [{ id: 'h', name: 'OLD ONE', ...smallHull }],
      layouts: [{ id: 'l', name: 'L', hullId: 'h', ...smallLayout }],
      configs: [{ id: 'c', name: 'C', layoutId: 'l', ...smallConfig }],
    }
    assert.equal(work.take(JSON.stringify(old)), null)
    assert.deepEqual(names(account), ['OLD ONE'])
  })

  it('is refused if there is no ship in it', () => {
    const { work, account } = open()
    for (const text of ['', 'hello', '{', 'null', '[]', '{"ships":3}', '{"version":2,"ships":[]}', '{"ships":[{}]}'])
      assert.equal(work.take(text), 'CAN’T READ', text)
    assert.deepEqual(names(account), ['DART'])
  })

  it('gives what can be read, and says if that wasn’t all', () => {
    const { work, account } = open({ mine: [] })
    assert.equal(work.take(JSON.stringify({ version: 2, ships: [smallShip, { id: 'x' }] })), 'NOT ALL READ')
    assert.deepEqual(names(account), ['DART'])
  })

  it('is refused if it has more ships than the server saves at once', () => {
    const { work, account } = open({ mine: [] })
    assert.equal(work.take(fileOf(...Array<Blueprint>(21).fill(smallShip))), 'TOO MANY')
    assert.deepEqual(account.mine, [])
  })
})

describe('work that isn’t saved', () => {
  it('is only what the player did', () => {
    const { work } = open()
    assert.equal(work.isAtRisk, false, 'nothing yet')
    work.open('ship-a')
    work.enter('config')
    assert.equal(work.isAtRisk, false)
    work.startNew()
    assert.deepEqual([work.stage, work.hull.tiles, work.ship.name, work.isAtRisk], ['hull', [], '', false])
    work.change({ hull: smallHull })
    assert.equal(work.isAtRisk, true)
    work.rename('MINE')
    work.save()
    assert.equal(work.ship.name, 'MINE')
    assert.equal(work.isAtRisk, false)
  })

  it('is not that a ship from an older version was brought up to date', () => {
    const { work } = open({ mine: [{ ...smallShip, config: { ...smallConfig, powerOrder: ['gone-1'] } }] })
    work.open('ship-a')
    assert.ok(!work.config.powerOrder.includes('gone-1'))
    assert.equal(work.isAtRisk, false)
  })

  it('is still there after the page was closed', () => {
    const { work, start } = open()
    work.open('ship-a')
    work.enter('layout')
    work.change({ layout: { ...work.layout, parts: smallLayout.parts.slice(1) } })
    work.rename('')
    const later = start()
    assert.deepEqual([later.stage, later.ship], [work.stage, work.ship])
  })

  it('is read from when the three parts of a ship had names of their own', () => {
    const { kept, start } = open()
    const old = {
      stage: 'layout',
      hull: { id: 'hull-a', name: 'DART', ...smallHull },
      layout: { id: 'layout-a', name: 'STANDARD', hullId: 'hull-a', ...smallLayout },
      config: { id: 'ship-a', name: 'DART ONE', layoutId: 'layout-a', ...smallConfig },
    }
    kept.set('design', JSON.stringify(old))
    const work = start()
    assert.deepEqual([work.stage, work.ship, work.isSaved], ['layout', smallShip, true])
    kept.set('design', JSON.stringify({ ...old, stage: 'hull', layout: null, config: null }))
    assert.deepEqual([start().hull, start().layout.parts], [smallHull, []])
  })

  it('is left out if it makes no sense', () => {
    const { kept, start } = open()
    for (const text of ['', '{', '{"hull":3}', '{"ship":3}', '[]', 'null']) {
      kept.set('design', text)
      assert.equal(start().hull.tiles.length, 0)
    }
  })

  it('stays open until the server has it', () => {
    const { work, server, account } = open({ isDown: true })
    work.change({ hull: smallHull })
    work.rename('LATE')
    assert.equal(work.save(), null)
    assert.equal(work.isSaved, false)
    account.receive({ type: 'notSaved', id: work.ship.id, reason: 'disk' })
    assert.equal(work.problem, 'DISK FULL')
    server.isDown = false
    work.save()
    assert.deepEqual([work.isSaved, work.problem], [true, null])
  })
})
