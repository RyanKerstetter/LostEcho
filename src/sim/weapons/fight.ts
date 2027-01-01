import { type Component, isGun } from '../components/kinds.ts'
import { performance } from '../components/condition.ts'
import { componentsOf, type Ship } from '../ship.ts'
import { roundsLeft } from '../systems/cargo.ts'
import { isFiring } from './guns.ts'

/** A fight is over this long after the last shot. */
export const FIGHT_LASTS_S = 120

type BigGun = Component<'autocannon'> | Component<'railgun'>

/** The guns of a ship that hurt, whether they still work or not. */
export const bigGunsOf = (ship: Ship): BigGun[] => [
  ...componentsOf(ship, 'autocannon'),
  ...componentsOf(ship, 'railgun'),
]

/** Whether a gun works and has something to load it with. */
export const isUsable = (ship: Ship, gun: BigGun): boolean =>
  performance(gun) > 0 && roundsLeft(ship, gun.spec.calibreMm) > 0

/** Whether a ship has a gun that hurts, such as an autocannon, that works and has something to load it with. */
export const isArmed = (ship: Ship): boolean => bigGunsOf(ship).some((gun) => isUsable(ship, gun))

/** Whether a ship has shot, was shot at or was aimed at just now. */
export const isInFight = (ship: Ship, time: number): boolean =>
  time - (ship.lastHit?.time ?? -Infinity) < 1 ||
  time - (ship.lockWarningS ?? -Infinity) < 1 ||
  ship.components.some((component) => isGun(component) && isFiring(component))
