# Weapons

There are seven guns. Five fire shells at 1.5 km/s, so a target 3 km away has 2 seconds to get out of the way. The other two are [railguns](#railguns).

|                    | Autocannon       | Heavy autocannon | Turret        | Heavy turret   | CIWS          |
| ------------------ | ---------------- | ---------------- | ------------- | -------------- | ------------- |
| Hardpoint          | S                | M                | M             | L              | S             |
| Aimed by           | Turning the ship | Turning the ship | Itself        | Itself         | Itself        |
| Shell              | 40 mm            | 100 mm           | 40 mm         | 100 mm         | 20 mm         |
| Force of one shell | 2.3 million J    | 10.8 million J   | 2.3 million J | 10.8 million J | 0.1 million J |
| Goes through       | 90 mm of wall    | 320 mm of wall   | 90 mm of wall | 320 mm of wall | 6 mm of wall  |
| Rounds a minute    | 100              | 15               | 300           | 30             | 4500          |
| Hits 1 in 10 from  | 20 km            | 20 km            | 12 km         | 12 km          | 3.5 km        |
| Reaches            | 22 km            | 22 km            | 18 km         | 18 km          | 6 km          |
| Weight             | 1.5 t            | 8 t              | 5 t           | 24 t           | 1.1 t         |

- **Autocannons and turrets** kill ships. An autocannon is bolted to the hull in line with the ship, which makes it much steadier than a turret, but slower: the 40 mm fires a third as fast, and the 100 mm half as fast.
- **The CIWS** gets through nothing but the thinnest walls. It shoots off what is outside: radiators, guns and lock radars.
- **Turrets and the CIWS** reach everything on their side of the ship, and 10 degrees beyond. What is on the other side of the hull they can't hit.

A brawler has two autocannons, and two CIWS, one above and one below. Its walls keep out a CIWS, but none of the others.

## Railguns

A railgun shoots a solid metal slug with electricity, ten times as fast as a shell. It can hit a ship 500 km away.

|                   | Railgun           | Heavy railgun       |
| ----------------- | ----------------- | ------------------- |
| Hardpoint         | M                 | L                   |
| Rails in the hull | 3 wide, 6 m deep  | 3 wide, 10.8 m deep |
| Slug              | 30 mm, 15 km/s    | 60 mm, 20 km/s      |
| Force of one      | 9 million J       | 50 million J        |
| Goes through      | 900 mm of wall    | 2000 mm of wall     |
| Charges for       | 60 s, with 300 kW | 120 s, with 850 kW  |
| Flies 500 km in   | 33 seconds        | 25 seconds          |
| Reaches           | 570 km            | 600 km              |
| Weight            | 9 t               | 38 t                |

- **Point the ship.** A railgun swings by just one degree. NOSE ON does it for you.
- **It charges after each shot**, and only while it gets the power it needs. When it is destroyed while charged, it blows up.
- **One hit** by the medium one destroys a light ship 4 times out of 10, and one by the heavy one 9 times out of 10. Two layers of [slag](ship-editor.md#slag-armour) stop the medium one.
- **It won't shoot through an asteroid on your map or close past your own ships.** The WEAPONS page then says BLOCKED.

### Hitting something 500 km away

The slug scatters by 4.5 m over that distance, and a ship is about 10 m wide. So even when you know exactly where the target will be, **the chance is about 40% at 500 km**. It is 75% at 250 km, and beyond 500 km it soon gets worse.

Knowing that is the hard part. An error of 0.1 m/s in the target's speed is 3 m by the time the slug arrives. There are two ways to know enough:

1. **Another ship of yours is near the target**, sees it or has it locked, and passes on what it measures. A small scout with its radar off will do.
2. **The LONG RANGE lock radar**, on an L hardpoint. It needs about 40 seconds of a steady lock to get to 34%, and 90 seconds to get to 43%. The other lock radars are for 100 to 250 km.

**It only works on a target that drifts.** Once the target burns, nobody can say where it will be half a minute later. The chance drops to nothing, and the railgun holds its fire. So fire at ships that don't know about you, and keep changing course when you think somebody is aiming at you. A lock radar warns its target. A scout that only looks doesn't.

On AUTO, a railgun waits until the chance is at least 20% and has stopped getting better: AIMING. With a RANGE set, 5% is enough.

## Ammunition

Guns are fed from the cargo hold, all from the same one. Without rounds of its calibre, or without a hold, a gun is silent: NO AMMO.

| Rounds      | A ship takes along for each gun | They last for               | Weight | Space  |
| ----------- | ------------------------------- | --------------------------- | ------ | ------ |
| 20 mm       | 6000                            | 80 seconds                  | 1.6 t  | 1.2 m³ |
| 40 mm       | 600                             | 6 minutes, or 2 in a turret | 1.5 t  | 1.2 m³ |
| 100 mm      | 60                              | 4 minutes, or 2 in a turret | 1.2 t  | 1.2 m³ |
| 30 mm slugs | 40                              | 40 minutes                  | 8 kg   |        |
| 60 mm slugs | 30                              | 1 hour                      | 18 kg  |        |

In the editor, CONFIG and START let you take more or fewer. The WEAPONS page shows how many are left. In developer mode, REFILL on the SHIPS page brings new ones. Elsewhere, buy them at the trade post or take them from your own station: see [stations.md](stations.md).

## Nobody pulls a trigger

A gun fires by itself when all of this is true:

1. It is switched on. GUNS on the WEAPONS page switches autocannons and turrets off and on, RAILGUN the railguns, and CIWS the CIWS. The ship's configuration says how they start: on, unless you change that.
2. It has a **solution**: the ship's computer knows where the target is and how it moves, well enough to aim. A lock gives the best one. Without a lock, it makes do with what its radar found, or with what it can see from close by.
3. The gun points at the place where the shell will meet the target. Turrets and the CIWS turn there. Autocannons can only swing 2.5 degrees, so the nose has to be on the target.
4. There is **ammunition** for it.
5. It is near enough. RANGE on the WEAPONS page sets that for each kind of gun. On AUTO, a gun waits until the chance of a hit is at least 5%. With a distance, it fires from there on, whatever the chance. Railguns are more careful: see [above](#hitting-something-500-km-away).

**NOSE ON** does the flying part: it turns the ship to the aiming point, keeps it there, and switches the autocannons on if they were off. INTERCEPT and FLYBY do all of it, including getting there. See [flight.md](flight.md).

## The chance of a hit

It is shown next to the target, on the AUTOPILOT page and on the WEAPONS page. It is the chance that one round hits, worked out from:

- how far the shells **scatter**: 0.5 m for each kilometre from an autocannon, 0.9 m from a turret, and 3 m from the CIWS
- how exactly the computer knows the target's movement, which is what a **lock** is for
- how likely it is that the target **drifts, burns or turns**: see [computer.md](computer.md#following-a-target-that-burns-now-and-then)
- how long the shell is **on its way**
- how **big** the target looks from here

While the target only drifts, the computer gets surer of its course by the second. That is why the chance goes up while you wait. Once it burns, the chance drops within a second or so, and climbs again when it stops.

This is how many shells really hit a brawler that has been locked for a while, and how long it lasts under fire from two guns:

| Autocannon | Still, nose towards you | Still, from the side | Dodging, from the side |
| ---------- | ----------------------- | -------------------- | ---------------------- |
| 1 km       | All, 3 seconds          | All, 1 second        | 77%, 1 second          |
| 2 km       | All, 4 seconds          | All, 2 seconds       | 40%, 2 seconds         |
| 4 km       | 80%, 6 seconds          | 85%, 4 seconds       | 7%, over 90 seconds    |
| 10 km      | 19%, 17 seconds         | 42%, 11 seconds      | None                   |
| 20 km      | 6%, 69 seconds          | 18%, 23 seconds      | None                   |

| 40 mm turret | Still, nose towards you | Still, from the side | Dodging, from the side |
| ------------ | ----------------------- | -------------------- | ---------------------- |
| 1 km         | All, 2 seconds          | All, 1 second        | 70%, 1 second          |
| 2 km         | 86%, 2 seconds          | 91%, 2 seconds       | 33%, 2 seconds         |
| 4 km         | 40%, 4 seconds          | 60%, 3 seconds       | 5%, 9 seconds          |
| 12 km        | 6%, 35 seconds          | 18%, 11 seconds      | None                   |

**Without a lock**, a gun goes by what the crew sees, up to about 5 km, and further out by the last sweep of the radar:

| Autocannon, nose towards you | With a lock | Without |
| ---------------------------- | ----------- | ------- |
| 2 km                         | 84%         | 80%     |
| 4 km                         | 68%         | 63%     |
| 5 km                         | 59%         | 54%     |
| 8 km                         | 31%         | None    |

So up close it hardly matters, and it warns nobody. Further out you need the lock.

**How true the number is.** In recorded battles against the AI, "16%" was really 16%, "36%" was 33%, and "66%" was 65%. The computer also remembers for about 20 seconds how often the target started and stopped its engines, and expects that to go on. Only against a ship that switches them every few seconds is the number still too hopeful: at 4 km it says 32%, and 7% hit.

## What your hits did

The FEEDBACK page shows a plan of the enemy ship with everything you broke, and a line for each hit. Hits by the CIWS are added together, and those that did nothing are left out. In the flight view, each hit is a small explosion where the shell struck, and a ship that dies blows up.

## Being shot at

You are told when a lock radar points at your ship, and where hits come from. Enemy shells show as red streaks within 5 km.

- **Dodge.** EVADE does it for you. It is the best defence by far, and beyond 5 km hardly anything hits a ship that keeps doing it.
- **Get behind a rock.** It stops shells, and nobody has a solution for what they can't see.
- **Stay cold and still.** Muzzle flash lights up your ship from every side, up to 72 km away.

Keep your own ships out of the way. Shells don't care whose ship they hit.

## Where the code is

| File                            | Job                                                               |
| ------------------------------- | ----------------------------------------------------------------- |
| `src/sim/weapons/ballistics.ts` | Where to aim, and the chance of a hit                             |
| `src/sim/weapons/guns.ts`       | Turns the guns and fires them                                     |
| `src/sim/weapons/shells.ts`     | Moves shells and finds what they hit                              |
| `src/sim/computer/solution.ts`  | Where a target is and how it moves: all that guns and lasers need |
| `src/sim/computer/lock.ts`      | Turns the lock radar's measurements into movement                 |
| `src/sim/damage/hits.ts`        | What a hit does. See [heat-power-damage.md](heat-power-damage.md) |
| `src/client/targeting.ts`       | The target as every panel shows it                                |

To add a gun, copy one in `src/sim/components/parts.ts`. It is then in the ship editor. A new kind of weapon, such as a missile, can use `applyHit` for its damage.

## Simplified on purpose

- Shells fly in straight lines. There is no air, and hardly any gravity.
- CIWS rounds are followed in groups of five, which saves a lot of work.
- A shell can't be shot down.
