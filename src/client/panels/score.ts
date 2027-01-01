import { SETTINGS } from '../../sim/settings.ts'
import type { Game } from '../game.ts'
import type { ColorName } from '../ui/colors.ts'
import { h, setText, setVariable } from '../ui/dom.ts'

/** The points for holding the hill. Nothing is shown where there is no hill. */
export function createScore(game: Game) {
  const side = (name: string, color: ColorName) => {
    const points = h('output', { color })
    const bar = h('div', { class: 'bar flat', color }, h('i'))
    return { element: h('div', {}, h('span', { text: name }), points, bar), points, bar }
  }
  const [mine, theirs] = [side('YOU', 'green'), side('ENEMY', 'red')]
  const { pointsToWin } = SETTINGS.hill
  const element = h('div', { class: 'score' }, h('h3', { text: 'HILL' }), mine.element, theirs.element)
  return {
    element,
    update() {
      const { score } = game
      element.hidden = !score
      if (!score) return
      ;[mine, theirs].forEach(({ points, bar }, i) => {
        const earned = Math.min(pointsToWin, Math.floor(score[i]))
        const rates = i === 0 ? game.ships.map((ship) => game.earns(ship)).filter((rate) => rate !== null) : []
        const rate = rates.reduce((sum, each) => sum + each, 0)
        setText(points, `${earned}${rates.length > 0 ? `  +${rate.toFixed(1)}/S` : ''}`)
        setVariable(bar, '--fill', String(earned / pointsToWin))
      })
    },
  }
}
