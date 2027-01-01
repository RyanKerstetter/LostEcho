# Ships and components

A ship is a hull with components in it and on it. Nearly everything it can do comes from them. Without a working radar there are no echoes, and without a gyro there is no turning.

Ships are designed in the game: see [ship-editor.md](ship-editor.md). This page is about what they are made of.

## Four words

| Word          | Meaning                                   | Example                         | File                  |
| ------------- | ----------------------------------------- | ------------------------------- | --------------------- |
| **Kind**      | A type of component and what it does      | `thruster`                      | `components/kinds.ts` |
| **Part**      | One model of that kind, with its numbers  | `thruster-600`                  | `components/parts.ts` |
| **Slot**      | A part in its place in a finished design  | `thruster-1`                    | `ships/compile.ts`    |
| **Component** | What is in a slot, with its present state | Ship 3's thruster 1, 64% intact | `ship.ts`             |

All files are in `src/sim/`.

## The components

Sizes are in tiles: across × along × up. S, M and L are the hardpoints that a component needs. What is on a hardpoint also reaches [into the hull](ship-editor.md#hardpoints).

| Component                              | Size                                       | Job                                                                                           | If you lose it                                                 |
| -------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Hull                                   |                                            | Holds it together                                                                             | **The ship is lost**                                           |
| Reactor, 250 kW, 1, 6, 20 MW           | 2 × 2 × 2, 3 × 3 × 3, 5 × 5 × 5, 7 × 7 × 7 | Makes electricity out of uranium                                                              | **The ship is lost**, unless it has another                    |
| Solar panel, solar wing                | S, M, L                                    | Makes electricity out of sunlight. See [stations.md](stations.md#power-and-heat-for-all-that) | Less electricity                                               |
| Battery, 200 MJ, 800 MJ, 4 GJ          | 2 × 2 × 1, 2 × 4 × 2, 3 × 6 × 3            | Stores energy for peaks                                                                       | No reserve                                                     |
| Computer                               | 2 × 2 × 2                                  | Makes sense of the sensors. See [computer.md](computer.md)                                    | Its own sensors are useless. It still sees what the others see |
| Gyros, 200, 600, 5000 kNm              | 2 × 2 × 2, 3 × 3 × 3, 5 × 5 × 5            | Turn the ship                                                                                 | It can't turn, so it can't aim its autocannons                 |
| Coolant, 100 kg, 300 kg, 1.2 t, 4.5 t  | 1 × 2 × 2, 2 × 2 × 2, 3 × 3 × 3, 4 × 5 × 4 | Water and a pump                                                                              | What is on its lines heats up. The radar goes first            |
| Regulators                             | 1 × 1 × 1                                  | 4 valves, each for one coolant line                                                           | No water gets through those lines                              |
| Radiator, 64, 800, 2700 m²             | S, M, L                                    | Gets rid of heat                                                                              | The water heats up                                             |
| Tank, 2.4, 26, 66, 480 t               | 1 × 2 × 1, 2 × 4 × 2, 3 × 4 × 3, 5 × 8 × 5 | Holds hydrolox: liquid hydrogen and oxygen. One can feed several thrusters                    | What was in it is gone                                         |
| Cargo hold, 6, 30, 120, 560 m³         | 1 × 2 × 2, 2 × 4 × 2, 3 × 6 × 3, 5 × 8 × 5 | Holds ore and ammunition. See [mining.md](mining.md#cargo)                                    | What was in it is gone. Without any, the guns are silent       |
| Thruster, 150, 750, 3750 kN            | On the hull                                | Pushes                                                                                        | Less push                                                      |
| Radar, 4 types                         | 1 × 2 × 2 to 3 × 3 × 3                     | Finds things, and broadcasts. See [sensors.md](sensors.md)                                    | No echoes                                                      |
| Lock radar, 3 types                    | S, M, L                                    | Measures the target. See [sensors.md](sensors.md)                                             | No lock of its own. It can use another ship's                  |
| Passive radar, infrared, 2 types each  | 1 × 2 × 1, 2 × 2 × 2                       | Listen and look. See [sensors.md](sensors.md)                                                 | That sense is gone                                             |
| Spectrometer, 2 types                  | 1 × 2 × 1, 2 × 2 × 2                       | Finds out what asteroids are made of                                                          | No more scans                                                  |
| Mining laser, 60, 160, 600 kW          | S, M, L                                    | Cuts asteroids. See [mining.md](mining.md#mining-lasers)                                      | Less ore                                                       |
| Dock                                   | S, M                                       | A cable to another ship. See [stations.md](stations.md#docking)                               | It needs somebody else's                                       |
| Refinery, assembler                    | 6 × 8 × 5, 8 × 12 × 6                      | Industry. See [stations.md](stations.md#industry)                                             | One lane less                                                  |
| Autocannon, CIWS                       | S                                          | See [weapons.md](weapons.md)                                                                  | Less firepower                                                 |
| Turret, heavy autocannon, heavy turret | M, M, L                                    | See [weapons.md](weapons.md)                                                                  | Less firepower                                                 |
| Railgun, heavy railgun                 | M, L, and 5 or 9 tiles deep                | One very fast slug a minute, or every two. See [weapons.md](weapons.md#railguns)              | Less firepower. It blows up if it was charged                  |
| Armour                                 | 1 × 1 × 1                                  | Stops shells like a wall 300 mm thick                                                         | Shells get through to what is behind it                        |
| Slag armour                            | Drawn with the hull                        | Stops shells like a wall 500 mm thick. See [ship-editor.md](ship-editor.md#slag-armour)       | Shells get through to what is behind it                        |

**Bigger versions do more for each tile.** Four small holds take up as much room as one of 30 m³ and hold 24, and it is the same with tanks, reactors and thrusters. But one hit takes all of it. Two small reactors keep a ship going when one is lost.

Pick a component in the editor, or on the DAMAGE page, for all of its numbers: what it gives, what it uses, how far it reaches and how exact it is.

There is also a coolant tank of 40 kg, for ships that were saved before tanks had to be bigger. The editor doesn't offer it any more.

## The brawler

28 m long, and 127 tonnes with full tanks. Nobody is on board: a computer flies it. Its walls are thin, 30 mm at the front, 12 mm on the sides and 10 mm at the back, and stop nothing bigger than a CIWS round.

- **Inside**: a reactor, a computer, gyros, a battery, a radar, a passive radar, an infrared camera, four tanks of 26 t, and a hold of 6 m³ for its ammunition: 1200 autocannon rounds and 12,000 for the CIWS.
- **Coolant**: 100 kg for everything, and another 100 kg as a backup for the reactor and the radiators. Two blocks of regulators serve its eight coolant lines.
- **On hardpoints**: 2 autocannons, 2 CIWS, a lock radar and 2 radiators, all on size S.
- **At the back**: 4 thrusters of 750 kN, each with its own tank.

## The prospector

A miner, about as long and heavy as the brawler. Everybody starts with one in the belt.

- **For mining**: 2 small mining lasers, a spectrometer, and a hold of 120 m³.
- **To run them**: a reactor of 1 MW, the big gyros and 4 radiators.
- **To defend itself**: one CIWS and a lock radar. It has no autocannon, so it should rather run.
- **At the back**: the same engines and tanks as the brawler.

## The outpost

A station for everybody to use. See [stations.md](stations.md#your-own-station).

- **For work**: 2 refineries and two holds of 560 m³.
- **To run them**: a reactor of 6 MW, 2 solar wings, 2 coolant tanks of 1.2 t and 4 large radiators. That is enough for all its machines at once, for as long as you like.
- **For visitors**: 2 medium docks and a small one, a tank of 480 t, and a radar that can broadcast.

It has no guns and no gyros.

None of the three has a railgun. For that you need a hull of your own, with an M or L on the nose and enough depth behind it.

## Change a number

Edit the part in `parts.ts`. [tuning.md](tuning.md) lists the useful ones.

## Add a part

Copy a part in `parts.ts`, give it a new `id` and change its numbers. `goes` says where it can be put, and `tiles` how big it is. It then shows up in the ship editor. Never change an `id` later: saved ships know their parts by it.

## Add a ship

Design it in the game. To give it to every player, export it into `public-ships/`. See [ship-editor.md](ship-editor.md#public-ships).

Everything else follows from the design, and `compile.ts` works it out: weight, toughness, how fast it turns, its echo on radar, the 3D model, the damage plan, and what a shell hits.

## Add a kind

1. Add it to `Kinds` in `kinds.ts`: the numbers it needs, and what it remembers.
2. Add it to `BEHAVIOURS` in the same file: its starting state, and any special power use, heat or explosion.
3. Add a part.

It now uses power, makes heat, can be cooled and switched off, and takes damage without any more code. If it also does something new, write that as a system in `src/sim/systems/` and call it from `stepShip.ts`. If it goes on a hardpoint, give it a shape in `src/client/flight/looks.ts` as well.
