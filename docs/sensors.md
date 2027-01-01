# Sensors

There are four sensors for finding things. Two more pages belong to this one: the spectrometer, which looks at asteroids, is in [mining.md](mining.md#the-spectrometer), and broadcasts are in [stations.md](stations.md#broadcasts). All they do is measure. What the measurements mean is worked out by the ship's computer: see [computer.md](computer.md). What one ship finds is shared with the whole team at once.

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

**SIZE** leaves out asteroids that are less far across than you set. It goes by the echo for those that nobody has seen, so a ship that lies still and looks like a small rock is left out too. The rock you picked, the saved ones and the one you mine always stay.

**Pick a signal** to see what the radar measured, and how far off that may be:

| Line         | It says                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **POSITION** | How far off its place on the map may be, in the direction that is known least well                                                           |
| **SIZE**     | How far across it is if it is a rock, worked out from the echo. Ships have no such line, because their echo depends on the side that you see |
| **ECHO**     | How much it sends back. One look can be off by 70%, so the computer averages them: after a minute or two a rock's size is known to about 10% |
| **SPEED**    | How fast it moves                                                                                                                            |

The errors are typical ones: about two times out of three the truth is within them. They say nothing about whether something is a rock or a ship.

A name with a **?** is a ship that went out of sight. The mark stays where it was last noticed, and the circle around it grows with how far it could have gone.

## Radar or passive radar?

A radar is two things in one: a **transmitter**, which sends, and a **receiver**, which listens. A passive radar is only the receiver. So every radar can do what a passive radar does, and more:

|                                     | Radar, off | Radar, on | Passive radar |
| ----------------------------------- | ---------- | --------- | ------------- |
| Hears the radars of others          | Yes        | Yes       | Yes           |
| Hears broadcasts                    | Yes        | Yes       | Yes           |
| Finds rocks and silent ships itself | No         | Yes       | No            |
| Gives you away                      | No         | Yes       | No            |

A radar that is switched off on the ELECTRICAL page doesn't listen either. RADAR OFF on the RADAR page only stops it from sending.

Then why take a passive radar? It is smaller, hears more, and tells directions more exactly: a basic one has half the error of a STANDARD radar. A ship that only wants to hide and listen needs nothing else. If a ship has both, the better one listens. With two ships far apart, the directions cross where the enemy is.

## Active radar

The radar sends pulses and listens for the echo. The signal weakens on the way out and again on the way back, so a target twice as far away gives an echo 16 times weaker.

Someone listening only gets the outward trip, which is far stronger. That is why the enemy hears your radar long before it can find them.

| Target                 | Found at about |
| ---------------------- | -------------- |
| Brawler, nose on       | 77 km          |
| Brawler, from behind   | 125 km         |
| Brawler, from the side | 151 km         |
| A rock 20 m across     | 150 km         |

**Every ship has its own echo from each side**, and its shape decides it. A flat wall sends a lot back, and a slope very little. If the brawler had a flat nose instead of a pointed one, it would be found from ahead at 125 km. The editor shows the echo of your ship while you build it: see [ship-editor.md](ship-editor.md#radar-echo). An echo twice as strong is found 1.2 times as far away.

**A rock stays on the map once it has been found**, also while another one is in the way. It goes only when the radar has a clear view of the place and finds nothing there three times, or when you are far out of its reach.

- **Point your nose at a radar** to be hard to see. Echoes flicker, so a ship near the limit comes and goes.
- **Keep still.** Many rocks are as small as a ship. A ship that doesn't move, stays cold and keeps its radar off looks just like one of them.
- **Get in front of a rock, or beside it.** Your echo is then lost in that of the rock. This stops working when you move towards the radar or away from it at more than 25 m/s, and when the radar is near enough to make out the sharp edges of your ship: 2 km for the search radar, 3.3 km for the lock radar. Sixteen times the power would double that.

### How far rocks can be seen

A rock four times as far across is found twice as far away. So there is no edge: the further out you look, the fewer and the larger the rocks are. A STANDARD radar finds those of 100 m within 340 km, those of 1 km within 1070 km, and the very largest within 2200 km. After you switch it on, the far ones appear within some seconds, the nearest first.

Beyond 600 km a rock's place is only known to some kilometres at first, and two neighbours can be taken for each other. That looks as if something had moved sideways. So the computer only believes that something so roughly known moves if the pitch of its echo says so too.

### Four radars

The distances are for echoes of 1, 10 and 100 m². The brawler has 2.5 m² nose on and 37 m² from the side. A rock 100 m across has 940 m². The error is for 100 m², and larger for a weaker echo.

|             | Tiles     | 1 m²   | 10 m²  | 100 m² | Rock   | Error at 100 km | Good for                                               |
| ----------- | --------- | ------ | ------ | ------ | ------ | --------------- | ------------------------------------------------------ |
| SHORT RANGE | 1 × 2 × 2 | 36 km  | 65 km  | 115 km | 201 km | 610 m           | Small ships. It uses only 35 kW                        |
| STANDARD    | 2 × 2 × 2 | 61 km  | 109 km | 193 km | 339 km | 150 m           | Most ships. 130 kW                                     |
| PRECISE     | 2 × 3 × 2 | 60 km  | 107 km | 190 km | 333 km | 76 m            | Fighting. It looks every second, not every two. 150 kW |
| LONG RANGE  | 3 × 3 × 3 | 173 km | 307 km | 547 km | 958 km | 70 m            | Stations. It looks every 4 seconds, and uses 800 kW    |

The editor lists what each of them can do when you pick it: how far it sees, how large its errors are, how often it looks, and what it uses.

A radar can also [broadcast](stations.md#broadcasts) instead of searching. It has one transmitter and one antenna, and those send one signal at a time: either sharp pulses to all sides whose echoes it waits for, or a steady message.

**No radar can tell what a rock is made of.** That is what the [spectrometer](mining.md#the-spectrometer) is for.

## Lock radar

This one doesn't search. It stares at the target you picked, with a beam only 2.4 degrees wide, and measures it five times a second. After about 3 seconds it knows the target's position, speed and acceleration well enough to shoot by.

- **Only ships inside the beam notice it.** The target is warned, and learns the direction it comes from. Everyone else hears nothing.
- **It needs a hint.** Something else has to find the target first. Even a direction from the infrared camera will do: the beam then searches a little to each side.
- **One lock serves the whole team.** Every ship can shoot by it.
- It is lost 1.5 seconds after the last echo, for example when the target goes behind a rock.

There are three:

|            | Hardpoint | Follows 10 m² up to | Its error                              | Good for         |
| ---------- | --------- | ------------------- | -------------------------------------- | ---------------- |
| BASIC      | S         | 180 km              | 3 m, and 0.3 m more for each kilometre | Autocannons      |
| PRECISE    | M         | 415 km              | 2 m, and 0.15 m for each kilometre     | Railguns, nearby |
| LONG RANGE | L         | 1050 km             | 2 m, and 0.03 m for each kilometre     | Railguns         |

**The longer you hold the lock on a target that only drifts, the better you know its course**, because the errors average out. When it burns, that starts over.

You need a lock to know how an enemy moves. Guns can do without one when a target is near: see [weapons.md](weapons.md#nobody-pulls-a-trigger).

## Passive radar

It hears radars that have a clear line to it. It is always on.

|       | Tiles     | Hears a brawler's radar | Error of the direction |
| ----- | --------- | ----------------------- | ---------------------- |
| BASIC | 1 × 2 × 1 | 2200 km                 | 1.0 degrees            |
| ARRAY | 2 × 2 × 2 | 4900 km                 | 0.3 degrees            |

The stronger the radar, the further away it is heard. The brawler has a STANDARD one. The editor lists all four, and [stations.md](stations.md#broadcasts) has the same as a table: a broadcast carries just as far.

## Infrared

It sees heat. How far away a brawler can be seen by a BASIC camera:

| State                  | From the front | From the side | From behind |
| ---------------------- | -------------- | ------------- | ----------- |
| Idle                   | 9 km           | 9 km          | 9 km        |
| Idle with radiators in | 3 km           | 3 km          | 4 km        |
| Radar on for 2 minutes | 16 km          | 16 km         | 17 km       |
| Radar on for 5 minutes | 24 km          | 24 km         | 25 km       |
| One thruster burning   | 9 km           | 78 km         | 230 km      |
| Four thrusters burning | 9 km           | 156 km        | 470 km      |
| 1 minute after a burn  | 10 km          | 10 km         | 40 km       |
| Autocannons firing     | 38 km          | 38 km         | 38 km       |
| All guns firing        | 72 km          | 72 km         | 72 km       |

**Engines can only be seen from the side or from behind**, where you look at the exhaust or into the nozzles. From in front, the hull hides them. So a ship burning towards you is invisible until it is close, and one burning away is obvious. "The side" starts about 20 degrees ahead of straight across.

**Where the heat of an engine goes.** Nearly all of it leaves with the exhaust: 1,300 MW for one of the brawler's engines at full power. Only 0.6 MW, a two-thousandth, warms up the nozzle. It glows at up to 1,400 K and radiates nearly all of that away by itself. Only about 3% ends up in the coolant and the hull. The nozzle stays hot for a while after a burn, and can be seen from behind until it has cooled.

The LARGE camera sees everything 2.2 times as far. The editor lists how far each camera sees engines of each size, from behind and from the side, and 100 m² of radiators at three temperatures. A ship is as bright as all that it has on board together.

## Where the code is

| File in `src/sim/sensors/` | Job                                                        |
| -------------------------- | ---------------------------------------------------------- |
| `runSensors.ts`            | Decides who measures what. Only it knows what is out there |
| `radar.ts`                 | The radar equations, and blending in with a rock           |
| `receivers.ts`             | Which antenna on a ship listens best                       |
| `broadcast.ts`             | What a broadcasting radar says, and who hears it           |
| `sight.ts`                 | What can be seen by eye                                    |
| `readings.ts`              | The numbers that go to the computer                        |

Heat seen from outside is `infraredSignature` in `src/sim/systems/heat.ts`. The map is in `src/client/radar/`.

## Simplified on purpose

- The infrared camera is much weaker than a real one, which could see a warm ship thousands of kilometres away. Hiding would be impossible.
- From straight ahead, the hull hides the exhaust completely. In reality the gas spreads out in a vacuum, and some of its glow would show around the ship.
- The reach of the cameras counts everything warm together, as one brightness. A real camera would also tell hot things from warm ones by their colour.
- Signals travel instantly.
- Rocks are never seen in infrared, even though sunlight warms them.
