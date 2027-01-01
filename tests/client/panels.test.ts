import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { stepFrom } from '../../src/client/panels/autopilot.ts'
import { damageRows } from '../../src/client/panels/damage.ts'
import { describeDamage } from '../../src/client/panels/feedback.ts'
import { listShips, shipChoices } from '../../src/client/panels/ships.ts'
import { vec3 } from '../../src/sim/math/vec3.ts'
import { createShip } from '../../src/sim/ship.ts'
import type { PlacedPart } from '../../src/sim/ships/blueprint.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { noAccount, startMatch, startSandbox } from './match.ts'

describe('the settings of the autopilot', () => {
  const steps = [50, 100, 200, null]

  it('go up and down one step at a time, up to no limit at all', () => {
    assert.equal(stepFrom(steps, 100, 1), 200)
    assert.equal(stepFrom(steps, 200, 1), null)
    assert.equal(stepFrom(steps, null, 1), null)
    assert.equal(stepFrom(steps, null, -1), 200)
    assert.equal(stepFrom(steps, 50, -1), 50)
  })

  it('come back to the list from a value that is not on it', () => {
    assert.equal(stepFrom(steps, 120, 1), 200)
    assert.equal(stepFrom(steps, 120, -1), 100)
  })
})

describe('what a hit has done', () => {
  const entry = (label: string, lost: number, destroyed = false) => ({ slot: '', label, lost, destroyed, faults: [] })

  it('names what is lost first, then the worst damage', () => {
    const text = describeDamage([entry('HULL', 0.2), entry('GYROS', 0.45), entry('RADAR', 0.3, true)])
    assert.equal(text, 'RADAR LOST, GYROS \u221245%, HULL \u221220%')
  })

  it('says so when a round did nothing', () => {
    assert.equal(describeDamage([]), 'NO DAMAGE')
    assert.equal(describeDamage([entry('HULL', 0.001)]), 'NO DAMAGE')
  })
})

describe('the list of damage', () => {
  it('has a row for each component, but only one for all the armour blocks', () => {
    const { layout } = BRAWLER_PLANS
    const blocks = [1, 2, 3, 4].map((i): PlacedPart => ({
      id: `armour-${i}`,
      part: 'armour-block',
      at: [0, 0, i],
      axes: 'xyz',
    }))
    const design = buildDesign({ ...BRAWLER_PLANS, layout: { ...layout, parts: [...blocks, ...layout.parts] } })
    const ship = createShip({ id: 1, team: 0, number: 1, design, position: vec3(0, 0, 0) })
    const armour = ship.components.filter(({ kind }) => kind === 'armour')
    const last = () => damageRows(ship).at(-1)!

    assert.equal(damageRows(ship).length, ship.components.length - 3)
    assert.equal(damageRows(ship)[0].label, 'HULL')
    assert.deepEqual(
      [last().slot, last().label, last().integrity, last().condition],
      [null, 'ARMOUR \u00d74', 1, 'good'],
    )
    armour[1].integrity = 0
    armour[2].temperatureK = 500
    assert.deepEqual([last().integrity, last().condition, last().hottest], [0.75, 'damaged', armour[2]])
    for (const block of armour) block.integrity = 0
    assert.deepEqual([last().integrity, last().condition], [0, 'destroyed'])
  })
})

describe('the list of ships', () => {
  const names = (game: Parameters<typeof listShips>[0]) =>
    listShips(game).map(({ number, name, own }) => [number, name, own])

  it('has only your own, even when there are others', () => {
    const { game, run } = startMatch(3000)
    run(1)
    assert.deepEqual(names(game), [[1, 'BRAWLER', true]])
  })

  it('has those of the enemy as well for a developer, after your own', () => {
    const { game, run } = startSandbox()
    game.act({ type: 'developer', on: true })
    game.act({ type: 'spawn', designId: 'ship-a', enemy: true, nearId: game.piloted.id })
    game.act({ type: 'spawn', designId: 'ship-a', enemy: false, nearId: game.piloted.id })
    run(0.2)
    assert.deepEqual(names(game), [
      [1, 'BRAWLER', true],
      [2, 'DART', true],
      [1, 'DART', false],
    ])
    const [first, , enemy] = listShips(game)
    assert.equal(first.ship?.id, first.id)
    assert.equal(enemy.ship, null, 'there is nothing more to know about it')
  })
})

describe('the ships that can be added', () => {
  it('are finished ones: your own, and those that everyone has', () => {
    const account = noAccount()
    account.shared = [BRAWLER_PLANS]
    account.mine = [
      { ...BRAWLER_PLANS, id: 'cold', name: 'COLD' },
      { ...BRAWLER_PLANS, id: 'empty', name: 'EMPTY', layout: { parts: [], mounts: [] } },
    ]
    assert.deepEqual(shipChoices(account), {
      mine: [
        { id: 'cold', name: 'COLD', ready: true, station: false },
        { id: 'empty', name: 'EMPTY', ready: false, station: false },
      ],
      shared: [{ id: 'brawler', name: 'BRAWLER', ready: true, station: false }],
    })
    account.mine = []
    assert.equal(shipChoices(account).mine.length, 0)
  })
})
