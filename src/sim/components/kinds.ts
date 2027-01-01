import type { Vec3 } from '../math/vec3.ts'
import type { CoolantLine } from '../ships/blueprint.ts'
import type { TileAt } from '../ships/tiles.ts'
import { type CargoItem, itemMassKg } from '../systems/cargo.ts'
import type { FaultId } from './faults.ts'

/**
 * Every kind of component a ship can carry.
 *
 * A component is a part (its fixed numbers, from parts.ts) bolted into a slot of a ship design. To add a new kind, give it
 * an entry in Kinds and in BEHAVIOURS below, then add a part to parts.ts and a slot to a ship. Power, heat and damage work
 * for it straight away. See docs/ships-and-components.md.
 */

/** How big a mount on the outside of a hull is. */
export type HardpointSize = 'small' | 'medium' | 'large'

/** The numbers every part has, whatever it does. */
export interface CommonSpec {
  /** Its name in parts.ts. */
  id: string
  /** What the player calls it, and what tells it apart from others of its kind. */
  label: string
  model: string
  /** Where it goes: inside the hull, on a hardpoint of this size or a bigger one, or against the hull as a thruster. */
  goes: 'inside' | HardpointSize | 'thruster'
  /** The tiles it takes up: across, high and long. On a hardpoint, 'high' is the way out from the hull. */
  tiles: TileAt
  /** Its real size in metres, if it reaches out of its tiles, in the same order. */
  reachesM?: TileAt
  massKg: number
  /** No longer in the ship editor. It is still here for the ships that have it. */
  retired?: true
  /** Damage energy that takes it from new to destroyed. */
  toughnessJ: number
  power: {
    /** Electricity it uses while running. */
    drawW: number
    /** Its place in the queue when there isn't enough, unless the player changes it. Higher numbers are fed first. */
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

/** The numbers of anything that hears other radars. */
export interface ReceiverSpec {
  /** The faintest signal it can make out. */
  sensitivityW: number
  bearingErrorRad: number
}

export interface GunSpec {
  /** The way it faces: along the ship's nose, or straight out from the hull. */
  faces: 'forward' | 'outwards'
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
  /** A railgun that is ready, but would hit an asteroid or a ship of its own team first. */
  blocked: boolean
  /** The chance that a round fired now would hit the target, from 0 to 1. */
  hitChance: number
  /** What that was on average over the last few seconds. */
  recentChance: number
  /** Rounds fired since the start of the match. */
  fired: number
}

/** What a machine of a station remembers. Each is one lane. */
export interface MachineState {
  /** The job it is working on. */
  job: number | null
  /** It has what it needs for that, and only waits for electricity. */
  working: boolean
}
export type MachineKind = 'refinery' | 'assembler'

export const GUN_KINDS = ['autocannon', 'ciws', 'railgun'] as const
export type GunKind = (typeof GUN_KINDS)[number]
export const isGunKind = (kind: ComponentKind): kind is GunKind => (GUN_KINDS as readonly string[]).includes(kind)
/** The same setting for every kind of gun. */
export const forGuns = <T>(value: T): Record<GunKind, T> => ({ autocannon: value, ciws: value, railgun: value })

/** One regulator: a valve in a coolant line. */
export interface Valve {
  open: boolean
  /** It shut by itself. */
  tripped: boolean
  /** The player opened it again after that, so it leaves itself alone from now on. */
  held: boolean
}

/** For each kind: the extra numbers in its spec, and what it remembers while running. */
export interface Kinds {
  hull: { spec: object; state: object }
  /** Works out what the sensors of its ship have found. Without it, what they measure is of no use to anyone. */
  computer: { spec: object; state: object }
  reactor: {
    spec: {
      maxOutputW: number
      efficiency: number
      /** The uranium in a full core. */
      coreKg: number
    }
    state: { outputW: number; uraniumKg: number }
  }
  /** Turns sunlight into electricity, as far as it faces the sun and nothing is in the way. */
  solarPanel: {
    spec: {
      areaM2: number
      efficiency: number
      /** It stands on a mast and turns about it to follow the sun. */
      tracks: boolean
    }
    state: {
      /** How much of the sunlight it catches right now, from 0 to 1. */
      sunlit: number
      outputW: number
    }
  }
  battery: { spec: { capacityJ: number; maxFlowW: number }; state: { chargeJ: number } }
  /** A tank of water with a pump. It cools whatever is on its lines, and warms the radiators on them. */
  coolant: {
    spec: { capacityKg: number }
    state: {
      waterKg: number
      /** Something is being cooled by it. */
      pumping: boolean
    }
  }
  /** A block of valves. Each can shut one coolant line. */
  regulator: { spec: { valves: number }; state: { valves: Valve[] } }
  /** A solid block. A shell has to go through it like through a wall. */
  armour: { spec: { thicknessMm: number }; state: object }
  radiator: { spec: { stowedAreaM2: number }; state: { deployed: boolean } }
  thruster: {
    spec: {
      maxThrustN: number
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
  /** A room for ore and for ammunition. Guns are fed from it. */
  cargo: { spec: { volumeM3: number }; state: { items: CargoItem[] } }
  gyro: { spec: { torqueNm: number; maxTurnRadPerS: number }; state: object }
  /** Sweeps the whole sky. Everyone can hear it. It hears others too, whether it transmits or not. */
  radar: {
    spec: TransmitterSpec & ReceiverSpec & { scanSeconds: number }
    state: {
      transmitting: boolean
      nextScanS: number
      /** It sends out where this ship or station is, and what it buys and sells. */
      broadcasting: boolean
    }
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
  /** The listening half of a radar on its own. Nobody can hear it. */
  passiveRadar: { spec: ReceiverSpec; state: object }
  infrared: {
    spec: {
      /** Faintest heat it can pick out from the background, in watts per square metre at the sensor. */
      thresholdWPerM2: number
      bearingErrorRad: number
    }
    state: object
  }
  /** Tells what an asteroid is made of by its light, and how heavy it is. */
  spectrometer: {
    spec: {
      /** How near the surface of the asteroid has to be, and how long it has to look. */
      reachM: number
      scanSeconds: number
      scanDrawW: number
    }
    state: {
      /** The asteroid it is looking at, and how much longer it needs. */
      rockId: string | null
      leftS: number
    }
  }
  /** Cuts pieces off an asteroid, and draws them into the holds. */
  miningLaser: {
    spec: {
      faces: 'forward'
      kgPerS: number
      /** How near the surface of the asteroid has to be, and from where the laser only cuts at half its rate. */
      reachM: number
      halfAtM: number
      swingRad: number
      turnRadPerS: number
      cutDrawW: number
    }
    state: {
      /** The player's switch. It only cuts when there is something in front of it to cut. */
      on: boolean
      /** The asteroid that it is cutting. */
      rockId: string | null
      /** What it gets out of the asteroid right now. */
      kgPerS: number
      /** Where it points, in the world's axes. */
      aim: Vec3
    }
  }
  /** A cable to another ship or station. */
  dock: {
    spec: {
      /** How near the other hull has to be. */
      reachM: number
      /** What goes through it at most: cargo or fuel, and electricity. */
      kgPerS: number
      maxFlowW: number
    }
    state: object
  }
  /** Turns ore into metals, and ice into fuel. */
  refinery: { spec: { kgPerS: number; workDrawW: number }; state: MachineState }
  /** Builds the components of ships from materials. */
  assembler: { spec: { workDrawW: number }; state: MachineState }
  /** Fires forward, by itself, once the nose of the ship points close enough to the target. */
  autocannon: { spec: GunSpec; state: GunState }
  /** A turret that aims and fires by itself. */
  ciws: { spec: GunSpec; state: GunState }
  /**
   * Throws a slug at many kilometres a second. Its rails run deep into the hull, so it is the ship that has to point at the
   * target, and the rails have to be charged again after every shot.
   */
  railgun: {
    spec: GunSpec & {
      /** The room its rails need behind the mount: this many tiles across, and this many deep. */
      rails: { across: number; deep: number }
      chargeDrawW: number
    }
    state: GunState
  }
}

export type ComponentKind = keyof Kinds

/** A part: the fixed numbers for one model of component. */
export type Part<K extends ComponentKind = ComponentKind> = { [P in K]: CommonSpec & Kinds[P]['spec'] & { kind: P } }[K]

/** The place and size of something solid, in the ship's own axes, in metres. */
export interface Body {
  position: Vec3
  size: Vec3
}

interface Installed {
  slot: string
  label: string
  /** Centre of the component in the ship's own axes, in metres. */
  position: Vec3
  size: Vec3
  /** Behind the walls of the hull, instead of on the outside. */
  inside: boolean
  /** For something on the outside: the way out from the hull, in the ship's own axes. */
  outwards: Vec3 | null
  /** For something on a hardpoint: what of it is behind the walls, under the mount. */
  roots: readonly Body[]
  /** For a thruster: the slot of the tank that feeds it. */
  feedSlot: string | null
  /** The coolant lines it is on. It uses the first that works, so the others are its backups. */
  lines: readonly CoolantLine[]
  /** For a gun: the way it points when it has no target, in the ship's own axes. */
  facing: Vec3
  /** When there isn't enough electricity, higher numbers are fed first. */
  priority: number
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
  /** If it has a coolant leak: the line that loses water through it. */
  leaksFrom: string | null
}

/** A component in a ship: which part it is, and the state it is in. */
export type Component<K extends ComponentKind = ComponentKind> = {
  [P in K]: Installed & { kind: P; spec: Part<P>; state: Kinds[P]['state'] }
}[K]

export const isGun = (component: Component): component is Component<GunKind> => isGunKind(component.kind)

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
    blocked: false,
    recentChance: 0,
    hitChance: 0,
    fired: 0,
  }),
  heatMadeW: ({ spec, state }: { spec: GunSpec; state: GunState }) => spec.heatPerRoundJ * state.roundsPerS,
  /** The rounds in its feed. The rest are in the hold. */
  blastJ: () => 0.5e6,
}

/** The energy that a slug has when it leaves its railgun. */
const slugJ = ({ roundKg, muzzleVelocityMps }: GunSpec): number => 0.5 * roundKg * muzzleVelocityMps ** 2
/** What a charged railgun throws around if it is hit, as a share of the energy in it. */
const RAILS_BLAST = 0.2

const machine = {
  newState: (): MachineState => ({ job: null, working: false }),
  wattsWanted: ({ spec, state }: { spec: { workDrawW: number }; state: MachineState }) =>
    state.working ? spec.workDrawW : 0,
}

/** What a pump still uses when nothing needs its water. */
const RESTING_PUMP = 0.1
/** Energy of a hit hold's ammunition, for each kilogram. Most of it only burns. */
const AMMO_BLAST_J_PER_KG = 500

export const BEHAVIOURS: { [K in ComponentKind]: Behaviour<K> } = {
  hull: { newState: () => ({}) },
  computer: { newState: () => ({}) },
  reactor: {
    newState: ({ coreKg }) => ({ outputW: 0, uraniumKg: coreKg }),
    heatMadeW: ({ spec, state }) => state.outputW * (1 / spec.efficiency - 1),
    blastJ: () => 3e6,
  },
  solarPanel: { newState: () => ({ sunlit: 0, outputW: 0 }) },
  battery: {
    newState: (spec) => ({ chargeJ: spec.capacityJ }),
    blastJ: ({ spec, state }) => 1e6 * (state.chargeJ / spec.capacityJ),
  },
  coolant: {
    newState: (spec) => ({ waterKg: spec.capacityKg, pumping: true }),
    wattsWanted: ({ spec, state }) => spec.power.drawW * (state.pumping ? 1 : RESTING_PUMP),
  },
  regulator: {
    newState: (spec) => ({
      valves: Array.from({ length: spec.valves }, () => ({ open: true, tripped: false, held: false })),
    }),
  },
  armour: { newState: () => ({}) },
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
    blastJ: ({ state }) => 150 * state.propellantKg,
  },
  cargo: {
    newState: () => ({ items: [] }),
    blastJ: ({ state }) =>
      state.items.reduce((sum, item) => sum + (item.type === 'ammo' ? AMMO_BLAST_J_PER_KG * itemMassKg(item) : 0), 0),
  },
  gyro: { newState: () => ({}) },
  radar: {
    newState: () => ({ transmitting: false, nextScanS: 0, broadcasting: false }),
    wattsWanted: ({ spec, state }) =>
      state.transmitting || state.broadcasting ? spec.transmitDrawW : spec.power.drawW,
  },
  lockRadar: {
    newState: () => ({ on: false, nextPulseS: 0, lastEchoS: null }),
    wattsWanted: ({ spec, state }) => (state.on ? spec.transmitDrawW : spec.power.drawW),
  },
  passiveRadar: { newState: () => ({}) },
  infrared: { newState: () => ({}) },
  spectrometer: {
    newState: () => ({ rockId: null, leftS: 0 }),
    wattsWanted: ({ spec, state }) => (state.rockId === null ? spec.power.drawW : spec.scanDrawW),
  },
  miningLaser: {
    newState: () => ({ on: false, rockId: null, kgPerS: 0, aim: { x: 0, y: 0, z: -1 } }),
    wattsWanted: ({ spec, state }) => (state.rockId ? spec.cutDrawW : spec.power.drawW),
  },
  dock: { newState: () => ({}) },
  refinery: machine,
  assembler: machine,
  autocannon: gun,
  ciws: gun,
  railgun: {
    newState: gun.newState,
    wattsWanted: ({ spec, state }) => (state.reloadS > 0 ? spec.chargeDrawW : spec.power.drawW),
    // What it takes up while it charges doesn't all turn into heat: some of it leaves with the slug.
    heatMadeW: ({ spec, state, powerUsedW }) =>
      state.reloadS > 0 && powerUsedW > 0 ? (-slugJ(spec) * spec.roundsPerMinute) / 60 : 0,
    blastJ: ({ spec, state }) => RAILS_BLAST * slugJ(spec) * (1 - (state.reloadS * spec.roundsPerMinute) / 60),
  },
}

export function behaviourOf<K extends ComponentKind>(component: { kind: K }): Behaviour<K> {
  return BEHAVIOURS[component.kind] as Behaviour<K>
}

/** These have no power switch, because nothing in them runs on electricity. */
const ALWAYS_ON: ComponentKind[] = ['hull', 'tank', 'radiator', 'regulator', 'armour', 'cargo']

export const hasSwitch = (component: Pick<Component, 'kind'>): boolean => !ALWAYS_ON.includes(component.kind)
