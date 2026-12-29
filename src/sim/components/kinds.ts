import type { Vec3 } from '../math/vec3.ts'
import type { FaultId } from './faults.ts'

/**
 * Every kind of component a ship can carry.
 *
 * A component is a part (its fixed numbers, from parts.ts) bolted into a slot of a ship design. To add a new kind, give it
 * an entry in Kinds and in BEHAVIOURS below, then add a part to parts.ts and a slot to a ship. Power, heat and damage work
 * for it straight away. See docs/ships-and-components.md.
 */

/** The numbers every part has, whatever it does. */
export interface CommonSpec {
  /** Its name in parts.ts. */
  id: string
  massKg: number
  /** Damage energy that takes it from new to destroyed. */
  toughnessJ: number
  power: {
    /** Electricity it uses while running. */
    drawW: number
    /** When there isn't enough power, higher numbers are fed first. */
    priority: number
  }
  heat: {
    /** Heat that warms it by one kelvin. */
    capacityJPerK: number
    /** Its exchange rate with the coolant: heat that flows into the water for each kelvin it is hotter than the water. */
    coolantLinkWPerK: number
    /** Heat that leaks into the hull for each kelvin it is hotter than the hull. */
    hullLinkWPerK: number
    /** Surface facing open space, which cools it and can be seen in infrared. 0 for parts buried in the hull. */
    exposedAreaM2: number
    /** 1 radiates perfectly; shiny surfaces are closer to 0. */
    emissivity: number
    /** Hotter than this and it works badly, takes damage, and in the end switches itself off. For coolant, water boils here. */
    maxTempK: number
  }
}

/** The numbers any radar that transmits has. */
export interface TransmitterSpec {
  frequencyHz: number
  averagePowerW: number
  peakPowerW: number
  apertureM2: number
  rangeResolutionM: number
  /** Receiver noise and all other losses, as a multiplier. */
  losses: number
  /** Signal to noise ratio needed to call something a detection. */
  threshold: number
  transmitDrawW: number
}

export interface GunSpec {
  calibreMm: number
  muzzleVelocityMps: number
  roundsPerMinute: number
  /** Rounds that are followed as one, for guns too fast to follow every round. */
  roundsPerShot: number
  roundKg: number
  /** Energy of its explosive, on top of the energy of its speed. */
  burstJ: number
  /** Thickness of armour it can go through when it strikes square on. */
  penetrationMm: number
  /** Typical angle between where the gun points and where a round goes. */
  spreadRad: number
  /** How far the barrels can swing from the way the gun faces, and how quickly. */
  swingRad: number
  turnRadPerS: number
  /** The gun is not on target if a shell would take longer than this to get there. */
  reachS: number
  /** A shell that has hit nothing blows itself up after this long. */
  shellLastsS: number
  heatPerRoundJ: number
  /** Infrared that sensors can see in the muzzle flash of one round. It goes out in all directions. */
  flashJ: number
}

export interface GunState {
  /** How fast it is firing right now. */
  roundsPerS: number
  /** Time until the next round is ready. */
  reloadS: number
  /** Where the barrels point, in the world's axes. */
  aim: Vec3
  /** Pointing at where a shell will meet the target. */
  onTarget: boolean
  /** The chance that a round fired now would hit the target, from 0 to 1. */
  hitChance: number
  /** Rounds fired since the start of the match. */
  fired: number
}

export type GunKind = 'autocannon' | 'ciws'

/** For each kind: the extra numbers in its spec, and what it remembers while running. */
export interface Kinds {
  hull: { spec: object; state: object }
  /** Works out what the sensors of its ship have found. Without it, what they measure is of no use to anyone. */
  computer: { spec: object; state: object }
  reactor: { spec: { maxOutputW: number; efficiency: number }; state: { outputW: number } }
  battery: { spec: { capacityJ: number; maxFlowW: number }; state: { chargeJ: number } }
  /** A tank of water with a pump. It cools whatever a ship's design pipes to it, and warms whatever radiators are. */
  coolant: { spec: { capacityKg: number }; state: { waterKg: number } }
  radiator: { spec: { stowedAreaM2: number }; state: { deployed: boolean } }
  thruster: {
    spec: {
      maxThrustN: number
      /** The flight computer throttles the engine back so that it never gives more than this many g. */
      accelerationLimitG: number
      exhaustVelocityMps: number
      /** Heat soaking into the nozzle at full thrust. */
      nozzleHeatW: number
      /** Share of the exhaust's power that comes out as infrared a sensor can see. */
      plumeInfraredShare: number
    }
    state: {
      /** The player's switch. */
      on: boolean
      /** What the autopilot is asking for, from 0 to 1. */
      autoThrottle: number
      thrustN: number
    }
  }
  tank: { spec: { capacityKg: number }; state: { propellantKg: number } }
  gyro: { spec: { torqueNm: number; maxTurnRadPerS: number }; state: object }
  /** Sweeps the whole sky. Everyone can hear it. */
  radar: {
    spec: TransmitterSpec & {
      scanSeconds: number
    }
    state: { transmitting: boolean; nextScanS: number }
  }
  /** Stares at one target with a narrow beam, which only ships inside that beam can hear. */
  lockRadar: {
    spec: TransmitterSpec & {
      /** Time between measurements. */
      pulseSeconds: number
      /** Half the width of the beam. */
      beamRad: number
      /** Before it has found its target, it searches this far to each side of where the target should be. */
      searchRad: number
      rangeErrorM: number
      bearingErrorRad: number
    }
    state: { on: boolean; nextPulseS: number; lastEchoS: number | null }
  }
  passiveRadar: { spec: { sensitivityW: number; bearingErrorRad: number }; state: object }
  infrared: {
    spec: {
      /** Faintest heat it can pick out from the background, in watts per square metre at the sensor. */
      thresholdWPerM2: number
      bearingErrorRad: number
    }
    state: object
  }
  /** Fires forward, by itself, once the nose of the ship points close enough to the target. */
  autocannon: { spec: GunSpec; state: GunState }
  /** A turret that aims and fires by itself. */
  ciws: { spec: GunSpec; state: GunState }
}

export type ComponentKind = keyof Kinds

/** A part: the fixed numbers for one model of component. */
export type Part<K extends ComponentKind = ComponentKind> = { [P in K]: CommonSpec & Kinds[P]['spec'] & { kind: P } }[K]

interface Installed {
  slot: string
  label: string
  /** Centre of the component in the ship's own axes, in metres. */
  position: Vec3
  size: Vec3
  /** For a thruster: the slot of the tank that feeds it. */
  feedSlot: string | null
  /** The coolant tanks it is piped to. It uses the first that works, so the others are its backups. */
  coolantSlots: string[]
  /** For a gun: the way it points when it has no target, in the ship's own axes. */
  facing: Vec3
  /** 1 is new, 0 is destroyed. */
  integrity: number
  temperatureK: number
  /** The player's power switch for it. */
  enabled: boolean
  /** It got so hot that it switched itself off. Switching it on again clears this. */
  tripped: boolean
  /** Whether it is getting the electricity it needs. */
  energized: boolean
  powerUsedW: number
  /** What is broken inside it. Nothing is ever repaired during a match. */
  faults: FaultId[]
}

/** A component in a ship: which part it is, and the state it is in. */
export type Component<K extends ComponentKind = ComponentKind> = {
  [P in K]: Installed & { kind: P; spec: Part<P>; state: Kinds[P]['state'] }
}[K]

interface Behaviour<K extends ComponentKind> {
  newState(spec: Part<K>): Kinds[K]['state']
  /** Electricity it wants right now. Leave out if that is always spec.power.drawW. */
  wattsWanted?(component: Component<K>): number
  /** Heat it makes right now, besides the electricity it uses (which always ends up as heat). */
  heatMadeW?(component: Component<K>): number
  /** Surface facing space right now. Leave out if that is always spec.heat.exposedAreaM2. */
  exposedAreaM2?(component: Component<K>): number
  /** Energy it throws at its neighbours when it is destroyed. */
  blastJ?(component: Component<K>): number
}

const gun = {
  newState: (): GunState => ({
    roundsPerS: 0,
    reloadS: 0,
    aim: { x: 0, y: 0, z: -1 },
    onTarget: false,
    hitChance: 0,
    fired: 0,
  }),
  heatMadeW: ({ spec, state }: { spec: GunSpec; state: GunState }) => spec.heatPerRoundJ * state.roundsPerS,
  /** Its ammunition. */
  blastJ: () => 1.5e6,
}

export const BEHAVIOURS: { [K in ComponentKind]: Behaviour<K> } = {
  hull: { newState: () => ({}) },
  computer: { newState: () => ({}) },
  reactor: {
    newState: () => ({ outputW: 0 }),
    heatMadeW: ({ spec, state }) => state.outputW * (1 / spec.efficiency - 1),
    blastJ: () => 3e6,
  },
  battery: {
    newState: (spec) => ({ chargeJ: spec.capacityJ }),
    blastJ: ({ spec, state }) => 1e6 * (state.chargeJ / spec.capacityJ),
  },
  coolant: { newState: (spec) => ({ waterKg: spec.capacityKg }) },
  radiator: {
    newState: () => ({ deployed: true }),
    exposedAreaM2: ({ spec, state }) => (state.deployed ? spec.heat.exposedAreaM2 : spec.stowedAreaM2),
  },
  thruster: {
    newState: () => ({ on: false, autoThrottle: 0, thrustN: 0 }),
    wattsWanted: ({ spec, state }) => (state.on || state.autoThrottle > 0 ? spec.power.drawW : 0),
    heatMadeW: ({ spec, state }) => spec.nozzleHeatW * Math.min(1, state.thrustN / spec.maxThrustN),
  },
  tank: {
    newState: (spec) => ({ propellantKg: spec.capacityKg }),
    blastJ: ({ spec, state }) => 3e6 * (state.propellantKg / spec.capacityKg),
  },
  gyro: { newState: () => ({}) },
  radar: {
    newState: () => ({ transmitting: false, nextScanS: 0 }),
    wattsWanted: ({ spec, state }) => (state.transmitting ? spec.transmitDrawW : spec.power.drawW),
  },
  lockRadar: {
    newState: () => ({ on: false, nextPulseS: 0, lastEchoS: null }),
    wattsWanted: ({ spec, state }) => (state.on ? spec.transmitDrawW : spec.power.drawW),
  },
  passiveRadar: { newState: () => ({}) },
  infrared: { newState: () => ({}) },
  autocannon: gun,
  ciws: gun,
}

export function behaviourOf<K extends ComponentKind>(component: { kind: K }): Behaviour<K> {
  return BEHAVIOURS[component.kind] as Behaviour<K>
}

/** These have no power switch, because nothing in them runs on electricity. */
const ALWAYS_ON: ComponentKind[] = ['hull', 'tank', 'radiator']

export const hasSwitch = (component: Pick<Component, 'kind'>): boolean => !ALWAYS_ON.includes(component.kind)
