# How the game works

These pages explain each system: what it does, why it works that way, and where its code is.

| Page                                               | Read it to learn about                                                      |
| -------------------------------------------------- | --------------------------------------------------------------------------- |
| [architecture.md](architecture.md)                 | The three parts of the program, and the rules that keep multiplayer working |
| [flight.md](flight.md)                             | Thrusters, turning, and everything the autopilot can do                     |
| [sensors.md](sensors.md)                           | Radar, listening, infrared, the lock radar, and hiding                      |
| [computer.md](computer.md)                         | How the ship's computer turns measurements into ships and rocks             |
| [weapons.md](weapons.md)                           | How the guns aim and fire, and how to avoid being hit                       |
| [mining.md](mining.md)                             | The asteroid belt and its regions, scanning, mining, and the cargo hold     |
| [stations.md](stations.md)                         | Stations, docking, trade, broadcasts, refining, solar panels                |
| [ship-editor.md](ship-editor.md)                   | Designing ships, step by step, and adding ones that everybody can use       |
| [ships-and-components.md](ships-and-components.md) | What ships are made of, and how to add parts                                |
| [heat-power-damage.md](heat-power-damage.md)       | Coolant lines, electricity, and what a hit does                             |
| [hill-and-ai.md](hill-and-ai.md)                   | The hill, the score, and how the AI plays                                   |
| [screens-and-panels.md](screens-and-panels.md)     | The eight screens, their pages, colours, and how to add a page              |
| [multiplayer.md](multiplayer.md)                   | Accounts, the shared belt, the sandbox, what is saved, hosting              |
| [tuning.md](tuning.md)                             | Which number to change for which effect                                     |

## The idea in one minute

You design a ship, and fly it. A **server** runs the real world. It moves every ship 20 times a second and works out what each side's sensors would pick up. It sends each player only what their side knows. The **page** in the browser draws that, and sends back orders such as "thruster 2 on".

So the enemy's position isn't hidden on your screen. It was never sent.

## Folders

| Folder                | What is in it                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `src/sim/`            | The rules of the game. No browser, no network, so it can be tested on its own.                                        |
| `src/sim/components/` | Kinds of component, the parts and their numbers, faults                                                               |
| `src/sim/ships/`      | Ship designs: what is saved, what is allowed, and the finished ship that follows from it                              |
| `src/sim/systems/`    | What happens each tick: power, turning, thrust, heat, coolant, wear, autopilot, collisions, mining, docking, industry |
| `src/sim/sensors/`    | What radar, cameras and receivers measure                                                                             |
| `src/sim/computer/`   | What the ship's computer makes of those measurements                                                                  |
| `src/sim/weapons/`    | Aiming, guns and shells                                                                                               |
| `src/sim/trade/`      | Prices, credits, and the trade post                                                                                   |
| `src/sim/damage/`     | Hits and their results                                                                                                |
| `src/sim/ai/`         | The AI, which plays an empty seat in a battle                                                                         |
| `src/net/`            | The messages between page and server, and what each side is allowed to know                                           |
| `src/server/`         | The web server, accounts, saves, lobbies and the shared belt                                                          |
| `src/client/`         | The page: panels, map, 3D view                                                                                        |
| `src/client/editor/`  | The ship editor                                                                                                       |
| `public-ships/`       | Ships and stations that every player can use: the brawler, the prospector and the outpost                             |
| `data/`               | Accounts and saves. The server makes it, and it doesn't belong in Git                                                 |
| `tests/`              | Tests, in the same folders as the code they test                                                                      |

## Units and directions

Everything is in metres, seconds, kilograms, watts, joules and kelvin. Names end in the unit when it could be unclear, such as `massKg` or `rangeM`.

In the world, +x is east, +y is up and -z is north. Heading 000 is north and 090 is east. In a ship, the nose points along -z and right is +x.
