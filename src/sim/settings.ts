/** The shape of a match. Numbers about ships are in components/parts.ts and ships/, and sensor rules are in sensors/. */
export const SETTINGS = {
  /** Simulation steps each second. */
  ticksPerSecond: 20,
  belt: {
    /** The fight happens in a disc of rocks this big. */
    radiusM: 27_500,
    /** Every rock is within half of this of the centre line. */
    thicknessM: 4000,
    /** Closest two mountains can be. The belt is packed until no more fit, so this is also the typical gap. */
    spacingM: 7500,
    smallestRockM: 400,
    largestRockM: 2200,
    /** Smaller rocks in between, down to the size of a ship. On radar they look just like a ship that isn't moving. */
    boulders: 160,
    smallestBoulderM: 8,
  },
  /** The place to hold, in the middle. Every ship on it earns a point a second, or less if it is damaged. */
  hill: { radiusM: 10_000, pointsToWin: 600 },
  /** Drawn on the map as the edge of the battle. Nothing stops a ship from leaving. */
  battleRadiusM: 25_000,
  /** How far apart the two teams start. Every ship is half as far from the middle. */
  startGapM: 40_000,
  /**
   * Each team starts at random places in a wedge this wide, as seen from the middle, and no more than this far above or below it.
   * Its ships are at least this far apart in it: the further, the better they can triangulate. Large teams are closer together,
   * so that half of the wedge is always left to chance.
   */
  startWedgeDeg: 75,
  startHeightM: 1500,
  startSeparationDeg: 25,
  /** How many ships each team has unless the host picks others, and the most that can be picked. */
  shipsPerTeam: 2,
  mostShipsPerTeam: 8,
  /** Lets players shoot test hits at their own ships, to try out the damage system. */
  testHits: true,
}

export const TICK_S = 1 / SETTINGS.ticksPerSecond
