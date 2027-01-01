import type { GunSpec, Part, ReceiverSpec, TransmitterSpec } from '../sim/components/kinds.ts'
import { PARTS } from '../sim/components/parts.ts'
import { infraredShare, STEFAN_BOLTZMANN } from '../sim/physics.ts'
import { echoErrors, echoStrength, heardWithinM, radarRange, rockCrossSection } from '../sim/sensors/radar.ts'
import { plumeBrightness } from '../sim/systems/heat.ts'
import { URANIUM_J_PER_KG } from '../sim/systems/power.ts'
import { SLAG } from '../sim/ships/blueprint.ts'
import { TILE_M } from '../sim/ships/tiles.ts'
import { mostSolarW } from '../sim/systems/solar.ts'
import { sizeText } from './editor/gestures.ts'
import { areaText, countText, distanceText, massText, powerText } from './ui/format.ts'

/** The numbers of a component that matter to whoever builds or flies with it. They come from the same formulas as the game. */

export interface Fact {
  name: string
  value: string
}

type Row = [name: string, value: string]

/** What the reach of a radar is given for. The editor shows how strong the echo of a ship is from each side. */
export const ECHOES_M2 = [1, 10, 100]
/** The echo of a rock that is 100 m across. */
const ROCK_100_M2 = rockCrossSection({ radiusM: 50 })
/** What errors are given for. */
const ERROR_AT_M = 100_000

const degrees = (rad: number): string => {
  const value = (rad * 180) / Math.PI
  return `${value.toFixed(value >= 10 ? 0 : value >= 1 ? 1 : value >= 0.1 ? 2 : 3)}\u00b0`
}
const energyText = (joules: number): string =>
  joules >= 1e9 ? `${(joules / 1e9).toFixed(1)} GJ` : `${(joules / 1e6).toFixed(joules < 10e6 ? 1 : 0)} MJ`
const rateText = (kgPerS: number): string => `${countText(kgPerS)} KG/S`
const secondsText = (seconds: number): string => `${seconds} S`

/** What a radiator gives off at some temperature. */
const shedsW = ({ heat }: Part, temperatureK: number): number =>
  heat.exposedAreaM2 * heat.emissivity * STEFAN_BOLTZMANN * temperatureK ** 4

/** How far away an infrared sensor sees something that gives off this much. */
const seenWithinM = (watts: number, thresholdWPerM2: number): number =>
  Math.sqrt(watts / (4 * Math.PI * thresholdWPerM2))

/** What a burning engine looks like in infrared at full power: `towardsExhaust` is 0 from its side and 1 from right behind it. */
const engineW = ({ maxThrustN, exhaustVelocityMps, plumeInfraredShare }: Part<'thruster'>, towardsExhaust: number) =>
  0.5 * maxThrustN * exhaustVelocityMps * plumeInfraredShare * plumeBrightness(towardsExhaust)

/** What radiators look like in infrared. Twice as many are seen from 1.4 times as far. */
const RADIATOR_M2 = 100
const RADIATORS_K = [350, 450, 600]
const radiatorW = (temperatureK: number): number =>
  RADIATOR_M2 * 0.9 * STEFAN_BOLTZMANN * temperatureK ** 4 * infraredShare(temperatureK)

const partsOf = <K extends Part['kind']>(kind: K) => PARTS.filter((part) => part.kind === kind) as Part<K>[]
/** How far away it is heard is for the basic passive radar. The pages of the listeners say it for each of them. */
const sends = (radar: TransmitterSpec): Row[] => [
  ['SENDS', powerText(radar.averagePowerW)],
  ['HEARD WITHIN', distanceText(heardWithinM(radar, partsOf('passiveRadar')[0].sensitivityW))],
]
const sees = (radar: Part<'radar'> | Part<'lockRadar'>): Row[] =>
  ECHOES_M2.map((m2) => [`SEES ${areaText(m2)}`, distanceText(radarRange(radar, m2))])
/** It hears them just as far away when they broadcast. */
const hears = ({ sensitivityW, bearingErrorRad }: ReceiverSpec): Row[] => [
  ...partsOf('radar').map((radar): Row => {
    const name = radar.model.replace(' RANGE', '')
    return [`HEARS ${name}`, distanceText(heardWithinM(radar, sensitivityW))]
  }),
  ['BEARING ERROR', degrees(bearingErrorRad)],
]

const gun = (spec: GunSpec): Row[] => [
  ['CALIBRE', `${spec.calibreMm} MM`],
  ['FIRES', `${countText(spec.roundsPerMinute)} / MIN`],
  ['SHELL SPEED', `${countText(spec.muzzleVelocityMps)} M/S`],
  ['PIERCES', `${spec.penetrationMm} MM`],
  ['HIT ENERGY', energyText(0.5 * spec.roundKg * spec.muzzleVelocityMps ** 2 + spec.burstJ)],
  ['SPREAD AT 1 KM', `${(spec.spreadRad * 1000).toFixed(1)} M`],
  ['SWINGS', degrees(spec.swingRad)],
  ['TURNS', `${degrees(spec.turnRadPerS)} / S`],
  ['HEAT PER ROUND', `${(spec.heatPerRoundJ / 1000).toFixed(1)} KJ`],
]

const railgun = (part: Part<'railgun'>): Row[] => [
  ['CALIBRE', `${part.calibreMm} MM`],
  ['CHARGES', secondsText(60 / part.roundsPerMinute)],
  ['SLUG SPEED', `${countText(part.muzzleVelocityMps / 1000)} KM/S`],
  ['REACHES', distanceText(part.muzzleVelocityMps * part.reachS)],
  ['PIERCES', `${part.penetrationMm} MM`],
  ['HIT ENERGY', energyText(0.5 * part.roundKg * part.muzzleVelocityMps ** 2)],
  ['SPREAD AT 100 KM', `${(part.spreadRad * 100_000).toFixed(1)} M`],
  ['SWINGS', degrees(part.swingRad)],
  ['RAILS REACH IN', `${(part.rails.deep * TILE_M).toFixed(1)} M`],
]

/** What only this kind of component has. */
function ownFacts(part: Part): Row[] {
  switch (part.kind) {
    case 'thruster':
      return [
        ['THRUST', `${countText(part.maxThrustN / 1000)} KN`],
        ['BURNS', rateText(part.maxThrustN / part.exhaustVelocityMps)],
        ['EXHAUST', `${countText(part.exhaustVelocityMps)} M/S`],
        ['NOZZLE HEAT', powerText(part.nozzleHeatW)],
      ]
    case 'reactor':
      return [
        ['GIVES', powerText(part.maxOutputW)],
        ['HEAT, FULL POWER', powerText(part.maxOutputW * (1 / part.efficiency - 1))],
        ['EFFICIENCY', `${Math.round(part.efficiency * 100)}%`],
        ['URANIUM', massText(part.coreKg)],
        ['CORE LASTS', `${Math.round((part.coreKg * URANIUM_J_PER_KG * part.efficiency) / part.maxOutputW / 3600)} H`],
      ]
    case 'solarPanel':
      return [
        ['GIVES, FACING SUN', powerText(mostSolarW(part))],
        ['AREA', areaText(part.areaM2)],
        ['EFFICIENCY', `${Math.round(part.efficiency * 100)}%`],
        ['FOLLOWS SUN', part.tracks ? 'YES' : 'NO'],
      ]
    case 'battery':
      return [
        ['HOLDS', energyText(part.capacityJ)],
        ['GIVES', powerText(part.maxFlowW)],
      ]
    case 'coolant':
      return [
        ['WATER', massText(part.capacityKg)],
        ['TAKES UP, +100 K', energyText(part.capacityKg * 4186 * 100)],
      ]
    case 'radiator':
      return [
        ['AREA', areaText(part.heat.exposedAreaM2)],
        ['SHEDS AT 350 K', powerText(shedsW(part, 350))],
        ['SHEDS AT 450 K', powerText(shedsW(part, 450))],
      ]
    case 'regulator':
      return [['COOLANT LINES', String(part.valves)]]
    case 'armour':
      return [['STOPS', `${part.thicknessMm} MM`]]
    case 'tank':
      return [
        ['HYDROLOX', massText(part.capacityKg)],
        ['MASS, FULL', massText(part.massKg + part.capacityKg)],
      ]
    case 'cargo':
      return [['HOLDS', `${countText(part.volumeM3)} M\u00b3`]]
    case 'gyro':
      return [
        ['TORQUE', `${countText(part.torqueNm / 1000)} KNM`],
        ['TURNS, AT MOST', `${degrees(part.maxTurnRadPerS)} / S`],
      ]
    case 'radar': {
      const strength = echoStrength(part, ERROR_AT_M, 100)
      return [
        ...sees(part),
        ['SEES 100 M ROCK', distanceText(radarRange(part, ROCK_100_M2))],
        ['ERROR AT 100 KM', distanceText(echoErrors(part, ERROR_AT_M, strength, 0).sideM)],
        ['LOOKS EVERY', secondsText(part.scanSeconds)],
        ...sends(part),
        ...hears(part),
      ]
    }
    case 'lockRadar':
      return [
        ...sees(part),
        ['ERROR AT 100 KM', distanceText(Math.hypot(part.rangeErrorM, ERROR_AT_M * part.bearingErrorRad))],
        ['LOOKS EVERY', secondsText(part.pulseSeconds)],
        ['BEAM', degrees(2 * part.beamRad)],
        ...sends(part),
      ]
    case 'passiveRadar':
      return hears(part)
    case 'infrared':
      return [
        ...partsOf('thruster').flatMap((engine): Row[] => {
          const thrust = `${engine.maxThrustN / 1000} KN`
          return [
            [`${thrust}, BACK`, distanceText(seenWithinM(engineW(engine, 1), part.thresholdWPerM2))],
            [`${thrust}, SIDE`, distanceText(seenWithinM(engineW(engine, 0), part.thresholdWPerM2))],
          ]
        }),
        ...RADIATORS_K.map((temperatureK): Row => {
          const range = seenWithinM(radiatorW(temperatureK), part.thresholdWPerM2)
          return [`${areaText(RADIATOR_M2)} AT ${temperatureK} K`, distanceText(range)]
        }),
        ['BEARING ERROR', degrees(part.bearingErrorRad)],
      ]
    case 'spectrometer':
      return [
        ['REACHES', distanceText(part.reachM)],
        ['TAKES', secondsText(part.scanSeconds)],
      ]
    case 'miningLaser':
      return [
        ['CUTS, UP CLOSE', rateText(part.kgPerS)],
        ['HALF OF THAT AT', distanceText(part.halfAtM)],
        ['REACHES', distanceText(part.reachM)],
        ['SWINGS', degrees(part.swingRad)],
      ]
    case 'dock':
      return [
        ['CABLE', distanceText(part.reachM)],
        ['CARGO, HYDROLOX', rateText(part.kgPerS)],
        ['ELECTRICITY', powerText(part.maxFlowW)],
      ]
    case 'refinery':
      return [
        ['LANES', '1'],
        ['REFINES', rateText(part.kgPerS)],
      ]
    case 'assembler':
      return [['LANES', '1']]
    case 'autocannon':
    case 'ciws':
      return gun(part)
    case 'railgun':
      return railgun(part)
    default:
      return []
  }
}

/** What it uses, and what it uses while it does its work if that is something else. */
function powerFacts(part: Part): Row[] {
  const working: Row[] =
    'transmitDrawW' in part
      ? [['USES, SENDING', powerText(part.transmitDrawW)]]
      : 'chargeDrawW' in part
        ? [['USES, CHARGING', powerText(part.chargeDrawW)]]
        : 'cutDrawW' in part
          ? [['USES, CUTTING', powerText(part.cutDrawW)]]
          : 'workDrawW' in part
            ? [['USES, WORKING', powerText(part.workDrawW)]]
            : 'scanDrawW' in part
              ? [['USES, LOOKING', powerText(part.scanDrawW)]]
              : []
  return [...(part.power.drawW > 0 ? [['USES', powerText(part.power.drawW)] as Row] : []), ...working]
}

export function factsOf(part: Part): Fact[] {
  const { goes, tiles, heat, massKg, toughnessJ } = part
  const rows: Row[] = [
    ...ownFacts(part),
    ...powerFacts(part),
    ['GOES', goes === 'inside' ? 'INSIDE' : goes === 'thruster' ? 'ON HULL' : `HARDPOINT ${goes[0].toUpperCase()}`],
    ['SIZE', sizeText(tiles)],
    ['MASS', massText(massKg)],
    ['TOUGHNESS', energyText(toughnessJ)],
    ['TOO HOT AT', `${heat.maxTempK} K`],
  ]
  return rows.map(([name, value]) => ({ name, value }))
}

/** The numbers of a block of slag armour. */
export const SLAG_FACTS: Fact[] = [
  { name: 'MASS', value: massText(SLAG.massKg) },
  { name: 'STOPS', value: `${SLAG.stopsMm} MM` },
  { name: 'TOUGHNESS', value: energyText(SLAG.toughnessJ) },
]
