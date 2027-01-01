import { forGuns, type GunKind, hasSwitch } from './components/kinds.ts'
import { applyHit, randomHit } from './damage/hits.ts'
import { normalizeQuat, type Quat } from './math/quat.ts'
import type { Vec3 } from './math/vec3.ts'
import { performance } from './components/condition.ts'
import { currentId, findTrack } from './computer/picture.ts'
import { broadcastReachM } from './sensors/broadcast.ts'
import { viewTarget } from './computer/target.ts'
import { SETTINGS } from './settings.ts'
import {
  type AutopilotSettings,
  componentsOf,
  dropTarget,
  findComponent,
  isStation,
  type Navigation,
  type Pointing,
  type Ship,
  type TeamId,
} from './ship.ts'
import { startScan } from './sensors/spectrometer.ts'
import { dumpCargo } from './systems/cargo.ts'
import { turnValve } from './systems/coolant.ts'
import { dock, transfer } from './systems/docking.ts'
import { changeLanes, type Recipe, startJob } from './systems/industry.ts'
import { pickRock, releaseRock, switchLasers } from './systems/mining.ts'
import { disengageAutopilot } from './systems/navigation.ts'
import { clearOfRocks } from './systems/steering.ts'
import { obstaclesNear, type World } from './world.ts'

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
  /** Lets a radar tell everyone where the ship is, instead of searching. */
  | { type: 'broadcast'; on: boolean }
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
  /** Opens or shuts the regulator of a coolant line. */
  | { type: 'valve'; line: string; open: boolean }
  | { type: 'radiators'; deployed: boolean }
  /** Picks the asteroid that the mining lasers are for, or leaves it to them. */
  | { type: 'mine'; rockId: string | null }
  /** Switches the mining lasers on and off. */
  | { type: 'laser'; on: boolean }
  /** Finds out what an asteroid is made of. */
  | { type: 'scan'; rockId: string }
  /** Keeps an asteroid in the navigation system, so that it can be found again. */
  | { type: 'saveRock'; rockId: string; saved: boolean }
  /** Throws something out of the hold. */
  | { type: 'dump'; item: string }
  /** Ties the ship to another ship or station of the same player, or to a trader that it sees. */
  | { type: 'dock'; hostId: number }
  | { type: 'dockAt'; contactId: string }
  | { type: 'undock' }
  /** Moves cargo or fuel through the cable, or buys and sells it: all of it with null, or no more of it with 0. */
  | { type: 'transfer'; item: string; give: boolean; kg: number | null }
  /** Starts a job for the machines of a station: all there is of something, or so many kilograms of it. */
  | { type: 'job'; recipe: Recipe; input: string; lanes: number; kg: number | null }
  /** Gives a job more or fewer lanes, or calls it off with 0. */
  | { type: 'jobLanes'; jobId: number; lanes: number }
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
      if (command.mode === 'rock' && !ship.mining) return false
      if (command.mode === 'sun' && componentsOf(ship, 'solarPanel').length === 0) return false
      if (nav.autopilot !== 'off') disengageAutopilot(ship)
      nav.pointing = command.mode
      if (command.mode === 'manual') nav.targetOrientation = ship.orientation
      return true

    case 'thruster': {
      const thruster = componentsOf(ship, 'thruster').find((candidate) => candidate.slot === command.slot)
      if (!thruster) return false
      if (nav.autopilot !== 'off') disengageAutopilot(ship)
      if (command.on) ship.docked = null
      thruster.state.on = command.on
      return true
    }

    case 'allThrusters':
      if (nav.autopilot !== 'off') disengageAutopilot(ship)
      if (command.on) ship.docked = null
      switchThrusters(ship, command.on)
      return true

    case 'waypoint':
      nav.waypoint =
        command.position && clearOfRocks(obstaclesNear(world, team, command.position), ship.position, command.position)
      if (!nav.waypoint && nav.autopilot === 'go') disengageAutopilot(ship)
      if (!nav.waypoint && nav.pointing === 'waypoint') {
        nav.pointing = 'manual'
        nav.targetOrientation = ship.orientation
      }
      return true

    case 'autopilot': {
      const attacks = command.mode === 'intercept' || command.mode === 'flyby'
      if (isStation(ship)) return false
      if (command.mode === 'go' && !nav.waypoint) return false
      if (attacks) {
        const target = viewTarget(world.pictures[team], ship, world.time)
        if (!target?.motion || target.wrecked) return false
      }
      disengageAutopilot(ship)
      if (command.mode !== 'off' && command.mode !== 'stop') ship.docked = null
      nav.autopilot = command.mode
      nav.lockedOn = false
      if (command.mode !== 'off') switchThrusters(ship, false)
      if (attacks) ship.weaponsFree = forGuns(true)
      return true
    }

    case 'autopilotSettings':
      nav.settings = { ...command.settings }
      return true

    case 'radar': {
      const radars = componentsOf(ship, 'radar')
      const free = radars.filter(({ state }) => !state.broadcasting)
      // The only one stops broadcasting if it has to search.
      for (const { state } of free.length > 0 || !command.on ? free : radars)
        Object.assign(state, { transmitting: command.on, broadcasting: false })
      return true
    }

    case 'broadcast': {
      const radars = componentsOf(ship, 'radar').filter((radar) => performance(radar) > 0)
      if (command.on && radars.length === 0) return false
      for (const { state } of radars) state.broadcasting = false
      if (!command.on) return true
      const best = radars.reduce((a, b) => (broadcastReachM(b.spec) > broadcastReachM(a.spec) ? b : a))
      Object.assign(best.state, { broadcasting: true, transmitting: false })
      return true
    }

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
        ship.weaponsFree.autocannon = ship.weaponsFree.railgun = true
      }
      return true

    case 'power': {
      const component = findComponent(ship, command.slot)
      if (!component || !hasSwitch(component)) return false
      component.enabled = command.on
      component.tripped = false
      return true
    }

    case 'valve':
      return turnValve(ship, command.line, command.open)

    case 'radiators':
      for (const radiator of componentsOf(ship, 'radiator')) radiator.state.deployed = command.deployed
      return true

    case 'mine': {
      if (command.rockId === null) {
        releaseRock(ship)
        return true
      }
      const rock = world.pictures[team].chart.get(command.rockId)
      if (!rock || !componentsOf(ship, 'miningLaser').some(({ integrity }) => integrity > 0)) return false
      pickRock(ship, rock)
      return true
    }

    case 'laser':
      if (componentsOf(ship, 'miningLaser').length === 0) return false
      switchLasers(ship, command.on)
      return true

    case 'scan':
      return world.pictures[team].chart.has(command.rockId) && startScan(world, ship, command.rockId)

    case 'saveRock': {
      const { chart } = world.pictures[team]
      const rock = chart.get(command.rockId)
      if (!rock) return false
      chart.put({ ...rock, saved: command.saved })
      return true
    }

    case 'dump':
      return dumpCargo(ship, command.item)

    case 'dock': {
      const host = world.ships.find(({ id }) => id === command.hostId)
      return host?.team === team && dock(ship, host)
    }

    case 'dockAt': {
      const picture = world.pictures[team]
      const seen = [...picture.inSight].find(([, id]) => currentId(picture, id) === command.contactId)
      return dock(
        ship,
        world.ships.find(({ id }) => id === seen?.[0]),
      )
    }

    case 'undock':
      ship.docked = null
      return true

    case 'transfer':
      return transfer(world, ship, command.item, command.give, command.kg)

    case 'job':
      return startJob(ship, command.recipe, command.input, command.lanes, command.kg)

    case 'jobLanes':
      return changeLanes(ship, command.jobId, command.lanes)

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
