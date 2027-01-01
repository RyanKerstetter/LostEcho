import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { PANEL_IDS, SHORT_NAMES } from '../../src/client/panels/panelIds.ts'
import { canGrow, grow, isVisible, type Layout, open, shrink, startingLayout } from '../../src/client/screens/layout.ts'

const START = startingLayout('battle')

/** What is on show, as { screen: panel }. */
const showing = (layout: Layout) =>
  Object.fromEntries([...layout.screens.entries()].filter(([screen]) => isVisible(layout, screen)))

const small = shrink(START, 0)

describe('the eight screens', () => {
  it('start with flight filling the left half, and four other panels on the right', () => {
    assert.deepEqual(showing(START), {
      0: 'flight',
      2: 'radar',
      3: 'autopilot',
      6: 'weapons',
      7: 'feedback',
    })
  })

  it('each start with a different panel', () => {
    assert.equal(new Set(START.screens).size, 8)
    for (const panel of START.screens) assert.ok(PANEL_IDS.includes(panel!))
  })

  it('can show every panel by its short name, and no two are the same', () => {
    const names = PANEL_IDS.map((id) => SHORT_NAMES[id])
    assert.equal(new Set(names).size, PANEL_IDS.length)
    for (const name of names) assert.match(name, /^[A-Z]{3,4}$/)
  })

  it('go back to four small screens when a panel shrinks, each with the panel it had before', () => {
    assert.deepEqual(Object.values(showing(small)), [...START.screens])
  })

  it('let a panel grow only over the half that it is in', () => {
    const left = grow(small, 0)
    assert.deepEqual(Object.keys(showing(left)), ['0', '2', '3', '6', '7'])
    const right = grow(small, 2)
    assert.deepEqual(Object.keys(showing(right)), ['0', '1', '2', '4', '5'])
    const moved = grow(open(small, 7, 'flight'), 7)
    assert.deepEqual(Object.keys(showing(moved)), ['0', '1', '4', '5', '7'])
  })

  it('can have a grown panel in both halves', () => {
    assert.deepEqual(showing(grow(START, 2)), { 0: 'flight', 2: 'radar' })
  })

  it('only let panels grow that are made for it', () => {
    assert.equal(canGrow(small, 0), true)
    assert.equal(canGrow(small, 3), false)
    assert.equal(grow(small, 3), small)
  })

  it('keep a grown area when another panel that can grow is picked from its menu', () => {
    const layout = open(START, 0, 'radar')
    assert.deepEqual(Object.keys(showing(layout)), ['0', '2', '3', '6', '7'])
    assert.equal(layout.screens[0], 'radar')
  })

  it('open the ship editor over a whole half, because that is how it is used', () => {
    assert.deepEqual(showing(open(small, 5, 'editor')), {
      2: 'radar',
      3: 'autopilot',
      5: 'editor',
      6: 'weapons',
      7: 'feedback',
    })
    assert.deepEqual(Object.keys(showing(open(START, 6, 'editor'))), ['0', '6'])
    const other = open(open(START, 6, 'editor'), 6, 'radar')
    assert.deepEqual(Object.keys(showing(other)), ['0', '6'], 'and whatever is picked next keeps the room')
  })

  it('turn a grown area back into small screens when a panel that stays small is picked from its menu', () => {
    const shown = showing(open(START, 0, 'thrusters'))
    assert.equal(Object.keys(shown).length, 8)
    assert.equal(shown[0], 'thrusters')
    assert.equal(shown[1], START.screens[1])
  })
})
