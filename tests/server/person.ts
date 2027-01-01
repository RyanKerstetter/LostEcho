import type { Player } from '../../src/server/lobbies.ts'
import type { Blueprint } from '../../src/sim/ships/blueprint.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { smallShip } from '../sim/blueprints.ts'
import { PROSPECTOR } from '../sim/miner.ts'
import { OUTPOST } from '../sim/stations.ts'

/** Someone with an account that only exists in this test. They can use the public ships and the small one. */
export const person = (id: string): Player & { saved: unknown; belt: unknown } => {
  const ships: Record<string, Blueprint> = {
    brawler: BRAWLER_PLANS,
    prospector: PROSPECTOR,
    'ship-a': smallShip,
    outpost: OUTPOST,
  }
  return {
    id,
    name: id.toUpperCase(),
    saved: null,
    belt: null,
    lastShip: null,
    findShip: (designId) => ships[designId] ?? null,
    setLastShip(designId) {
      this.lastShip = designId
    },
    hasSandbox() {
      return this.saved !== null
    },
    loadSandbox() {
      return this.saved
    },
    keepSandbox(sandbox) {
      this.saved = JSON.parse(JSON.stringify(sandbox))
    },
    loadBelt() {
      return this.belt
    },
    keepBelt(saved) {
      this.belt = JSON.parse(JSON.stringify(saved))
    },
  }
}
