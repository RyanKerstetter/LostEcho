# Tuning

Change a number, save, and start a new match. With `npm run dev` running, the server restarts by itself. That ends a battle, but a sandbox goes on with CONTINUE.

Afterwards, run `npm test`. Some tests check the balance, such as "sees a burning ship from behind across the whole belt, but not one burning towards it". If one fails, decide whether the change or the test is right.

## The endless belt: `src/sim/openBelt.ts`

Everything here except the last two rows of this table moves the rocks of every belt that players already know.

| To change                                               | Edit                                                            |
| ------------------------------------------------------- | --------------------------------------------------------------- |
| How far apart rocks are in the thick of it, in the open | `THICK_GAP_M`, `OPEN_GAP_M`                                     |
| How far it is from thick to open                        | the distances in `gapAt`                                        |
| How far the belt is thick around the start              | `HOME_M`, `HOME_ENDS_M`                                         |
| How crowded areas are, how far apart, and how unlike    | `CROWDS`, `MORE_HALFWAY`, `MOST_MORE`                           |
| How big rocks are from area to area                     | `SIZES`, `RADIUS_HALFWAY_M`, `SIZES_DIFFER`, `LARGEST_RADIUS_M` |
| How strongly areas lean to one class or resource        | `LEADS`                                                         |
| Room between rocks, and around the start                | `ROOM_M`, `START_ENDS_M`, `START_FADES_M`                       |
| How high above and below the middle there are rocks     | `HIGHEST_M`                                                     |
| Smallest rocks, and how rare large ones are             | `SMALLEST_M`, `STEEPNESS`                                       |
| How many asteroids there are of each class              | `USUAL_CHANCES` in `src/sim/minerals.ts`                        |
| What the classes are made of, and how rich              | `MAKEUP` in there                                               |
| How big regions are, and how unlike                     | `REGION_M`, `LEANING`                                           |
| How long asteroids last                                 | `SMALLEST_RESERVE_KG`, `RESERVE_GROWS`                          |
| How far around ships the belt is loaded                 | `LOADS_CELLS`, `KEEPS_CELLS`, `LOADED_WITHIN_M`                 |
| How fast the far rocks for radars are loaded            | `DISTANT_CELLS_PER_TICK`, `DISTANT_LASTS_TICKS`                 |

## Mining, trade and industry

| To change                                         | Edit                                                                       |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| How soon each material runs out                   | `RUNS_OUT` in `src/sim/minerals.ts`                                        |
| What the trade post pays and asks                 | `PAYS`, `ASKS`, `MARKUP`, `ORE_SHARE` in `src/sim/trade/market.ts`         |
| How much prices wander                            | `SWING`, `SWING_S` in there                                                |
| The credits a new player gets                     | `STARTS_WITH` in there                                                     |
| Where the trade post is                           | `NEAR` in `src/sim/trade/tradePost.ts`                                     |
| How fast a refinery works, and what it uses       | `kgPerS`, `workDrawW` in `refinery-1`                                      |
| How far a dock reaches, and how much it moves     | `reachM`, `kgPerS`, `maxFlowW` in `dock-small`, `dock-medium`              |
| How long uranium lasts                            | `coreKg` of a reactor, or `URANIUM_J_PER_KG` in `src/sim/systems/power.ts` |
| How strong sunlight is                            | `SUNLIGHT_W_PER_M2` in `src/sim/physics.ts`                                |
| How far a radar is heard, also when it broadcasts | `peakPowerW`, `apertureM2` of the radar, `sensitivityW` of the listener    |
| How fast lasers cut, and from how far             | `kgPerS`, `halfAtM`, `reachM`, `cutDrawW` in `mining-laser-…`              |
| How long a scan takes, and from how far           | `scanSeconds`, `reachM` in `spectrometer-1` and `-2`                       |
| How much a hold takes                             | `volumeM3` in `cargo-6` to `cargo-560`                                     |
| Weight and size of rounds, and how many to take   | `CARTRIDGES` in `src/sim/systems/cargo.ts`                                 |

## The belt of a battle: `src/sim/settings.ts`

| To change                                              | Edit                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------ |
| Size of the belt                                       | `belt.radiusM`, `belt.thicknessM`                                  |
| The circle drawn on the map                            | `battleRadiusM`                                                    |
| Distance between mountains                             | `belt.spacingM`                                                    |
| Size of mountains                                      | `belt.smallestRockM`, `belt.largestRockM` (from middle to surface) |
| Number of smaller rocks                                | `belt.boulders`, `belt.smallestBoulderM`                           |
| Size of the hill, points to win                        | `hill.radiusM`, `hill.pointsToWin`                                 |
| Distance between teams at the start                    | `startGapM`                                                        |
| Where your own ships start, and how far apart at least | `startWedgeDeg`, `startHeightM`, `startSeparationDeg`              |
| Ships on each side: at first, and the most             | `shipsPerTeam`, `mostShipsPerTeam`                                 |

## Guns: `src/sim/components/parts.ts`

| To make                           | Change                                                     | In part                           |
| --------------------------------- | ---------------------------------------------------------- | --------------------------------- |
| Fights happen further apart       | `muzzleVelocityMps` up. Dodging gets harder.               | any gun                           |
| Guns more accurate                | `spreadRad` down                                           | any gun                           |
| Aiming by turning the ship easier | `swingRad` up                                              | `autocannon-40`, `autocannon-100` |
| Railguns charge faster            | `roundsPerMinute` up. They then need more power.           | `railgun-30`, `railgun-60`        |
| Railguns take up less room        | `rails` down                                               | `railgun-30`, `railgun-60`        |
| Turrets turn faster               | `turnRadPerS` up                                           | `turret-40`, `turret-100`         |
| Kills quicker                     | `burstJ` or `roundsPerMinute` up                           | any gun                           |
| Shells go through thicker walls   | `penetrationMm` up. The burst inside is then stronger too. | any gun                           |
| The CIWS reach further            | `reachS` and `shellLastsS` up                              | `ciws-20`                         |
| Shooting harder to see            | `flashJ` down                                              | any gun                           |
| A lock more exact                 | `rangeErrorM`, `bearingErrorRad` down                      | `lock-radar-1` to `-3`            |
| A lock easier to notice           | `beamRad` up                                               | `lock-radar-1`                    |

## Heat and coolant: `src/sim/components/parts.ts`

| To make                               | Change                                                | In part                      |
| ------------------------------------- | ----------------------------------------------------- | ---------------------------- |
| The water last longer without cooling | `capacityKg` up                                       | `coolant-100`, `coolant-300` |
| Heat reach the water faster           | `coolantLinkWPerK` up. This is the exchange rate.     | any                          |
| Overheating come sooner               | `capacityJPerK` or `maxTempK` down                    | any                          |
| Heat leak into the hull faster        | `hullLinkWPerK` up                                    | any                          |
| Radiators stronger                    | `exposedAreaM2` up. It also makes them easier to see. | `radiator-64`                |

A regulator that shuts on LOW or HOT does so at `LOW_WATER` and `HOT_WATER_K`, in `src/sim/systems/coolant.ts`.

## Engines, sensors and the rest: `src/sim/components/parts.ts`

| To make                      | Change                                                           | In part                         |
| ---------------------------- | ---------------------------------------------------------------- | ------------------------------- |
| Ships accelerate harder      | `maxThrustN` up, or `massKg` of anything heavy down              | any thruster                    |
| Ships turn faster            | `torqueNm`, `maxTurnRadPerS`                                     | `gyro-200`, `gyro-600`          |
| Hydrolox last longer         | `exhaustVelocityMps` up, or `capacityKg` of tanks                | any thruster or tank            |
| Burning ships easier to see  | `plumeInfraredShare` up                                          | any thruster                    |
| Engines cool faster          | `emissivity` up or `capacityJPerK` down                          | any thruster                    |
| All heat easier to see       | `thresholdWPerM2` down                                           | `infrared-1`                    |
| Radar reach further          | `averagePowerW` up. Doubling the range takes 16 times the power. | `radar-x10`                     |
| Triangulation better         | `bearingErrorRad` down                                           | `passive-radar-1`, `infrared-1` |
| Radar use heat the ship more | `transmitDrawW` up                                               | `radar-x10`                     |
| A component tougher          | `toughnessJ` up. A 40 mm shell brings 2.3 million joules.        | any                             |

## Hulls and designs: `src/sim/ships/`

| To change                                     | Edit                                                     |
| --------------------------------------------- | -------------------------------------------------------- |
| How heavy hulls are                           | `FRAME_KG_PER_TILE`, `WALL_KG_PER_M2_MM` in `compile.ts` |
| How much damage a hull can take               | `FRAME_J_PER_TILE`, `WALL_J_PER_KG` in `compile.ts`      |
| How strong a ship's echo is                   | `FLAT_SHARE`, `ANY_SHARE` in `echo.ts`                   |
| The walls you can choose                      | `WALLS_MM` in `blueprint.ts`                             |
| How much room hardpoints take, outside and in | `HARDPOINTS` in `blueprint.ts`                           |
| The largest hull                              | `LARGEST_HULL`, `LARGEST_STATION` in `blueprint.ts`      |
| The coolant lines that a new ship starts with | `GROUPS` in `config.ts`                                  |

The brawler and the prospector are not in the code: they are in `public-ships/`. Change them in the editor, as [ship-editor.md](ship-editor.md#public-ships) explains.

## The shared belt and the sandbox

| To change                                                  | Edit                                                                    |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| How many ships and stations a player can have in the belt  | `SHIPS_PER_PLAYER`, `STATIONS_PER_PLAYER` in `src/server/sharedBelt.ts` |
| Where new players start, and with what                     | `STARTS_WITHIN_M`, `STARTS_AWAY_M`, `FIRST_SHIP` in there               |
| How long ships stay when their player leaves               | `STAYS_MS` in there, `FIGHT_LASTS_S` in `src/sim/weapons/fight.ts`      |
| How many ships and stations a side can have in the sandbox | `SHIPS_PER_TEAM`, `STATIONS_PER_TEAM` in `src/sim/sandbox.ts`           |
| How far away new ships and enemies appear                  | `BESIDE_M` and `AHEAD_M` in `src/sim/fleet.ts`                          |
| How often they are saved                                   | `SAVE_EVERY_MS` in `src/server/pace.ts`                                 |

## Other rules

| To change                                  | Edit                                                |
| ------------------------------------------ | --------------------------------------------------- |
| From which side engines can be seen        | `PLUME_HIDDEN_BEYOND` in `src/sim/systems/heat.ts`  |
| What losing a ship takes                   | `VITAL` in `src/sim/damage/integrity.ts`            |
| How often faults happen, and what they do  | `src/sim/components/faults.ts`                      |
| How hot before a component shuts down      | `TRIPS_AT` in `src/sim/systems/wear.ts`             |
| The autopilot's settings at the start      | `createShip` in `src/sim/ship.ts`                   |
| How sure a gun must be to fire             | `WORTH_FIRING` in `src/sim/weapons/guns.ts`         |
| How long a railgun waits for a better shot | `STILL_IMPROVES`, `GOOD_ENOUGH` in there            |
| How near a rock the waypoint is            | `CLEAR_M` in `src/sim/systems/steering.ts`          |
| What slag weighs and stops                 | `SLAG` in `src/sim/ships/blueprint.ts`              |
| How long a lock lasts without an echo      | `LOCK_LASTS_S` in `src/sim/computer/picture.ts`     |
| When a ship is lost, and when it is named  | `LOST_AFTER_S`, `NAMED_AFTER_S` in the same file    |
| How far away ships and rocks are seen      | `src/sim/sensors/sight.ts`                          |
| When a ship blends in with a rock          | `blendsWithRock` in `src/sim/sensors/radar.ts`      |
| How boldly the AI plays                    | the numbers at the top of `src/sim/ai/commander.ts` |
| How far away enemy shells are seen         | `SHELL_SEEN_WITHIN_M` in `src/net/snapshot.ts`      |
| How bright the sun and ship are            | the top of `src/client/flight/scene.ts`             |
| Which panels are open at the start         | `startingLayout` in `src/client/screens/layout.ts`  |
| How much ΔV the autopilot spends           | `SPENDS` in `src/sim/systems/steering.ts`           |
| How armour weakens a burst                 | `breakUp` in `src/sim/damage/hits.ts`               |
