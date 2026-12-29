# Ships and components

A ship is a list of components. Nearly everything it can do comes from them. Without a working radar there are no echoes, and without a gyro there is no turning.

## Four words

| Word          | Meaning                                  | Example                         | File                  |
| ------------- | ---------------------------------------- | ------------------------------- | --------------------- |
| **Kind**      | A type of component and what it does     | `thruster`                      | `components/kinds.ts` |
| **Part**      | One model of that kind, with its numbers | `thruster-600`                  | `components/parts.ts` |
| **Slot**      | A place in a ship where a part is fitted | `thruster-1`                    | `ships/brawler.ts`    |
| **Component** | A part in a slot, with its present state | Ship 3's thruster 1, 64% intact | made by `ship.ts`     |

All files are in `src/sim/`.

## The brawler

28 m long and 120 tonnes. Nobody is on board: a computer flies it. Armour is thin, 30 mm at the front, 12 mm on the sides and 10 mm at the back, and stops nothing bigger than a CIWS round.

| Component               | Job                                                        | If you lose it                                                 |
| ----------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- |
| Hull                    | Holds it together                                          | **The ship is lost**                                           |
| Computer                | Makes sense of the sensors. See [computer.md](computer.md) | Its own sensors are useless. It still sees what the others see |
| Reactor                 | Makes 250 kW                                               | **The ship is lost**                                           |
| Main coolant            | 100 kg of water and a pump, for everything                 | Components heat up. The radar goes first                       |
| Backup coolant          | 40 kg, for the reactor and the radiators only              | Nothing, while the main one works                              |
| 2 radiators             | Get rid of heat                                            | The water heats up                                             |
| Battery                 | Stores energy for peaks                                    | No reserve                                                     |
| Gyros                   | Turn the ship                                              | It can't turn, so it can't aim its autocannons                 |
| Radar                   | Finds things. See [sensors.md](sensors.md)                 | No echoes                                                      |
| Lock radar              | Measures the target. See [sensors.md](sensors.md)          | No lock of its own. It can use another ship's                  |
| Passive radar, infrared | Listen and look. See [sensors.md](sensors.md)              | That sense is gone                                             |
| 2 autocannons, 2 CIWS   | See [weapons.md](weapons.md)                               | Less firepower                                                 |
| 4 tanks                 | Feed one thruster each                                     | That thruster stops                                            |
| 4 thrusters             | 0.5 g each                                                 | Less push                                                      |

## Change a number

Edit the part in `parts.ts`. [tuning.md](tuning.md) lists the useful ones.

## Add a part

Copy a part in `parts.ts`, give it a new `id` and change its numbers. Then use that `id` as `part` in a ship's slot.

## Lay the coolant pipes

Every slot in a design can say which coolant tanks it is piped to:

```ts
{ id: 'reactor', part: 'reactor-250', coolant: ['coolant-1', 'coolant-2'], ... }
```

It uses the first tank on its list that pumps well enough. The others are its backups, and it changes over by itself. A ship can have as many tanks as you like, each with its own list of customers:

- **Cool something**: give its slot a `coolant` list.
- **Give it a backup**: add another tank to the list.
- **Get rid of a loop's heat**: pipe a radiator to it. A radiator with two tanks on its list serves whichever is working.
- **Use water as nothing but a heat battery**: leave the radiators off a tank's loop. It soaks up heat until it boils.

The coolant panel draws a card for each tank and a line for each customer, whatever the design looks like.

## Add a ship

1. Copy `ships/brawler.ts` and change the slots. Positions are in metres from the middle of the ship, and the nose points along -z. For a gun, `facing` is the way it points at rest.
2. Add it to `DESIGNS` in `ships/designs.ts`.
3. Choose it in `createWorld` in `world.ts`.

A design is plain data, so a ship designer can later produce the same thing. The 3D model, the damage plan and the hit tests are all made from the slots.

## Add a kind

1. Add it to `Kinds` in `kinds.ts`: the numbers it needs, and what it remembers.
2. Add it to `BEHAVIOURS` in the same file: its starting state, and any special power use, heat or explosion.
3. Add a part and a slot.

It now uses power, makes heat, can be cooled and switched off, and takes damage without any more code. If it also does something new, write that as a system in `src/sim/systems/` and call it from `stepShip.ts`. Give it a shape in `src/client/flight/shipModel.ts` as well.
