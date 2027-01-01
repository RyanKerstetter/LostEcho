import type { KnownRock } from '../sim/computer/chart.ts'
import type { Component } from '../sim/components/kinds.ts'
import { distance } from '../sim/math/vec3.ts'
import { componentsOf, type Ship } from '../sim/ship.ts'
import { cargoOf } from '../sim/systems/cargo.ts'
import { canCut, cuttingShare, lensOf, metresToRock, rockForLasers } from '../sim/systems/mining.ts'
import { type Rock, rockName } from '../sim/belt.ts'
import type { Game } from './game.ts'
import type { ColorName } from './ui/colors.ts'
import { distanceText, massText, percentText } from './ui/format.ts'
import { statusOf } from './ui/status.ts'

/** What the pages about mining have in common: which rock it is about, and what the lasers and the spectrometer can do with it. */

/** Holds with less room than this are full. */
const FULL_M3 = 0.05

/** The rock that the lasers of the piloted ship are for: the one that was picked, or else the nearest that they reach. */
export const minedRock = ({ piloted, rocks }: Game): Rock | null =>
  componentsOf(piloted, 'miningLaser').length > 0 ? rockForLasers(piloted, rocks) : null

export function isHoldFull(ship: Ship): boolean {
  const { usedM3, volumeM3 } = cargoOf(ship)
  return volumeM3 - usedM3 < FULL_M3
}

type State = [text: string, color: ColorName]

/** What the lasers of the piloted ship are for, how much of their full rate they get from here, and what they are doing. */
export function laserStates(game: Game): Record<'rock' | 'lasers', State> {
  const { piloted } = game
  const rock = minedRock(game)
  return {
    rock: rock
      ? [`${rockName(rock.id)}  ${distanceText(metresToRock(rock, piloted.position))}`, 'white']
      : ['NONE IN REACH', 'grey'],
    lasers: laserState(piloted, rock),
  }
}

/** How much of their full rate the lasers of a ship would cut at from where it is, from 0 to 1. */
function shareFromHere(ship: Ship, lasers: Component<'miningLaser'>[], rock: Rock): number {
  const full = lasers.reduce((sum, { spec }) => sum + spec.kgPerS, 0)
  const now = lasers.reduce(
    (sum, laser) => sum + laser.spec.kgPerS * cuttingShare(laser.spec, metresToRock(rock, lensOf(ship, laser))),
    0,
  )
  return now / full
}

/** The first thing that keeps the lasers from cutting. */
function laserState(ship: Ship, rock: Rock | null): State {
  const lasers = componentsOf(ship, 'miningLaser')
  const working = lasers.filter((laser) => laser.integrity > 0 && laser.enabled && laser.energized)
  if (working.length === 0) return lasers[0] ? statusOf(lasers[0]) : ['NONE', 'grey']
  if (isHoldFull(ship)) return ['HOLD FULL', 'red']
  if (!rock) return ['TOO FAR', 'yellow']
  const rate = working.reduce((sum, { state }) => sum + state.kgPerS, 0)
  const share = percentText(shareFromHere(ship, working, rock))
  if (rate > 0) return [`CUTTING  ${massText(rate)}/S  ${share}`, 'green']
  if (working.some((laser) => canCut(ship, laser, rock))) return [`READY  ${share}`, 'green']
  const isNear = working.some((laser) => metresToRock(rock, lensOf(ship, laser)) <= laser.spec.reachM)
  return [isNear ? 'TURN' : 'TOO FAR', 'yellow']
}

/** The spectrometer of the piloted ship, if it still works. */
const scannerOf = ({ piloted }: Game) =>
  componentsOf(piloted, 'spectrometer').find((part) => part.integrity > 0 && part.enabled && part.energized)

/** Whether a rock is near enough to find out what it is made of. */
export function canScan(game: Game, rock: KnownRock): boolean {
  const scanner = scannerOf(game)
  return scanner !== undefined && metresToRock(rock, game.piloted.position) <= scanner.spec.reachM
}

/** The seconds until a scan of this rock is done, or null if there is none going on. */
export function scanLeft(game: Game, rock: KnownRock): number | null {
  const scanner = scannerOf(game)
  return scanner?.state.rockId === rock.id ? Math.max(0, scanner.state.leftS) : null
}

export const rangeTo = (game: Game, rock: KnownRock): number => distance(rock.position, game.piloted.position)
