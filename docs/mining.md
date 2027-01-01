# Asteroids, mining and cargo

This is how you find an asteroid, find out what is in it, cut it up and carry it away. What to do with the ore is in [stations.md](stations.md).

## A first trip

1. Press **BELT** on the start page. On your first visit you get a PROSPECTOR, about a kilometre from a rock.
2. On the **NAV** page, press NEAR and pick a rock. The list shows the class of each. Its range has to be under 5 km for the next step.
3. Press **SCAN** and wait 4 seconds. Now you see its weight, what it is made of, and what a tonne of it is worth.
4. If you like it, press **SAVE** to find it again later, or **SET WPT** and then **GO TO WPT** to fly there. The ship stops right beside it, where a small laser cuts at more than 90%.
5. On the **WEAPONS** page, press **LASERS**. The ship turns its nose to the nearest rock, the lasers start to cut, and the ore goes into your hold.
6. Watch the **CARGO** page fill up. Then fly to the TRADE POST and sell it.

## The belt

It has no end. It reaches from 15 km below its middle to 15 km above, and it is not the same everywhere: in the thick of it, the next rock is 8 to 16 km away, and in the open up to 300 km. The belt is thick for at least 150 km around the start.

At the start your map is empty. A rock shows up in two ways:

- **By eye.** The bigger it is, the further away you see it: 750 m for one 10 m across, 15 km for one 200 m across, 45 km for the largest. It then stays on your map for good.
- **By radar.** Your radar finds rocks more than 100 km away, but only as hollow dots. They become known rocks when you get near them. Radar tells you where a rock is, and never what it is made of.

On the map, rocks are drawn larger than they are, so that you can click them.

Sizes go from 4 m to 4 km across. Most are small: half of them are under 40 m, and seven out of ten under 100 m.

### No two areas are alike

Four things change from place to place, each by itself: how many asteroids there are, how big they are, which classes are common, and which second resource. **They change gradually, over 50 to 150 km, so no area has an edge.** One area just happens to have large asteroids, and another many small ones.

| Area                     | Half of them are over | The next one is |
| ------------------------ | --------------------- | --------------- |
| Quiet                    | 23 m across           | 16 km away      |
| Crowded, with small ones | 28 m across           | 7 km away       |
| Crowded, with large ones | 240 m across          | 9 km away       |

There are small ones everywhere, among the large ones too.

About a sixth of the space around the start is crowded. **Those are the best places for a miner or a station**: the next asteroid is close, it is often of the same class, and the ore is a little richer, by 5 to 10%. Large ones last for a very long time. Small ones run out sooner, but there are more of them.

To find such a place, look at how the dots of your radar are spread. None of them is within 20 km of the start, and they are at their fullest from 60 km on.

### Only what is near exists

The belt is cut into squares of 50 km. The server makes the ones within 700 km of each ship, and forgets them when every ship is more than 800 km away. The rocks in a square follow from the belt's seed and the place of the square, so they are the same every time. **Only what has been mined is saved.** That is why the belt can be endless.

## What asteroids are made of

**Every asteroid has two resources. The rest of it is rock.** Its class tells you the first one, and you know the class as soon as you have seen the rock by eye. For the second one, and how much there is of both, you have to scan it.

| Class           | Share | Always has        | And one of these                                 | A tonne of its ore brings             |
| --------------- | ----- | ----------------- | ------------------------------------------------ | ------------------------------------- |
| **C**, carbon   | 40%   | Carbon, 28 – 45%  | Ice, magnesium, iron, nickel, cobalt             | About 70 credits                      |
| **S**, silicon  | 30%   | Silicon, 32 – 50% | Magnesium, aluminum, iron, titanium              | About 75, up to 140 with titanium     |
| **I**, icy      | 18%   | Ice, 62 – 84%     | Carbon, silicon, magnesium                       | About 65, but it makes hydrolox       |
| **M**, metallic | 12%   | Iron, 56 – 76%    | Nickel, cobalt, tungsten, silver, gold, platinum | About 210, one in ten more than 1,000 |

The rock is worth something too, though not much: it sells as slag, for 30 credits a tonne. Ice is frozen water, which can be split into rocket propellant: see [stations.md](stations.md#industry).

There are 13 materials worth having. The class letters are those that astronomers use, except for the last one.

**Rich ones are rare.** An M-type with gold or platinum brings by far the most, up to 2,600 credits a tonne, but only one M-type in four has either of them. So it pays to scan many before you settle on one. The NAV page shows what is in each asteroid you have scanned, right in the list.

### Different regions

Which classes are common changes in two ways. In crowded places one class or another is usually ahead, and which one changes over about 100 km. Further out there are also regions about 700 km across. These begin 150 km from the start and count in full from 400 km. One may have three S-types out of four and hardly any ice, and another may be nearly half ice. If you find a good M-type, look around: it is probably not alone.

### They run out, but never shrink

Lasers only get at the surface, so an asteroid stays as large as it was. What changes is what comes off it: **the more is taken, the more of it is plain rock.** Every asteroid has a reserve, which grows with its size:

| Across | Reserve   |
| ------ | --------- |
| 10 m   | 130 t     |
| 50 m   | 1,100 t   |
| 200 m  | 6,500 t   |
| 2 km   | 129,000 t |

How much of a material is left in what comes off, compared with the start:

| Taken, compared with the reserve | Gold, platinum | Nickel | Iron | Ice  |
| -------------------------------- | -------------- | ------ | ---- | ---- |
| A tenth                          | 72%            | 93%    | 97%  | 100% |
| A quarter                        | 43%            | 81%    | 91%  | 100% |
| Half                             | 19%            | 61%    | 79%  | 98%  |
| All of it                        | 4%             | 32%    | 55%  | 92%  |
| Twice as much                    | 0%             | 7%     | 23%  | 72%  |

So take the first load from a rich asteroid, and don't stay for the last one. Ice lasts for a long time. What was mined is gone for everybody.

## The spectrometer

**This is what scans, and not the radar.** It looks at the sunlight that comes off one rock, with nothing in between: every material swallows other colours. Then you know what the rock is made of and what it weighs. While you stay near, the numbers keep up with what is mined.

A better radar finds rocks from further away, but you can't scan them from there. For that you need a better spectrometer.

|         | Basic     | Long range |
| ------- | --------- | ---------- |
| Reaches | 5 km      | 30 km      |
| Takes   | 4 seconds | 6 seconds  |
| Weight  | 0.2 t     | 0.9 t      |

## Navigation

The NAV page has three lists. **SAVED** has the rocks you marked. **NEAR** has the nearest ones you know, saved or not. **STATIONS** has every station you have heard of: see [stations.md](stations.md#broadcasts). Pick one for all there is to know about it. Clicking something on the radar map gives you the same.

| Key        | Does                                                       |
| ---------- | ---------------------------------------------------------- |
| SCAN       | Finds out what it is made of                               |
| SAVE       | Keeps it in the SAVED list. Press it again to take it out  |
| SET WPT    | Puts the waypoint right beside it, 120 m from the surface  |
| AIM LASERS | Points your lasers at this one, instead of the nearest     |
| GO TO WPT  | Flies there. [flight.md](flight.md#hydrolox) says how fast |

A rock's name, such as KD-412, never changes.

## Mining lasers

|                 | 60 kW          | 160 kW       | 600 kW       |
| --------------- | -------------- | ------------ | ------------ |
| Hardpoint       | S              | M            | L            |
| Cuts, up close  | 0.5 t a second | 2 t a second | 9 t a second |
| Half of that at | 500 m          | 700 m        | 950 m        |
| Reaches         | 1.5 km         | 1.8 km       | 2.4 km       |
| Weight          | 0.9 t          | 3.2 t        | 14 t         |

**The nearer, the better.** The beam spreads out on its way. Twice as far as the distance where it cuts half, it cuts a fifth. What counts is the distance to the surface.

**No lock is needed.** All a laser needs is a place to point at. Asteroids don't move, so knowing where one is is enough. LASERS starts on the nearest one in reach. A laser swings about 45 degrees to each side, so the nose needs to be only roughly on the rock. It cuts as long as it is on, near enough, cooled and fed with power, and there is room in the hold.

## Cargo

One hold takes everything: ore, refined metals, ice, uranium, and the ammunition your guns fire. The CARGO page shows how much space is used, what it all weighs, and a line for each thing in it. Hydrolox is the exception: it only goes in tanks.

- **Space is the limit, not weight.** The hold of the PROSPECTOR takes about 130 t of ice, or some 600 t of an asteroid that is mostly iron.
- **Weight slows you down.** Look at ΔV on the way, and leave enough to stop again.
- **Each asteroid's ore stays apart**, with its own percentages. That is what decides its price.
- **DUMP** throws a line away. Press it twice.
- A hold that is shot to pieces takes its share of the cargo with it.

| Hold   | Tiles     | For each tile |
| ------ | --------- | ------------- |
| 6 m³   | 1 × 2 × 2 | 1.5 m³        |
| 30 m³  | 2 × 4 × 2 | 1.9 m³        |
| 120 m³ | 3 × 6 × 3 | 2.2 m³        |
| 560 m³ | 5 × 8 × 5 | 2.8 m³        |

Ammunition is in [weapons.md](weapons.md#ammunition).

## Where the code is

| File                                   | Job                                                          |
| -------------------------------------- | ------------------------------------------------------------ |
| `src/sim/openBelt.ts`                  | Makes the belt and what each area is like, and loads squares |
| `src/sim/minerals.ts`                  | Classes, what is in them, and how it runs out                |
| `src/sim/sensors/spectrometer.ts`      | Scanning and weighing                                        |
| `src/sim/computer/solution.ts`         | Where to point at, for lasers and guns                       |
| `src/sim/systems/mining.ts`            | Aiming the lasers and cutting                                |
| `src/sim/systems/cargo.ts`             | Holds, ore and ammunition                                    |
| `src/sim/computer/chart.ts`            | The rocks that a player knows                                |
| `src/client/mining.ts`                 | What the page works out: what to mine, what it lacks         |
| `src/client/panels/nav.ts`, `cargo.ts` | The two pages                                                |

**Take care in `openBelt.ts` and `minerals.ts`.** A change to the numbers that place rocks moves every rock in belts that players already know. A change to what is in them gives those rocks something else, so what players have scanned and mined before has to change too: see `chartRock` and `renewOre` in `fleet.ts`.
