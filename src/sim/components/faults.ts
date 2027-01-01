import { type ComponentKind, GUN_KINDS } from './kinds.ts'

/**
 * Things that can go wrong inside a damaged component. A hit that hurts a component may also give it faults, and each fault
 * changes how the component behaves for the rest of the match. To add one, add an entry here.
 */
export interface FaultSpec {
  label: string
  /** The kinds of component that can have it. */
  kinds: ComponentKind[]
  /** Chance of getting it from a hit that destroys the component outright; smaller hits have a smaller chance. */
  chance: number
  effects: Partial<FaultEffects>
}

/** The first group multiplies the component's normal numbers. The second group adds something new. */
export interface FaultEffects {
  output: number
  heat: number
  bearingError: number

  /** What a tank loses each second. */
  leakKgPerS: number
  /** Coolant that sprays out of the component's pipe each second. It comes out of the line in `leaksFrom`. */
  pipeLeakKgPerS: number
  /** Electricity wasted while the component is switched on. */
  wastedPowerW: number
  /** Heat from something burning, whether the component is switched on or not. */
  fireW: number
  /** Integrity lost each second, as a share of the whole. */
  decayPerS: number
  /** Forces a thruster fully on (1) or off (0). */
  stuckThrottle: 0 | 1
}

const electrical: ComponentKind[] = [
  'computer',
  'radar',
  'lockRadar',
  'passiveRadar',
  'infrared',
  'spectrometer',
  'miningLaser',
  'gyro',
  'battery',
  'coolant',
  'dock',
  'refinery',
  'assembler',
]

export const FAULTS = {
  'short-circuit': {
    label: 'SHORT CIRCUIT',
    kinds: electrical,
    chance: 0.5,
    effects: { wastedPowerW: 12_000 },
  },
  'coolant-leak': {
    label: 'COOLANT LEAK',
    kinds: [
      'reactor',
      'radar',
      'lockRadar',
      'radiator',
      'computer',
      'battery',
      'gyro',
      ...GUN_KINDS,
      'spectrometer',
      'miningLaser',
      'refinery',
      'assembler',
    ],
    chance: 0.4,
    effects: { pipeLeakKgPerS: 0.3 },
  },
  'stuck-valves': { label: 'VALVES STUCK', kinds: ['regulator'], chance: 0.6, effects: {} },
  'water-leak': { label: 'WATER LEAK', kinds: ['coolant'], chance: 0.9, effects: { leakKgPerS: 1.5 } },
  'damaged-pump': { label: 'PUMP DAMAGED', kinds: ['coolant'], chance: 0.6, effects: { output: 0.5 } },
  'jammed-control-rods': {
    label: 'CONTROL RODS JAMMED',
    kinds: ['reactor'],
    chance: 0.5,
    effects: { output: 0.5 },
  },
  'burning-cells': {
    label: 'CELLS BURNING',
    kinds: ['battery'],
    chance: 0.5,
    effects: { fireW: 250_000, decayPerS: 0.006 },
  },
  'torn-panel': { label: 'PANEL TORN', kinds: ['radiator', 'solarPanel'], chance: 0.8, effects: { output: 0.5 } },
  'valve-stuck-open': {
    label: 'VALVE STUCK OPEN',
    kinds: ['thruster'],
    chance: 0.2,
    effects: { stuckThrottle: 1 },
  },
  'valve-stuck-shut': {
    label: 'VALVE STUCK SHUT',
    kinds: ['thruster'],
    chance: 0.3,
    effects: { stuckThrottle: 0 },
  },
  'cracked-nozzle': {
    label: 'NOZZLE CRACKED',
    kinds: ['thruster'],
    chance: 0.6,
    effects: { output: 0.7, heat: 1.5 },
  },
  'slow-leak': { label: 'LEAK', kinds: ['tank'], chance: 0.9, effects: { leakKgPerS: 25 } },
  'large-leak': { label: 'LARGE LEAK', kinds: ['tank'], chance: 0.35, effects: { leakKgPerS: 160 } },
  'worn-bearings': {
    label: 'BEARINGS DAMAGED',
    kinds: ['gyro'],
    chance: 0.6,
    effects: { output: 0.5, heat: 2 },
  },
  'dead-elements': {
    label: 'ELEMENTS LOST',
    kinds: ['radar', 'lockRadar', 'passiveRadar'],
    chance: 0.7,
    effects: { output: 0.5 },
  },
  misaligned: {
    label: 'MISALIGNED',
    kinds: ['passiveRadar', 'infrared', 'lockRadar'],
    chance: 0.6,
    effects: { bearingError: 4 },
  },
  'jammed-feed': {
    label: 'FEED JAMMED',
    kinds: [...GUN_KINDS],
    chance: 0.5,
    effects: { output: 0 },
  },
} satisfies Record<string, FaultSpec>

export type FaultId = keyof typeof FAULTS

export const faultSpec = (id: FaultId): FaultSpec => FAULTS[id]
