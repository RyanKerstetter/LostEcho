# Heat, power and damage

These three feed each other. A hit starts a coolant leak, the radar overheats, it shuts down, and you are blind. Nobody wrote that story: it follows from the rules below.

## Heat

1. Everything that uses electricity turns it into heat. The reactor makes over twice as much heat as electricity.
2. Each component gives its heat to the **water** that flows through it, at its own **exchange rate**: so many kilowatts for each kelvin it is hotter than the water.
3. The pump carries the water to the **radiators**, which take the heat out and send it into space as infrared. They glow all by themselves, so **radiators use no electricity**. Only the pumps do: 8 kW for the main one and 1 kW for the backup.
4. Whatever the water doesn't take leaks slowly into the **hull**. A warm hull can be seen from far away.

The water is also a heat battery. The main tank holds 100 kg, and each kilogram takes 4186 joules to warm by one kelvin. That buys you time when the radiators are folded in or shot off. At 600 K the water boils away, and then it is gone.

The COOLANT panel shows all of this: how much water is left, how hot it is, the heat going in and out, and for each component its temperature, its exchange rate, and how much it gives to the water and to the hull. The radiators have a table of their own under COOLING: IN is the heat they take from the water, and OUT is what they send into space.

## When cooling fails

A brawler has a main loop for everything, and a small backup loop. Only the reactor and the radiators can change over to the backup, which they do by themselves.

| What happened             | With the radar off                             | With the radar on                       |
| ------------------------- | ---------------------------------------------- | --------------------------------------- |
| Radiators folded in       | The water gets hot, but nothing overheats      | The water boils after 5 minutes         |
| Main coolant lost         | The infrared camera shuts down after 4 minutes | The radar shuts down after a minute     |
| Main and backup both lost | The reactor shuts down after 2 minutes         | The reactor shuts down after 25 seconds |

A component above its limit works worse the hotter it gets, and wears out. At 15% above its limit it shuts itself down. You can switch it on again, but it will do the same until it has cooled.

So when the coolant goes, open the ELECTRICAL panel and switch off what you can do without. A component that is off makes no heat and doesn't wear out. Switching it off also shuts the valves in its pipe, which **stops a leak** there.

## Being seen

Hiding your heat has a price. RADIATORS IN (in the coolant panel) makes an idle ship visible from 3 km instead of 9 km, but the heat stays inside. After 25 minutes it has reached the hull, and you are easier to see than before. [sensors.md](sensors.md) has a table of how far away you can be seen.

## Power

The reactor makes up to 250 kW, and the battery covers short peaks. When there isn't enough for everything, components are fed by priority, from the computer and the pumps down to the radar.

| Using                       | Power  |
| --------------------------- | ------ |
| Idle, all together          | 55 kW  |
| Of that, infrared camera    | 25 kW  |
| Lock radar on, on top of it | 50 kW  |
| Radar on, on top of it      | 130 kW |

The ELECTRICAL panel shows what each component uses and switches it on and off. Even the reactor can be switched off: an idle ship runs for an hour on its battery, and is then seen from only 2 km away.

## What a hit does

`applyHit` in `src/sim/damage/hits.ts` follows each hit through the ship:

1. **Outside.** Radiators and the edges of guns and the lock radar stick out, so anything can hit them.
2. **Armour.** A shallow hit bounces off. Otherwise the armour takes some or all of its energy. Hitting at an angle means more armour to get through.
3. **The path inside.** Whatever is on the line gets hit in order. Each component takes a share of the energy until none is left.
4. **Fragments.** Some of that energy flies into components nearby.
5. **Explosions.** A destroyed tank, battery, reactor or gun blows up, more strongly the fuller it is. That can set off its neighbours.

The ship is lost when its hull or its reactor is destroyed.

**Ships are fragile.** An autocannon shell goes in on any side and bursts inside, so nearly every hit breaks something that matters, and a few of them kill. The damage is done along the shell's own path, so where it strikes decides what breaks.

## Condition and faults

Integrity runs from 100% (new) to 0% (destroyed). Below 90%, a component works less and less well. **Nothing is ever repaired**, so every hit counts for the rest of the match.

A hit can also cause **faults**, each with its own effect:

| Component     | Faults                                                       |
| ------------- | ------------------------------------------------------------ |
| Coolant tank  | Water leak, pump damaged, short circuit                      |
| Thruster      | Valve stuck open or shut, nozzle cracked                     |
| Tank          | Leak, large leak                                             |
| Reactor       | Control rods jammed, coolant leak                            |
| Battery       | Cells burning, coolant leak, short circuit                   |
| Radiator      | Panel torn, coolant leak                                     |
| Radar         | Elements lost, coolant leak, short circuit                   |
| Lock radar    | The same, and misaligned: its aim is off                     |
| Passive radar | Elements lost, misaligned: directions are off, short circuit |
| Infrared      | Misaligned, short circuit                                    |
| Gyros         | Bearings damaged, coolant leak, short circuit                |
| Guns          | Feed jammed, coolant leak                                    |
| Computer      | Coolant leak, short circuit                                  |

The full list, with chances, is in `src/sim/components/faults.ts`. To add a fault, add an entry there.

## Trying it out

TEST HIT in the damage panel fires one shell from a random direction at your own ship. To remove the key, set `testHits` to `false` in `src/sim/settings.ts`.

## Where the code is

| File in `src/sim/`   | Job                                                   |
| -------------------- | ----------------------------------------------------- |
| `systems/heat.ts`    | Where heat comes from and goes to, and how it is seen |
| `systems/coolant.ts` | Which loop cools what, leaks, boiling                 |
| `systems/power.ts`   | Sharing out electricity                               |
| `systems/wear.ts`    | Overheating, shutting down, fires                     |
| `damage/`            | Hits, explosions, faults, losing a ship               |

How a ship's pipes are laid out is part of its design. See [ships-and-components.md](ships-and-components.md).
