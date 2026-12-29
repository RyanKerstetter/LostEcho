import { type GunKind, hasSwitch } from './components/kinds.ts'
import { applyHit, randomHit } from './damage/hits.ts'
import { normalizeQuat, type Quat } from './math/quat.ts'
import type { Vec3 } from './math/vec3.ts'
import { findTrack } from './computer/picture.ts'
import { viewTarget } from './computer/target.ts'
import { SETTINGS } from './settings.ts'
import {
  type AutopilotSettings,
  componentsOf,
  dropTarget,
  findComponent,
  type Navigation,
  type Pointing,
  type Ship,
  type TeamId,
} from './ship.ts'
import { disengageAutopilot } from './systems/navigation.ts'
import { clearOfRocks } from './systems/steering.ts'
import { chartedRocks, type World } from './world.ts'

/** Everything a player can tell a ship to do. An AI will use exactly the same commands. */
export type Command = { shipId: number } & (
  | { type: 'attitude'; orientation: Quat }
  | { type: 'pointing'; mode: Pointing }
  | { type: 'thruster'; slot: string; on: boolean }
  | { type: 'allThrusters'; on: boolean }
  | { type: 'waypoint'; position: Vec3 | null }
  | { type: 'autopilot'; mode: Navigation['autopilot'] }
  | { type: 'autopilotSettings'; settings: AutopilotSettings }
  | { type: 'radar'; on: boolean }
  /** Makes a signal the ship's target. `contactId` is the name the player sees, such as 'S04'. */
  | { type: 'target'; contactId: string | null }
  | { type: 'lock'; on: boolean }
  /** Allows guns to fire. They do it by themselves, when they are lined up. */
  | { type: 'weapon'; weapon: GunKind; on: boolean }
  /** How near the target must be before guns fire, or null to leave it to them. */
  | { type: 'fireFrom'; weapon: GunKind; rangeM: number | null }
  /** Keeps the nose on the target and lets the autocannons fire, or stops doing both. */
  | { type: 'noseOn'; on: boolean }
  | { type: 'power'; slot: string; on: boolean }
  | { type: 'radiators'; deployed: boolean }
  | { type: 'testHit' }
)

/** Carries out one order. Returns false, and changes nothing, if this team may not give it or it makes no sense. */
export function applyCommand(world: World, team: TeamId, command: Command): boolean {
  const ship = world.ships.find((candidate) => candidate.id === command.shipId)
  if (!ship || ship.team !== team || ship.destroyed) return false
  const { nav } = ship
  switch (command.type) {
    case 'attitude':
      if (nav.autopilot !== 'off') disengageAutopilot(ship)
      nav.pointing = 'manual'
      nav.targetOrientation = normalizeQuat(command.orientation)
      return true

    case 'pointing':
      if (command.mode === 'waypoint' && !nav.waypoint) return false
      if (command.mode === 'target' && ship.targetId === null) return false
      if (nav.autopilot !== 'off') disengageAutopilot(ship)
      nav.pointing = command.mode
      if (command.mode === 'manual') nav.targetOrientation = ship.orientation
      return true

    case 'thruster': {
      const thruster = componentsOf(ship, 'thruster').find((candidate) => candidate.slot === command.slot)
      if (!thruster) return false
      if (nav.autopilot !== 'off') disengageAutopilot(ship)
      thruster.state.on = command.on
      return true
    }

    case 'allThrusters':
      if (nav.autopilot !== 'off') disengageAutopilot(ship)
      switchThrusters(ship, command.on)
      return true

    case 'waypoint':
      nav.waypoint = command.position && clearOfRocks(chartedRocks(world, team), ship.position, command.position)
      if (!nav.waypoint && nav.autopilot === 'go') disengageAutopilot(ship)
      if (!nav.waypoint && nav.pointing === 'waypoint') {
        nav.pointing = 'manual'
        nav.targetOrientation = ship.orientation
      }
      return true

    case 'autopilot': {
      const attacks = command.mode === 'intercept' || command.mode === 'flyby'
      if (command.mode === 'go' && !nav.waypoint) return false
      if (attacks) {
        const target = viewTarget(world.pictures[team], ship, world.time)
        if (!target?.motion || target.wrecked) return false
      }
      disengageAutopilot(ship)
      nav.autopilot = command.mode
      nav.lockedOn = false
      if (command.mode !== 'off') switchThrusters(ship, false)
      if (attacks) ship.weaponsFree = { autocannon: true, ciws: true }
      return true
    }

    case 'autopilotSettings':
      nav.settings = { ...command.settings }
      return true

    case 'radar':
      for (const radar of componentsOf(ship, 'radar')) radar.state.transmitting = command.on
      return true

    case 'target': {
      if (command.contactId === ship.targetId) return true
      if (command.contactId !== null && !findTrack(world.pictures[team], command.contactId)) return false
      const locked = componentsOf(ship, 'lockRadar').some((radar) => radar.state.on)
      dropTarget(ship)
      ship.targetId = command.contactId
      // A lock radar that was on moves over to the new target.
      if (ship.targetId !== null) switchLockRadar(ship, locked)
      return true
    }

    case 'lock':
      if (command.on && ship.targetId === null) return false
      switchLockRadar(ship, command.on)
      return true

    case 'weapon':
      ship.weaponsFree[command.weapon] = command.on
      return true

    case 'fireFrom':
      ship.fireFromM[command.weapon] = command.rangeM
      return true

    case 'noseOn':
      if (command.on && ship.targetId === null) return false
      disengageAutopilot(ship)
      if (command.on) {
        nav.pointing = 'target'
        ship.weaponsFree.autocannon = true
      }
      return true

    case 'power': {
      const component = findComponent(ship, command.slot)
      if (!component || !hasSwitch(component)) return false
      component.enabled = command.on
      component.tripped = false
      return true
    }

    case 'radiators':
      for (const radiator of componentsOf(ship, 'radiator')) radiator.state.deployed = command.deployed
      return true

    case 'testHit':
      if (!SETTINGS.testHits) return false
      applyHit(ship, randomHit(ship, world.rng), world.rng)
      return true
  }
}

function switchLockRadar(ship: Ship, on: boolean): void {
  for (const radar of componentsOf(ship, 'lockRadar')) radar.state.on = on
}

function switchThrusters(ship: Ship, on: boolean): void {
  for (const thruster of componentsOf(ship, 'thruster')) thruster.state.on = on
}
