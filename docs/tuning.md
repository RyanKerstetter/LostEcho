# Tuning

Change a number, save, and start a new match. With `npm run dev` running, the server restarts by itself, which ends the current match.

Afterwards, run `npm test`. Some tests check the balance, such as "sees a burning ship from behind across the whole belt, but not one burning towards it". If one fails, decide whether the change or the test is right.

## The match: `src/sim/settings.ts`

| To change                                              | Edit                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------ |
| Size of the belt                                       | `belt.radiusM`, `belt.thicknessM`                                  |
| The circle drawn on the map                            | `battleRadiusM`                                                    |
| Distance between mountains                             | `belt.spacingM`                                                    |
| Size of mountains                                      | `belt.smallestRockM`, `belt.largestRockM` (from middle to surface) |
| Number of smaller rocks                                | `belt.boulders`, `belt.smallestBoulderM`                           |
| Size of the hill, points to win                        | `hill.radiusM`, `hill.pointsToWin`                                 |
| Distance between teams at the start                    | `startGapM`                                                        |
| Where your own ships start, and how far apart at least | `startWedgeDeg`, `startSeparationDeg`                              |
| Ships on each side                                     | `shipsPerTeam`                                                     |

## Guns: `src/sim/components/parts.ts`

| To make                           | Change                                       | In part                    |
| --------------------------------- | -------------------------------------------- | -------------------------- |
| Fights happen further apart       | `muzzleVelocityMps` up. Dodging gets harder. | `autocannon-40`            |
| Guns more accurate                | `spreadRad` down                             | `autocannon-40`, `ciws-20` |
| Aiming by turning the ship easier | `swingRad` up                                | `autocannon-40`            |
| Kills quicker                     | `burstJ` or `roundsPerMinute` up             | `autocannon-40`            |
| Turrets go through thin armour    | `penetrationMm` above 10                     | `ciws-20`                  |
| Turrets start firing further away | `reachS` and `shellLastsS` up                | `ciws-20`                  |
| Shooting harder to see            | `flashJ` down                                | `autocannon-40`, `ciws-20` |
| A lock more exact                 | `rangeErrorM`, `bearingErrorRad` down        | `lock-radar-1`             |
| A lock easier to notice           | `beamRad` up                                 | `lock-radar-1`             |

## Heat and coolant: `src/sim/components/parts.ts`

| To make                               | Change                                                | In part                     |
| ------------------------------------- | ----------------------------------------------------- | --------------------------- |
| The water last longer without cooling | `capacityKg` up                                       | `coolant-100`, `coolant-40` |
| Heat reach the water faster           | `coolantLinkWPerK` up. This is the exchange rate.     | any                         |
| Overheating come sooner               | `capacityJPerK` or `maxTempK` down                    | any                         |
| Heat leak into the hull faster        | `hullLinkWPerK` up                                    | any                         |
| Radiators stronger                    | `exposedAreaM2` up. It also makes them easier to see. | `radiator-64`               |

## Ships: `src/sim/components/parts.ts`

| To make                      | Change                                                           | In part                         |
| ---------------------------- | ---------------------------------------------------------------- | ------------------------------- |
| Ships accelerate harder      | `accelerationLimitG`, and `maxThrustN` if they run out of push   | `thruster-600`                  |
| Ships turn faster            | `torqueNm`, `maxTurnRadPerS`                                     | `gyro-200`                      |
| Burning ships easier to see  | `plumeInfraredShare` up                                          | `thruster-600`                  |
| Engines cool faster          | `emissivity` up or `capacityJPerK` down                          | `thruster-600`                  |
| All heat easier to see       | `thresholdWPerM2` down                                           | `infrared-1`                    |
| Radar reach further          | `averagePowerW` up. Doubling the range takes 16 times the power. | `radar-x10`                     |
| Triangulation better         | `bearingErrorRad` down                                           | `passive-radar-1`, `infrared-1` |
| Radar use heat the ship more | `transmitDrawW` up                                               | `radar-x10`                     |
| A component tougher          | `toughnessJ` up. A 40 mm shell brings 2.3 million joules.        | any                             |

Armour, radar size, slot positions and coolant pipes are in `src/sim/ships/brawler.ts`.

## Other rules

| To change                                 | Edit                                                |
| ----------------------------------------- | --------------------------------------------------- |
| From which side engines can be seen       | `PLUME_HIDDEN_BEYOND` in `src/sim/systems/heat.ts`  |
| What losing a ship takes                  | `VITAL` in `src/sim/damage/integrity.ts`            |
| How often faults happen, and what they do | `src/sim/components/faults.ts`                      |
| How hot before a component shuts down     | `TRIPS_AT` in `src/sim/systems/wear.ts`             |
| The autopilot's settings at the start     | `createShip` in `src/sim/ship.ts`                   |
| How sure a gun must be to fire            | `WORTH_FIRING` in `src/sim/weapons/guns.ts`         |
| How long a lock lasts without an echo     | `LOCK_LASTS_S` in `src/sim/computer/picture.ts`     |
| When a ship is lost, and when it is named | `LOST_AFTER_S`, `NAMED_AFTER_S` in the same file    |
| How far away ships and rocks are seen     | `src/sim/sensors/sight.ts`                          |
| When a ship blends in with a rock         | `blendsWithRock` in `src/sim/sensors/radar.ts`      |
| How boldly the AI plays                   | the numbers at the top of `src/sim/ai/commander.ts` |
| How far away enemy shells are seen        | `SHELL_SEEN_WITHIN_M` in `src/net/snapshot.ts`      |
| How bright the sun and ship are           | the top of `src/client/flight/scene.ts`             |
| Which panels are open at the start        | `STARTING_LAYOUT` in `src/client/screens/layout.ts` |
