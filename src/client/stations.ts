import { LARGEST_SURFACE } from '../sim/belt.ts'
import type { Bulletin } from '../sim/computer/picture.ts'
import { distance, type Vec3 } from '../sim/math/vec3.ts'
import type { Mix } from '../sim/minerals.ts'
import { isStation } from '../sim/ship.ts'
import { orePrice } from '../sim/trade/market.ts'
import type { Game } from './game.ts'
import { besideRock } from '../sim/systems/steering.ts'

/** A station that the player owns or has heard from. */
export interface KnownStation {
  key: string
  name: string
  own: boolean
  position: Vec3
  radiusM: number
  /** The last thing it said. Null for the player's own. */
  bulletin: Bulletin | null
}

/** Every station that is known, the player's own first and then the nearest. */
export function stationsKnown(game: Game): KnownStation[] {
  const own = game.ships.filter(isStation).map(({ id, design, position }): KnownStation => {
    return { key: `ship-${id}`, name: design.label, own: true, position, radiusM: design.radiusM, bulletin: null }
  })
  const heard = [...game.bulletins.values()]
    .filter(({ station }) => station)
    .map((bulletin): KnownStation => {
      const { id, name, position, radiusM } = bulletin
      return { key: `bulletin-${id}`, name, own: false, position, radiusM, bulletin }
    })
  const awayM = ({ position }: KnownStation) => distance(position, game.piloted.position)
  return [...own, ...heard].sort((a, b) => Number(b.own) - Number(a.own) || awayM(a) - awayM(b))
}

/** A place next to a station, on the side of a ship. */
export const besideStation = ({ position, radiusM }: Pick<KnownStation, 'position' | 'radiusM'>, ship: Vec3): Vec3 =>
  besideRock({ id: '', position, radiusM: radiusM / LARGEST_SURFACE, seed: 0, isBall: true }, ship)

/** The most that anyone who was heard pays for a tonne of ore, or null if nobody was. */
export function bestOrePrice({ bulletins }: Pick<Game, 'bulletins'>, mix: Mix): number | null {
  const prices = [...bulletins.values()].flatMap(({ market }) => (market ? [orePrice(market, mix)] : []))
  return prices.length > 0 ? Math.max(...prices) : null
}
