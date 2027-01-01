# Heat, power and damage

These three feed each other. A hit starts a coolant leak, the radar overheats, it shuts down, and you are blind. Nobody wrote that story: it follows from the rules below.

## Heat

1. Everything that uses electricity turns it into heat. The reactor makes over twice as much heat as electricity.
2. Each component gives its heat to the **water** that flows through it, at its own **exchange rate**: so many kilowatts for each kelvin it is hotter than the water.
3. A pump carries the water to the **radiators**, which take the heat out and send it into space as infrared. They glow all by themselves, so **radiators use no electricity**. Only the pumps do: from 8 kW for a tank of 100 kg up to 80 kW for one of 4.5 t.
4. Whatever the water doesn't take leaks slowly into the **hull**. A warm hull can be seen from far away.

The water is also a heat battery. Each kilogram takes 4186 joules to warm by one kelvin. That buys you time when the radiators are folded in or shot off. At 600 K the water boils away, and then it is gone.

## Coolant lines

Water runs in **lines**, each from a tank to some components and back. Who is on which line is part of the ship's configuration. See [ship-editor.md](ship-editor.md#coolant).

- **A component uses the first of its lines that works.** The others are its backups, and it changes over by itself.
- **A regulator can shut a line.** The COOLANT page has a key for each: OPEN, SHUT, or TRIPPED if it shut by itself.
- **A leak belongs to one line, but drains the whole tank.** At 0.3 kg a second, 100 kg are gone after five and a half minutes, and with them the cooling of every line on that tank. From half empty on, the pump gets weaker. Shut the leaking line, and only what is on that line goes without.
- **Regulators can do that alone**: on a leak, when the tank is half empty, or when the water is about to boil. If you open one again, it takes that as your wish and stays open.
- **Regulators can be hit too.** If their valves are stuck, they stay as they are. If the block is destroyed, nothing gets through its lines.

The brawler has six lines on its main tank: REACTOR, RADIATOR 1, RADIATOR 2, SENSORS, WEAPONS and SYSTEMS. Its backup tank has two more, for the reactor and the radiators. All of them shut on a leak.

The COOLANT page shows how much water is left, how hot it is, and the heat going in and out. Below that is a row for each component: the line it is using, its temperature and limit, and how much heat it gives to the water and to the hull. Radiators have a table of their own under COOLING: IN is the heat they take from the water, and OUT is what they send into space.

## When cooling fails

This is what happens to a brawler:

| What happened             | With the radar off                             | With the radar on                       |
| ------------------------- | ---------------------------------------------- | --------------------------------------- |
| Radiators folded in       | The water gets hot, but nothing overheats      | The water boils after 5 minutes         |
| Main coolant lost         | The infrared camera shuts down after 4 minutes | The radar shuts down after a minute     |
| Main and backup both lost | The reactor shuts down after 2 minutes         | The reactor shuts down after 25 seconds |

A component above its limit works worse the hotter it gets, and wears out. At 15% above its limit it shuts itself down. You can switch it on again, but it will do the same until it has cooled.

So when the coolant goes, open the ELECTRICAL page and switch off what you can do without. A component that is off makes no heat and doesn't wear out. That doesn't stop a leak, though: only the regulator does.

## Being seen

Hiding your heat has a price. RADIATORS IN, on the COOLANT page, makes an idle ship visible from 3 km instead of 9 km, but the heat stays inside. After 25 minutes it has reached the hull, and you are easier to see than before. Folded radiators are also harder to hit: they lie in a stack against the hull, a tenth as tall. Radar never sees them, in or out. [sensors.md](sensors.md) has a table of how far away you can be seen.

## Power

Reactors make from 250 kW to 20 MW and slowly use up their uranium, solar panels give a little for nothing, and batteries cover short peaks. [stations.md](stations.md#power-and-heat-for-all-that) lists them. A ship that is docked can also get some from the other one. When there isn't enough for everything, components are fed in the order that the ship's configuration gives. On the brawler, that goes from the computer and the pumps down to the radar.

| Brawler                     | Power  |
| --------------------------- | ------ |
| Idle, all together          | 55 kW  |
| Of that, infrared camera    | 25 kW  |
| Lock radar on, on top of it | 50 kW  |
| Radar on, on top of it      | 130 kW |

A railgun takes far more: 300 kW for a minute after each shot, or 850 kW for two minutes for the heavy one. If the reactor can't give that, it waits.

The ELECTRICAL page shows what each component uses and switches it on and off. Even the reactor can be switched off: an idle brawler runs for an hour on its battery, and is then seen from only 2 km away.

## What a hit does

A shell carries two things. Its **force** drills through walls, and its **explosive** goes off inside. Armour works against both.

`applyHit` in `src/sim/damage/hits.ts` follows each hit through the ship:

1. **Outside.** Whatever is on a hardpoint has no armour, so anything can hit it.
2. **Walls.** Every tile can have its own thickness. A shallow hit bounces off. Otherwise the wall takes some or all of the energy. Hitting at an angle means more wall to get through.
3. **The path inside.** Whatever is on the line gets hit in order. Each component takes a share of the energy until none is left. An ARMOUR block works like a wall.
4. **Fragments.** Some of that energy flies into components nearby.
5. **The burst.** Shells of 40 and 100 mm go off 1.5 m behind the first thing they touch, and hurt everything within 4.5 m. Armour that doesn't stop a shell still breaks it up, so its burst is weaker: a wall half as thick as the shell can get through takes half of the burst. Walls also keep a burst in, or out. An ARMOUR block shields what is behind it.
6. **Explosions.** A destroyed tank, battery, reactor or gun blows up. A tank does so harder the more hydrolox is in it, a battery the fuller it is, and a railgun if it is charged. That can set off their neighbours.

The ship is lost when its hull or its last reactor is destroyed.

### How much armour helps

This is how many hits it takes to destroy a ship like the brawler, half of the time, with every wall this thick:

| All walls | 20 mm rounds | 40 mm shells | 100 mm shells |
| --------- | ------------ | ------------ | ------------- |
| 1 mm      | 17           | 3            |               |
| 12 mm     | No effect    | 5            | 2             |
| 30 mm     | No effect    | 9            |               |
| 50 mm     | No effect    | 19           | 3             |
| 80 mm     | No effect    | 81           | 4             |
| 120 mm    | No effect    | 188          | 6             |
| 200 mm    | No effect    | 319          | 15            |
| 300 mm    | No effect    | Over 400     | 71            |
| 500 mm    | No effect    | Over 400     | 208           |

- **Armour pays off once it is about half as thick as the shell can get through**: from 50 mm on against 40 mm shells, and from 200 mm on against 100 mm shells. Less than that hardly helps.
- **Even shells that are stopped do some harm.** They dent the hull, and shoot off what is outside: radiators, guns, sensors. No armour covers those.
- **The hull is the weak spot.** Every hit takes something from it, wherever it strikes, and when it is at 0% the ship breaks apart. Thicker walls also make it tougher.
- **Protect the reactor.** If the last one goes, so does the ship. ARMOUR blocks around it are lighter than thick walls everywhere.
- **[Slag](ship-editor.md#slag-armour) is for the worst hits.** One layer outside the hull stops every shell in this table, and two stop the slug of a medium railgun.

**The brawler is fragile.** Its walls are 10 to 30 mm, so an autocannon shell goes in on any side. The damage is done along the shell's own path, so where it strikes decides what breaks.

## Condition and faults

Integrity runs from 100% (new) to 0% (destroyed). Below 90%, a component works less and less well. **Nothing is ever repaired**, so every hit counts for as long as you keep the ship.

A hit can also cause **faults**, each with its own effect:

| Component                  | Faults                                                       |
| -------------------------- | ------------------------------------------------------------ |
| Coolant tank               | Water leak, pump damaged, short circuit                      |
| Regulators                 | Valves stuck                                                 |
| Thruster                   | Valve stuck open or shut, nozzle cracked                     |
| Tank                       | Leak, large leak                                             |
| Reactor                    | Control rods jammed, coolant leak                            |
| Battery                    | Cells burning, coolant leak, short circuit                   |
| Radiator                   | Panel torn, coolant leak                                     |
| Radar                      | Elements lost, coolant leak, short circuit                   |
| Lock radar                 | The same, and misaligned: its aim is off                     |
| Passive radar              | Elements lost, misaligned: directions are off, short circuit |
| Infrared                   | Misaligned, short circuit                                    |
| Gyros                      | Bearings damaged, coolant leak, short circuit                |
| Guns                       | Feed jammed, coolant leak                                    |
| Mining laser, spectrometer | Coolant leak, short circuit                                  |
| Computer                   | Coolant leak, short circuit                                  |

The full list, with chances, is in `src/sim/components/faults.ts`. To add a fault, add an entry there.

## Trying it out

TEST HIT on the DAMAGE page fires one shell from a random direction at your own ship. To remove the key, set `testHits` to `false` in `src/sim/settings.ts`.

## Where the code is

| File in `src/sim/`   | Job                                                   |
| -------------------- | ----------------------------------------------------- |
| `systems/heat.ts`    | Where heat comes from and goes to, and how it is seen |
| `systems/coolant.ts` | Lines, regulators, leaks, boiling                     |
| `systems/power.ts`   | Sharing out electricity                               |
| `systems/wear.ts`    | Overheating, shutting down, fires                     |
| `damage/`            | Hits, explosions, faults, losing a ship               |

The components themselves are in [ships-and-components.md](ships-and-components.md).
