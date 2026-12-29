# Weapons

A brawler has two kinds of gun. Both fire shells at 1.5 km/s, so a target 3 km away has 2 seconds to get out of the way.

|              | Autocannons                               | CIWS                                                   |
| ------------ | ----------------------------------------- | ------------------------------------------------------ |
| On a brawler | 2, fixed forward                          | 2 turrets, one above and one below                     |
| Aimed by     | Turning the ship                          | Themselves                                             |
| Speed        | 300 rounds a minute each                  | 4500                                                   |
| One shell    | 40 mm, 2.3 million joules                 | 20 mm, 0.1 million joules                              |
| Goes through | 90 mm of armour, so any side of a brawler | 6 mm, so no ship's armour                              |
| Good for     | Killing ships                             | Shooting off what sticks out: radiators, guns, sensors |
| Reaches      | 18 km. 5% hit at 10 km if it's steady     | 6 km                                                   |

Shells never run out.

## Nobody pulls a trigger

A gun fires by itself when all of this is true:

1. It is switched on. All guns are at the start of a match. GUNS and CIWS on the WEAPONS page switch them off and on.
2. The target is **locked**.
3. The gun points at the place where the shell will meet the target. The turrets turn there. The autocannons can only swing 2.5 degrees, so the nose has to be on the target.
4. It is near enough. RANGE on the WEAPONS page sets that for each kind of gun. On AUTO, a gun waits until the chance of a hit is at least 5%. With a distance, it fires from there on, whatever the chance.

**NOSE ON** does the flying part: it turns the ship to the aiming point, keeps it there, and switches the autocannons on if they were off. INTERCEPT and FLYBY do all of it, including getting there. See [flight.md](flight.md).

## The chance of a hit

It is shown next to the target, on the AUTOPILOT page and on the WEAPONS page. It is the chance that one round hits if the target goes on about as it does now, worked out from:

- how far the shells **scatter**: 1.2 m for each kilometre, and 3 m for the CIWS
- how exactly the **lock radar** knows the target's movement
- how long the shell is **on its way**, and how hard the target is burning
- how **big** the target looks from here

This is how many autocannon shells really hit a brawler, and how long it lasts under fire from both of them:

| Distance | Still, nose towards you | Still, from the side | Dodging, from the side |
| -------- | ----------------------- | -------------------- | ---------------------- |
| 1 km     | 97%, 1 second           | 98%, 1 second        | 56%, 1 second          |
| 2 km     | 63%, 2 seconds          | 77%, 2 seconds       | 11%, 6 seconds         |
| 4 km     | 21%, 7 seconds          | 46%, 4 seconds       | Hardly any             |
| 10 km    | 3%, 29 seconds          | 9%, 10 seconds       | None                   |

Against a target that dodges, the number on the screen is too hopeful from 2 km on, because nothing can predict a dodge.

## What your hits did

The FEEDBACK page shows a plan of the enemy ship with everything you broke, and a line for each hit. Hits by the CIWS are added together, and those that did nothing are left out. In the flight view, each hit is a small explosion where the shell struck, and a ship that dies blows up.

## Being shot at

You are told when a lock radar points at your ship, and where hits come from. Enemy shells show as red streaks within 5 km.

- **Dodge.** EVADE does it for you. It is the best defence by far.
- **Get behind a rock.** It stops shells and breaks the lock.
- **Stay cold and still.** Muzzle flash lights up your ship from every side, up to 88 km away.

Keep your own ships out of the way. Shells don't care whose ship they hit.

## Where the code is

| File                            | Job                                                               |
| ------------------------------- | ----------------------------------------------------------------- |
| `src/sim/weapons/ballistics.ts` | Where to aim, and the chance of a hit                             |
| `src/sim/weapons/guns.ts`       | Turns the guns and fires them                                     |
| `src/sim/weapons/shells.ts`     | Moves shells and finds what they hit                              |
| `src/sim/computer/lock.ts`      | Turns the lock radar's measurements into movement                 |
| `src/sim/damage/hits.ts`        | What a hit does. See [heat-power-damage.md](heat-power-damage.md) |
| `src/client/targeting.ts`       | The target as every panel shows it                                |

To add a gun, copy one in `src/sim/components/parts.ts`. A new kind of weapon, such as a missile, can use `applyHit` for its damage.

## Simplified on purpose

- Shells fly in straight lines. There is no air, and hardly any gravity.
- CIWS rounds are followed in groups of five, which saves a lot of work.
- A shell can't be shot down.
