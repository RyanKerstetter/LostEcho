import { blockingRock, findRock, LARGEST_ROCK_M, LARGEST_SURFACE, type Rock, type Rocks } from '../belt.ts'
import { performance } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import type { Survey } from '../computer/chart.ts'
import type { Asteroid } from '../openBelt.ts'
import { bestOf, componentsOf, type Ship } from '../ship.ts'
import { metresToRock } from '../systems/mining.ts'
import type { Battlefield } from './runSensors.ts'

/**
 * Spectrometers look at the light of one asteroid for a few seconds, and then know what it is made of and how heavy it is. After
 * that they notice how it gets poorer for as long as they are near it.
 */

/** Rocks of a battle are only there to hide behind, and there is nothing to find out about them. */
const isAsteroid = (rock: Rock | undefined): rock is Asteroid => rock !== undefined && 'mix' in rock

/** Whether a spectrometer is near enough to a rock, with nothing in between. */
const canStudy = (ship: Ship, { spec }: Component<'spectrometer'>, rock: Rock, rocks: Rocks): boolean =>
  metresToRock(rock, ship.position) <= spec.reachM && blockingRock(rocks, ship.position, rock.position, rock) === null

/** Starts looking at a rock. Returns false if that is no use from here. */
export function startScan({ rocks }: Pick<Battlefield, 'rocks'>, ship: Ship, rockId: string): boolean {
  const rock = findRock(rocks, rockId)
  const spectrometer = bestOf(ship, 'spectrometer')
  if (!spectrometer || !isAsteroid(rock) || !canStudy(ship, spectrometer, rock, rocks)) return false
  Object.assign(spectrometer.state, { rockId, leftS: spectrometer.spec.scanSeconds })
  return true
}

const surveyOf = ({ mix, massKg, takenKg }: Asteroid): Survey => ({ mix, massKg, takenKg })

/** Goes on with every scan. What it finds ends up on the chart of the ship's team. */
export function runScans({ ships, rocks, pictures }: Battlefield, dt: number): void {
  for (const ship of ships)
    for (const spectrometer of componentsOf(ship, 'spectrometer')) {
      const { state } = spectrometer
      if (state.rockId === null || !(ship.team in pictures)) continue
      const { chart } = pictures[ship.team]
      const rock = findRock(rocks, state.rockId)
      const known = chart.get(state.rockId)
      if (ship.destroyed || !known || !isAsteroid(rock) || !canStudy(ship, spectrometer, rock, rocks)) {
        state.rockId = null
        continue
      }
      state.leftS -= performance(spectrometer) * dt
      if (state.leftS > 0 || bestOf(ship, 'computer') === null) continue
      state.rockId = null
      chart.see(rock)
      chart.put({ ...(chart.get(rock.id) ?? known), survey: surveyOf(rock) })
    }
}

/** Looks again at the rocks that a spectrometer has been at and still is near to. */
export function watchRocks({ ships, rocks, pictures }: Battlefield): void {
  for (const ship of ships) {
    const spectrometer = ship.destroyed || !bestOf(ship, 'computer') ? null : bestOf(ship, 'spectrometer')
    if (!spectrometer || !(ship.team in pictures)) continue
    const { chart } = pictures[ship.team]
    for (const known of chart.near(ship.position, spectrometer.spec.reachM + LARGEST_ROCK_M * LARGEST_SURFACE)) {
      if (!known.survey) continue
      const rock = findRock(rocks, known.id)
      if (!isAsteroid(rock) || Math.abs(rock.takenKg - known.survey.takenKg) < 1) continue
      if (canStudy(ship, spectrometer, rock, rocks)) chart.put({ ...known, survey: surveyOf(rock) })
    }
  }
}
