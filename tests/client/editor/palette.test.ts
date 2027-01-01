import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { partGroups } from '../../../src/client/editor/palette.ts'
import { PARTS } from '../../../src/sim/components/parts.ts'

describe('the list of components', () => {
  const groups = partGroups(false)
  const idsOf = (title: string) => groups.find((group) => group.title === title)?.parts.map(({ id }) => id)

  it('has every component in one group, by what it is for', () => {
    const listed = groups.flatMap(({ parts }) => parts.map(({ id }) => id))
    assert.deepEqual([...listed].sort(), PARTS.map(({ id }) => id).sort())
    assert.ok(groups.every(({ parts }) => parts.length > 0))
    assert.deepEqual(idsOf('THRUSTERS'), ['thruster-150', 'thruster-600', 'thruster-2400'])
    assert.ok(idsOf('POWER')?.includes('solar-40') && idsOf('POWER')?.includes('reactor-250'))
    assert.ok(idsOf('CARGO')?.includes('cargo-6'))
  })

  it('leaves out thrusters for a station', () => {
    assert.ok(!partGroups(true).some(({ title }) => title === 'THRUSTERS'))
  })
})
