import { SETTINGS } from './settings.ts'
import { intactShare, type Ship, type TeamId } from './ship.ts'

/** Points of each team. */
export type Score = [number, number]

/** The hill is as high as it is wide. */
export const isOnHill = ({ position: { x, y, z } }: Pick<Ship, 'position'>): boolean =>
  Math.hypot(x, z) <= SETTINGS.hill.radiusM && Math.abs(y) <= SETTINGS.hill.radiusM

/** The team with more ships on the hill than the other. Only that team earns points. */
export function holderOf(ships: readonly Ship[]): TeamId | null {
  const count = (team: TeamId) => ships.filter((ship) => ship.team === team && !ship.destroyed && isOnHill(ship)).length
  const lead = count(0) - count(1)
  return lead === 0 ? null : lead > 0 ? 0 : 1
}

/** Every ship on the hill earns a point a second for the team that holds it, or less if the ship is broken. */
export function holdHill(score: Score, ships: readonly Ship[], dt: number): void {
  const holder = holderOf(ships)
  if (holder === null) return
  for (const ship of ships) if (ship.team === holder && isOnHill(ship)) score[holder] += intactShare(ship) * dt
}
