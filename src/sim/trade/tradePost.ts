import type { Vec3 } from '../math/vec3.ts'
import { openPlace, placeStation } from '../fleet.ts'
import { componentsOf, type Ship, type TeamId } from '../ship.ts'
import { type Blueprint, findBlueprint } from '../ships/blueprint.ts'
import { readDesigns } from '../ships/read.ts'
import type { World } from '../world.ts'
import file from './tradePost.json' with { type: 'json' }

/** The station near the start of every belt that buys and sells. It belongs to nobody, and nothing can happen to it. */

export const TRADE_POST_PLANS: Blueprint = findBlueprint('trade-post', readDesigns(file).ships)!

/** A team without a player, and without a picture of what is around it. */
export const TRADERS: TeamId = -1
export const isTrader = ({ team }: Pick<Ship, 'team'>): boolean => team === TRADERS

const NEAR: Vec3 = { x: 8000, y: 0, z: -12_000 }

/** Puts the trade post in a belt. It is always in the same place, and never saved. */
export function openTradePost(world: World): Ship {
  const position = openPlace(world, NEAR, 600)
  const post = placeStation(world, TRADE_POST_PLANS, TRADERS, position)
  world.plans.delete(post.id)
  post.safe = true
  for (const radar of componentsOf(post, 'radar')) radar.state.broadcasting = true
  return post
}

/** A trader takes what it needs out of its own stores. */
export function supplyTraders({ ships }: Pick<World, 'ships'>): void {
  for (const ship of ships)
    if (isTrader(ship)) for (const { spec, state } of componentsOf(ship, 'reactor')) state.uraniumKg = spec.coreKg
}
