# Sensors

Every ship has four sensors. All they do is measure. What the measurements mean is worked out by the ship's computer: see [computer.md](computer.md). What one ship finds is shared with the whole team at once.

| Sensor        | Finds                   | Gives                       | Does the enemy notice?         |
| ------------- | ----------------------- | --------------------------- | ------------------------------ |
| Active radar  | Anything solid          | Position and speed          | Yes, from anywhere in sight    |
| Lock radar    | The one target you pick | Exact position and movement | Only the ships inside its beam |
| Passive radar | Ships using their radar | Direction only              | No                             |
| Infrared      | Warm things             | Direction only              | No                             |

**Rocks block all four.** That is what makes hiding possible. Within 5 km, a ship can also simply be seen.

## What the map shows

| Key        | It shows                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| **ECHO**   | What your own radar bounced off. You know where it is and how fast it comes nearer or goes away.        |
| **SIGNAL** | Somebody else's radar, which you heard. It must be a ship, but one ship alone only knows the direction. |
| **HEAT**   | What your infrared cameras see: engines, gunfire or a warm hull. Direction only.                        |
| **ROCK**   | Filled circles are rocks a ship has seen by eye. Hollow ones are echoes that are probably rocks.        |

A name with a **?** is a ship that went out of sight. The mark stays where it was last noticed, and the circle around it grows with how far it could have gone.

## Active radar

The radar sends pulses and listens for the echo. The signal weakens on the way out and again on the way back, so a target twice as far away gives an echo 16 times weaker.

Someone listening only gets the outward trip, which is far stronger. That is why the enemy hears your radar long before it can find them.

| Target                 | Found at about |
| ---------------------- | -------------- |
| Brawler, nose on       | 77 km          |
| Brawler, from behind   | 129 km         |
| Brawler, from the side | 170 km         |
| Most rocks             | The whole belt |

- **Point your nose at a radar** to be hard to see. Echoes flicker, so a ship near the limit comes and goes.
- **Keep still.** Many rocks are as small as a ship. A ship that doesn't move, stays cold and keeps its radar off looks just like one of them.
- **Get in front of a rock, or beside it.** Your echo is then lost in that of the rock. This stops working when you move towards the radar or away from it at more than 25 m/s, and when the radar is near enough to make out the sharp edges of your ship: 2 km for the search radar, 3.3 km for the lock radar. Sixteen times the power would double that.

## Lock radar

This one doesn't search. It stares at the target you picked, with a beam only 2.4 degrees wide, and measures it five times a second. After about 3 seconds it knows the target's position, speed and acceleration well enough to shoot by.

- **Only ships inside the beam notice it.** The target is warned, and learns the direction it comes from. Everyone else hears nothing.
- **It needs a hint.** Something else has to find the target first. Even a direction from the infrared camera will do: the beam then searches a little to each side.
- **One lock serves the whole team.** Every ship can shoot by it.
- It is lost 1.5 seconds after the last echo, for example when the target goes behind a rock.

The measurements have small errors: 3 m, and another 0.3 m for each kilometre.

## Passive radar

It hears every radar sweep that has a clear line to it, from anywhere in the belt. It is always on.

## Infrared

It sees heat. How far away a brawler can be seen:

| State                  | From the front | From the side | From behind |
| ---------------------- | -------------- | ------------- | ----------- |
| Idle                   | 9 km           | 9 km          | 9 km        |
| Idle with radiators in | 3 km           | 3 km          | 4 km        |
| Radar on for 2 minutes | 17 km          | 17 km         | 17 km       |
| Radar on for 5 minutes | 25 km          | 25 km         | 25 km       |
| One thruster burning   | 9 km           | 70 km         | 208 km      |
| Four thrusters burning | 9 km           | 138 km        | 415 km      |
| 1 minute after a burn  | 10 km          | 10 km         | 36 km       |
| Autocannons firing     | 64 km          | 64 km         | 64 km       |
| All guns firing        | 88 km          | 88 km         | 88 km       |

**Engines can only be seen from the side or from behind**, where you look at the exhaust or into the nozzles. From in front, the hull hides them. So a ship burning towards you is invisible until it is close, and one burning away is obvious. "The side" starts about 20 degrees ahead of straight across.

## Where the code is

| File in `src/sim/sensors/` | Job                                                        |
| -------------------------- | ---------------------------------------------------------- |
| `runSensors.ts`            | Decides who measures what. Only it knows what is out there |
| `radar.ts`                 | The radar equations, and blending in with a rock           |
| `sight.ts`                 | What can be seen by eye                                    |
| `readings.ts`              | The numbers that go to the computer                        |

Heat seen from outside is `infraredSignature` in `src/sim/systems/heat.ts`. The map is in `src/client/radar/`.

## Simplified on purpose

- The infrared camera is much weaker than a real one, which could see a warm ship across the whole belt. Hiding would be impossible.
- Signals travel instantly.
- Rocks are never seen in infrared, even though sunlight warms them.
