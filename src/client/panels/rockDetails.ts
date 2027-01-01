import { rockName } from '../../sim/belt.ts'
import type { KnownRock } from '../../sim/computer/chart.ts'
import { MINERALS } from '../../sim/minerals.ts'
import { componentsOf } from '../../sim/ship.ts'
import type { Game } from '../game.ts'
import { canScan, rangeTo, scanLeft } from '../mining.ts'
import { besideRock } from '../../sim/systems/steering.ts'
import { bestOrePrice } from '../stations.ts'
import { createReadings } from '../ui/checklist.ts'
import { h, key, setText, setVariable } from '../ui/dom.ts'
import { classText, countText, distanceText, heightText, massText, placeText, shareText } from '../ui/format.ts'

/** Less of a mineral than this isn't worth a line. */
const WORTH_SHOWING = 1e-6

/** What to call a rock. In a battle they are only there to hide behind, and have no names. */
export const nameOfRock = (game: Game, { id }: Pick<KnownRock, 'id'>): string =>
  game.mode === 'battle' ? 'ROCK' : rockName(id)

/** Everything that is known about one asteroid, and the keys for what can be done with it. The same on every page. */
export function createRockDetails(game: Game) {
  const isBattle = game.mode === 'battle'
  let shown: KnownRock | null = null
  const readings = createReadings({
    type: 'TYPE',
    range: 'RANGE',
    size: 'SIZE',
    height: 'HEIGHT',
    mass: 'MASS',
    mined: 'MINED',
    value: 'CR / T',
    place: 'POSITION',
  })
  const minerals = MINERALS.map((mineral) => {
    const share = h('output')
    const bar = h('div', { class: 'bar flat', color: 'blue' }, h('i'))
    return { mineral, share, bar, element: h('li', {}, h('span', { text: mineral }), bar, share) }
  })
  const makeup = h('ul', { class: 'makeup' }, ...minerals.map(({ element }) => element))
  makeup.hidden = isBattle

  const forRock = (press: (rock: KnownRock) => void) => () => shown && press(shown)
  const scan = key(
    'SCAN',
    forRock(({ id }) => game.order({ type: 'scan', rockId: id })),
  )
  const save = key(
    'SAVE',
    forRock(({ id, saved }) => game.order({ type: 'saveRock', rockId: id, saved: !saved })),
  )
  const goThere = key(
    'SET WPT',
    forRock((rock) => game.order({ type: 'waypoint', position: besideRock(rock, game.piloted.position) })),
  )
  const aim = key(
    'AIM LASERS',
    forRock(({ id }) => game.order({ type: 'mine', rockId: isPicked(id) ? null : id })),
  )
  const isPicked = (id: string) => game.piloted.mining?.rockId === id

  return {
    element: h(
      'div',
      { class: 'rock-details' },
      readings.element,
      h(
        'div',
        { class: 'group' },
        !isBattle && scan.element,
        !isBattle && save.element,
        goThere.element,
        !isBattle && aim.element,
      ),
      makeup,
    ),
    update(rock: KnownRock): void {
      shown = rock
      const ship = game.piloted
      const { survey, saved } = rock
      readings.set('type', isBattle ? '--' : classText(rock.class))
      readings.set('range', distanceText(rangeTo(game, rock)))
      readings.set('size', distanceText(2 * rock.radiusM))
      readings.set('height', heightText(rock.position.y))
      readings.set('mass', survey ? massText(survey.massKg) : '--')
      readings.set('mined', survey ? massText(survey.takenKg) : '--')
      readings.set('place', placeText(rock.position))
      const price = survey && bestOrePrice(game, survey.mix)
      readings.set('value', price === null ? '--' : countText(price), price === null ? 'white' : 'green')
      for (const { mineral, share, bar, element } of minerals) {
        const part = survey?.mix[mineral] ?? 0
        element.hidden = part < WORTH_SHOWING
        setText(share, shareText(part))
        setVariable(bar, '--fill', String(part))
      }
      const left = scanLeft(game, rock)
      scan.element.hidden = componentsOf(ship, 'spectrometer').length === 0
      scan.set({
        text: left !== null ? `SCAN ${Math.ceil(left)} S` : survey ? 'SCANNED' : 'SCAN',
        lit: left !== null || survey !== null,
        color: left !== null ? 'yellow' : survey ? 'green' : 'cyan',
        disabled: ship.destroyed || survey !== null || (left === null && !canScan(game, rock)),
      })
      save.set({
        text: saved ? 'SAVED' : 'SAVE',
        lit: saved,
        color: saved ? 'green' : 'cyan',
        disabled: ship.destroyed,
      })
      goThere.set({ disabled: ship.destroyed })
      aim.element.hidden = componentsOf(ship, 'miningLaser').length === 0
      const picked = isPicked(rock.id)
      aim.set({ lit: picked, color: picked ? 'green' : 'cyan', disabled: ship.destroyed })
    },
  }
}
