import type { ComponentKind, Part } from './kinds.ts'

/**
 * The parts ships are built from. These are the numbers to change when tuning how the game plays.
 *
 * Powers are watts, energies joules, temperatures kelvin. For comparison with the toughness numbers, one autocannon shell
 * brings about 2.3 MJ.
 */

/**
 * Heat numbers shared by the electronics inside the hull. The coolant takes heat away a hundred times faster than the hull
 * does, so a component that works hard is in trouble without it.
 */
const electronics = {
  capacityJPerK: 10_000,
  coolantLinkWPerK: 4000,
  hullLinkWPerK: 40,
  exposedAreaM2: 0,
  emissivity: 0,
  maxTempK: 640,
}
const machinery = { ...electronics, hullLinkWPerK: 20, maxTempK: 750 }

const parts = [
  {
    id: 'hull-brawler',
    kind: 'hull',
    massKg: 16_510,
    toughnessJ: 4e6,
    power: { drawW: 0, priority: 0 },
    // Only the outer skin counts here, so that heat leaking into it shows within minutes.
    heat: {
      capacityJPerK: 300_000,
      coolantLinkWPerK: 0,
      hullLinkWPerK: 0,
      exposedAreaM2: 500,
      emissivity: 0.15,
      maxTempK: 900,
    },
  },
  {
    id: 'computer-1',
    kind: 'computer',
    massKg: 600,
    toughnessJ: 0.6e6,
    power: { drawW: 6000, priority: 100 },
    heat: { ...electronics, hullLinkWPerK: 60 },
  },
  {
    id: 'reactor-250',
    kind: 'reactor',
    massKg: 4500,
    toughnessJ: 1.3e6,
    power: { drawW: 0, priority: 0 },
    heat: { ...machinery, capacityJPerK: 20_000, coolantLinkWPerK: 12_000, hullLinkWPerK: 80 },
    maxOutputW: 250_000,
    efficiency: 0.3,
  },
  {
    id: 'battery-200',
    kind: 'battery',
    massKg: 1000,
    toughnessJ: 0.8e6,
    power: { drawW: 0, priority: 0 },
    heat: { ...electronics, hullLinkWPerK: 10 },
    capacityJ: 200e6,
    maxFlowW: 200_000,
  },
  // The water is the ship's heat battery: 4186 J for each kilogram and kelvin. The capacity below is the empty tank.
  {
    id: 'coolant-100',
    kind: 'coolant',
    massKg: 250,
    toughnessJ: 0.5e6,
    power: { drawW: 8000, priority: 95 },
    heat: { ...electronics, capacityJPerK: 15_000, coolantLinkWPerK: 0, hullLinkWPerK: 20, maxTempK: 600 },
    capacityKg: 100,
  },
  {
    id: 'coolant-40',
    kind: 'coolant',
    massKg: 100,
    toughnessJ: 0.35e6,
    power: { drawW: 1000, priority: 95 },
    heat: { ...electronics, capacityJPerK: 8000, coolantLinkWPerK: 0, hullLinkWPerK: 10, maxTempK: 600 },
    capacityKg: 40,
  },
  {
    id: 'radiator-64',
    kind: 'radiator',
    massKg: 600,
    toughnessJ: 0.6e6,
    power: { drawW: 0, priority: 0 },
    heat: {
      capacityJPerK: 40_000,
      coolantLinkWPerK: 25_000,
      hullLinkWPerK: 10,
      exposedAreaM2: 64,
      emissivity: 0.9,
      maxTempK: 1000,
    },
    stowedAreaM2: 3,
  },
  {
    id: 'thruster-600',
    kind: 'thruster',
    massKg: 1100,
    toughnessJ: 1e6,
    power: { drawW: 2000, priority: 90 },
    // The nozzle cools itself by glowing backwards. Very little of its heat gets into the ship.
    heat: {
      capacityJPerK: 12_000,
      coolantLinkWPerK: 12,
      hullLinkWPerK: 4,
      exposedAreaM2: 3,
      emissivity: 0.8,
      maxTempK: 1500,
    },
    maxThrustN: 600_000,
    accelerationLimitG: 0.5,
    exhaustVelocityMps: 3530,
    nozzleHeatW: 450_000,
    plumeInfraredShare: 0.004,
  },
  {
    id: 'tank-20',
    kind: 'tank',
    massKg: 450,
    toughnessJ: 0.8e6,
    power: { drawW: 0, priority: 0 },
    heat: { ...electronics, capacityJPerK: 5e6, coolantLinkWPerK: 0, hullLinkWPerK: 0, maxTempK: 500 },
    capacityKg: 20_000,
  },
  {
    id: 'gyro-200',
    kind: 'gyro',
    massKg: 1800,
    toughnessJ: 0.9e6,
    power: { drawW: 5000, priority: 85 },
    heat: machinery,
    torqueNm: 200_000,
    maxTurnRadPerS: 0.35,
  },
  {
    id: 'radar-x10',
    kind: 'radar',
    massKg: 1500,
    toughnessJ: 0.55e6,
    power: { drawW: 2000, priority: 40 },
    heat: { ...electronics, capacityJPerK: 20_000 },
    frequencyHz: 9.5e9,
    averagePowerW: 10_000,
    peakPowerW: 200_000,
    apertureM2: 0.3,
    scanSeconds: 2,
    rangeResolutionM: 15,
    losses: 34,
    threshold: 20,
    transmitDrawW: 130_000,
  },
  {
    id: 'lock-radar-1',
    kind: 'lockRadar',
    massKg: 400,
    toughnessJ: 0.35e6,
    power: { drawW: 1000, priority: 55 },
    heat: electronics,
    frequencyHz: 9.5e9,
    averagePowerW: 200,
    peakPowerW: 20_000,
    apertureM2: 0.3,
    rangeResolutionM: 15,
    losses: 34,
    threshold: 20,
    transmitDrawW: 50_000,
    pulseSeconds: 0.2,
    beamRad: 0.021,
    searchRad: 0.06,
    rangeErrorM: 3,
    bearingErrorRad: 0.0003,
  },
  {
    id: 'passive-radar-1',
    kind: 'passiveRadar',
    massKg: 300,
    toughnessJ: 0.35e6,
    power: { drawW: 4000, priority: 70 },
    heat: electronics,
    sensitivityW: 1e-9,
    bearingErrorRad: 0.018,
  },
  {
    id: 'infrared-1',
    kind: 'infrared',
    massKg: 300,
    toughnessJ: 0.3e6,
    power: { drawW: 25_000, priority: 75 },
    heat: electronics,
    thresholdWPerM2: 8e-6,
    bearingErrorRad: 0.005,
  },
  {
    id: 'autocannon-40',
    kind: 'autocannon',
    massKg: 1500,
    toughnessJ: 0.8e6,
    power: { drawW: 500, priority: 60 },
    heat: machinery,
    calibreMm: 40,
    muzzleVelocityMps: 1500,
    roundsPerMinute: 300,
    roundsPerShot: 1,
    roundKg: 1,
    burstJ: 1.2e6,
    penetrationMm: 90,
    spreadRad: 0.0012,
    swingRad: 0.044,
    turnRadPerS: 0.5,
    reachS: 12,
    shellLastsS: 15,
    heatPerRoundJ: 25_000,
    flashJ: 40_000,
  },
  {
    id: 'ciws-20',
    kind: 'ciws',
    massKg: 1100,
    toughnessJ: 0.6e6,
    power: { drawW: 1000, priority: 65 },
    heat: machinery,
    calibreMm: 20,
    muzzleVelocityMps: 1500,
    roundsPerMinute: 4500,
    roundsPerShot: 5,
    roundKg: 0.1,
    burstJ: 0,
    // Even the thinnest armour on any ship is thicker than this.
    penetrationMm: 6,
    spreadRad: 0.003,
    swingRad: 1.75,
    turnRadPerS: 2.5,
    reachS: 4,
    shellLastsS: 5,
    heatPerRoundJ: 1200,
    flashJ: 2500,
  },
] satisfies Part[]

export type PartId = (typeof parts)[number]['id']

const byId = new Map<string, Part>(parts.map((part) => [part.id, part]))

export function getPart(id: string): Part {
  const part = byId.get(id)
  if (!part) throw new Error(`There is no part called "${id}" in parts.ts`)
  return part
}

export function getPartOfKind<K extends ComponentKind>(id: string, kind: K): Part<K> {
  const part = getPart(id)
  if (part.kind !== kind) throw new Error(`Part "${id}" is a ${part.kind}, not a ${kind}`)
  return part as Part<K>
}
