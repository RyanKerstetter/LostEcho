import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ECHOES_M2, factsOf } from '../../src/client/partFacts.ts'
import type { Part } from '../../src/sim/components/kinds.ts'
import { getPart, PARTS } from '../../src/sim/components/parts.ts'
import { echoStrength, heardPowerW, lockEchoStrength, rockCrossSection } from '../../src/sim/sensors/radar.ts'

/** What the page says about a part, by name. */
const facts = (id: string) => Object.fromEntries(factsOf(getPart(id)).map(({ name, value }) => [name, value]))
/** '21.4 KM' in metres. */
const metres = (text: string): number => Number.parseFloat(text) * (text.endsWith('KM') ? 1000 : 1)

describe('what the page says about a component', () => {
  it('has its size, mass and power for every one of them, and nothing that makes no sense', () => {
    for (const part of PARTS) {
      const all = factsOf(part)
      const names = all.map(({ name }) => name)
      assert.ok(names.includes('SIZE') && names.includes('MASS') && names.includes('TOUGHNESS'), part.id)
      assert.equal(new Set(names).size, names.length, `${part.id}: everything once`)
      assert.ok(all.length >= 5, `${part.id}: ${names.join(', ')}`)
      for (const { name, value } of all) assert.doesNotMatch(value, /NaN|undefined|Infinity|^$/, `${part.id}: ${name}`)
    }
  })

  it('says how hard an engine pushes and how much it burns', () => {
    const { THRUST, BURNS } = facts('thruster-600')
    assert.equal(THRUST, '750 KN')
    const { maxThrustN, exhaustVelocityMps } = getPart('thruster-600') as Part<'thruster'>
    assert.ok(Math.abs(Number.parseFloat(BURNS) - maxThrustN / exhaustVelocityMps) < 1, BURNS)
  })

  it('says how long the uranium of a reactor lasts at full power', () => {
    assert.equal(facts('reactor-6000').GIVES, '6.0 MW')
    assert.match(facts('reactor-6000')['CORE LASTS'], /^\d+ H$/)
    assert.ok(Math.abs(Number.parseFloat(facts('reactor-6000')['CORE LASTS']) - 10) <= 2)
  })

  it('gives the distance at which a radar only just finds an echo of some strength, and from where it can be heard', () => {
    for (const part of PARTS) {
      if (part.kind !== 'radar' && part.kind !== 'lockRadar') continue
      const said = facts(part.id)
      assert.ok(!Object.keys(said).some((name) => name.includes('SHIP')), 'that depends on the ship')
      for (const m2 of ECHOES_M2) {
        const range = metres(said[`SEES ${m2} M\u00b2`])
        const strength = part.kind === 'radar' ? echoStrength(part, range, m2) : lockEchoStrength(part, range, m2)
        assert.ok(Math.abs(strength / part.threshold - 1) < 0.05, `${part.id}: ${strength} at ${range} m`)
      }
      const { sensitivityW } = getPart('passive-radar-1') as Part<'passiveRadar'>
      assert.ok(Math.abs(heardPowerW(part, metres(said['HEARD WITHIN'])) / sensitivityW - 1) < 0.05, part.id)
    }
  })

  it('gives the distance for a rock that is 100 m from one side to the other, as sizes on the map are', () => {
    const range = metres(facts('radar-x10')['SEES 100 M ROCK'])
    const radar = getPart('radar-x10') as Part<'radar'>
    const strength = echoStrength(radar, range, rockCrossSection({ radiusM: 50 }))
    assert.ok(Math.abs(strength / radar.threshold - 1) < 0.05)
  })

  it('tells better radars from worse ones', () => {
    const reach = (id: string) => metres(facts(id)['SEES 10 M\u00b2'])
    assert.ok(reach('radar-short') < reach('radar-x10') && reach('radar-x10') < reach('radar-long'))
    const error = (id: string) => metres(facts(id)['ERROR AT 100 KM'])
    assert.ok(error('radar-fine') < error('radar-x10') && error('radar-x10') < error('radar-short'))
    const hears = (id: string) => metres(facts(id)['HEARS STANDARD'])
    assert.ok(hears('radar-x10') < hears('passive-radar-1') && hears('passive-radar-1') < hears('passive-radar-2'))
  })

  it('says for each radar how far away it is heard, because a stronger one is heard from further away', () => {
    const said = facts('passive-radar-1')
    const [short, standard, long] = ['SHORT', 'STANDARD', 'LONG'].map((name) => metres(said[`HEARS ${name}`]))
    assert.ok(short < standard && standard < long, `${short}, ${standard}, ${long}`)
    assert.equal(said['HEARS STANDARD'], facts('radar-x10')['HEARD WITHIN'])
  })

  it('says how far an infrared camera sees engines by their thrust, and radiators by their temperature', () => {
    const said = facts('infrared-1')
    const sees = (what: string) => metres(said[what])
    assert.ok(sees('150 KN, SIDE') < sees('750 KN, SIDE') && sees('750 KN, SIDE') < sees('3750 KN, SIDE'))
    assert.ok(sees('750 KN, BACK') > 2 * sees('750 KN, SIDE'))
    assert.ok(sees('100 M\u00b2 AT 350 K') < sees('100 M\u00b2 AT 450 K'))
    assert.ok(sees('100 M\u00b2 AT 450 K') < sees('100 M\u00b2 AT 600 K'))
  })

  it('says how long a railgun charges, with what, and how deep its rails run', () => {
    const said = facts('railgun-30')
    assert.equal(said.CHARGES, '60 S')
    assert.equal(said['USES, CHARGING'], '300 KW')
    assert.equal(said['SLUG SPEED'], '15 KM/S')
    assert.equal(said['HIT ENERGY'], '9.0 MJ')
    assert.equal(said['RAILS REACH IN'], '6.0 M')
    assert.equal(said['SPREAD AT 100 KM'], '0.9 M')
    assert.ok(!('HEAT PER ROUND' in said) && !('FIRES' in said))
    assert.equal(facts('railgun-60').CHARGES, '120 S')
  })

  it('says what a machine uses while it works', () => {
    const { workDrawW } = getPart('refinery-1') as Part<'refinery'>
    assert.equal(facts('refinery-1')['USES, WORKING'], `${(workDrawW / 1e6).toFixed(1)} MW`)
  })
})
