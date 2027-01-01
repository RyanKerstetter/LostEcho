import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ComponentKind, Part } from '../../src/sim/components/kinds.ts'
import { getPartOfKind, PARTS } from '../../src/sim/components/parts.ts'
import { HARDPOINTS } from '../../src/sim/ships/blueprint.ts'

const spaceOf = ({ tiles }: Part): number => tiles[0] * tiles[1] * tiles[2]

/** What a part of each kind is there for. */
const YIELD: { [K in ComponentKind]?: (part: Part<K>) => number } = {
  cargo: ({ volumeM3 }) => volumeM3,
  tank: ({ capacityKg }) => capacityKg,
  coolant: ({ capacityKg }) => capacityKg,
  reactor: ({ maxOutputW }) => maxOutputW,
  battery: ({ capacityJ }) => capacityJ,
  gyro: ({ torqueNm }) => torqueNm,
}

describe('bigger parts', () => {
  for (const [kind, of] of Object.entries(YIELD) as [ComponentKind, (part: Part) => number][])
    it(`use the space better: ${kind}`, () => {
      const parts = PARTS.filter((part) => part.kind === kind).sort((a, b) => spaceOf(a) - spaceOf(b))
      assert.ok(parts.length >= 2)
      parts.slice(1).forEach((part, i) => {
        const before = parts[i]
        const [perTile, perTileBefore] = [of(part) / spaceOf(part), of(before) / spaceOf(before)]
        // Four times the space should give about five times as much.
        const least = (spaceOf(part) / spaceOf(before)) ** 0.13
        assert.ok(perTile > perTileBefore * least, `${part.id}: ${perTile} for each tile, after ${perTileBefore}`)
      })
    })

  it('give more thrust for the wall they take up, and more light and cold for their mount', () => {
    const face = ({ tiles }: Part) => tiles[0] * tiles[1]
    const thrusters = PARTS.filter((part) => part.kind === 'thruster').sort((a, b) => face(a) - face(b))
    thrusters
      .slice(1)
      .forEach((part, i) =>
        assert.ok(part.maxThrustN / face(part) > (1.15 * thrusters[i].maxThrustN) / face(thrusters[i]), part.id),
      )
    const area = ({ goes }: Part) => (goes === 'inside' || goes === 'thruster' ? 0 : HARDPOINTS[goes].across ** 2)
    const radiators = PARTS.filter((part) => part.kind === 'radiator')
    assert.deepEqual(
      radiators.map(({ goes }) => goes),
      ['small', 'medium', 'large'],
    )
    radiators
      .slice(1)
      .forEach((part, i) =>
        assert.ok(part.heat.exposedAreaM2 / area(part) > radiators[i].heat.exposedAreaM2 / area(radiators[i]), part.id),
      )
  })
})

describe('the machines of a station', () => {
  it('are bigger than anything on a ship, and hungry', () => {
    const machines = PARTS.filter(({ kind }) => ['refinery', 'assembler'].includes(kind))
    assert.equal(machines.length, 2)
    for (const machine of machines) {
      assert.ok(spaceOf(machine) >= 100, machine.id)
      assert.ok('workDrawW' in machine && machine.workDrawW > getPartOfKind('reactor-800', 'reactor').maxOutputW)
      assert.equal(machine.power.drawW, 0, 'they use nothing while they wait')
    }
  })
})
