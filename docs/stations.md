# Stations, docking and trade

A station is built like a ship, but it stays where it is. Ships tie up to it with a cable, and move cargo, propellant and electricity through that. Some stations refine ore. One of them buys and sells.

## Your first sale

1. Fill your hold with ore: see [mining.md](mining.md).
2. On the **NAV** page, press **STATIONS** and pick TRADE POST. It is 8 km east and 12 km north of the middle of the belt.
3. Press **SET WPT**, then **GO TO WPT**. The ship stops beside it.
4. Open the **DOCK** page: MENU, then DOCK. When NEAR and SLOW are ticked, press **DOCK**.
5. Pick how much to move at a time, for example ALL, and press **SELL** next to your ore.
6. Buy hydrolox with **BUY**, press **UNDOCK**, and go for the next load.

**Don't fly into a station.** Your ship is destroyed, and the station doesn't even notice.

## Broadcasts

A radar can **search** or **broadcast**, one at a time. The BROADCAST key on the RADAR page switches it. A broadcasting radar finds nothing. Instead it tells everyone in range the name of its ship and where it is. The trade post adds what it buys and sells, and for how much.

You hear a broadcast with any radar or passive radar, switched to searching or not. **It carries thousands of kilometres**, exactly as far as the same radar is heard when it searches. How far depends on both ends:

| It is sent by     | With a STANDARD radar | With a BASIC passive radar | With a passive ARRAY |
| ----------------- | --------------------- | -------------------------- | -------------------- |
| SHORT RANGE radar | 550 km                | 770 km                     | 1,700 km             |
| STANDARD radar    | 1,500 km              | 2,200 km                   | 4,900 km             |
| PRECISE radar     | 1,600 km              | 2,300 km                   | 5,200 km             |
| LONG RANGE radar  | 8,700 km              | 12,400 km                  | 27,600 km            |

The trade post has a LONG RANGE radar. A rock in between blocks it. What you heard once stays in the STATIONS list with its position, so you can always set a waypoint to it. Its prices are as old as the last time you heard it.

Anybody can broadcast, not only stations. Everybody hears it, so your enemies do too.

## Docking

One of the two needs a **dock**, a cable on a hardpoint. A ship without one can still tie up to a station that has one.

|                 | S              | M            |
| --------------- | -------------- | ------------ |
| Reaches         | 250 m          | 500 m        |
| Cargo, hydrolox | 0.5 t a second | 5 t a second |
| Electricity     | 500 kW         | 5 MW         |

When both have one, the faster one counts. The ship has to be slower than 20 m/s against the other. The cable then pulls it to rest. It lets go if you fly away.

- **Electricity** flows by itself, from the one that has some to spare to the one that lacks it.
- **Cargo and hydrolox** move when you say so. TAKE and GIVE are the two directions. Press one again to stop.
- You can tie up to your own ships and stations, and to a trader. Not to another player.

## Trade

The trade post buys and sells at its price of the moment, in credits for a tonne. Prices wander up to 20% above and below these:

| It pays for a tonne of |         |
| ---------------------- | ------- |
| Slag                   | 30      |
| Iron                   | 100     |
| Ice                    | 120     |
| Silicon                | 150     |
| Carbon                 | 200     |
| Magnesium              | 250     |
| Aluminum               | 300     |
| Nickel                 | 900     |
| Titanium               | 1,200   |
| Cobalt                 | 3,000   |
| Tungsten               | 4,000   |
| Silver                 | 20,000  |
| Gold                   | 300,000 |
| Platinum group         | 350,000 |

- **It sells the same things refined**, for 1.3 times as much.
- **Raw ore brings 60%** of what the materials in it are worth, because somebody has to refine it. The rock in it counts as slag. Refine it yourself, and you get all of it.
- **It also sells** hydrolox for 250, shells for 10,000, railgun slugs for 200,000, and uranium for 500,000 a tonne. A small reactor holds 10 kg of it. A slug costs 40 credits for the medium railgun and 120 for the heavy one.

You start with 25,000 credits, enough to fill your tanks a few times. The **CORP** page shows what your corporation has: its credits, what it earned and spent, its ships, its stations and its jobs. In the sandbox you have a purse of its own.

## Your own station

Design one in the editor with **NEW STATION**, or use the **OUTPOST**, which is there for everybody. Then add it on the SHIPS page, like a ship. It appears near the ship you are flying, so fly to where you want it first.

- **You can have one in the shared belt**, on top of your 3 ships, and two in the sandbox. For now they are free.
- **It stays when you leave.** Its jobs go on as long as anybody is in the belt, and nothing can damage it until you are back. While you are there, it can be shot at.
- **It starts with empty tanks and holds.** Bring it what it needs.
- It has no engines, and moves nowhere. If it has gyros, it can turn, for example towards the sun with NOSE: SUN.

## Industry

Two kinds of machine make things. **Each machine is one lane.** A job can use as many lanes as you give it, and two lanes are twice as fast as one.

| Machine   | Tiles      | Power  | Does                                                       |
| --------- | ---------- | ------ | ---------------------------------------------------------- |
| REFINERY  | 6 × 8 × 5  | 2 MW   | Refines ore, or makes hydrolox out of ice. 800 kg a second |
| ASSEMBLER | 8 × 12 × 6 | 2.5 MW | Nothing yet. It will build ship components from materials  |

On the **IND** page, pick what to do and with what, how much, and how many lanes, and press **START**. The job takes everything from the holds of the station and puts what it makes back there.

- **REFINE** turns ore into the materials in it. The rock is melted down into **slag**, the glassy stuff that is left over when metal is made. Sell it, or DUMP it. Armour is cast from it: see [ship-editor.md](ship-editor.md#slag-armour).
- **HYDROLOX** splits ice into hydrogen and oxygen by electrolysis, and cools both until they are liquid. They go straight into the tanks. A tonne of ice makes a tonne of hydrolox.

Two refineries turn a full hold of a PROSPECTOR, some 240 t, into materials in two and a half minutes.

**A machine only uses electricity while it works.** If it shows NO POWER, the station can't make enough: use fewer lanes, or build a larger reactor.

## Power and heat for all that

| Reactor | Tiles     | Uranium in it | A new load costs about |
| ------- | --------- | ------------- | ---------------------- |
| 250 kW  | 2 × 2 × 2 | 10 kg         | 5,000 credits          |
| 1 MW    | 3 × 3 × 3 | 40 kg         | 20,000 credits         |
| 6 MW    | 5 × 5 × 5 | 240 kg        | 120,000 credits        |
| 20 MW   | 7 × 7 × 7 | 800 kg        | 400,000 credits        |

It starts full. That lasts about 10 hours at full power, and twice as long at half. After that, a reactor takes new uranium from the hold by itself. Real ones run for years: here they are thirstier, so that uranium is worth buying.

**Solar panels** need nothing but sunlight. This far from the sun there is little of it: 187 watts for each square metre of panel, at best.

| Hardpoint | Panel, fixed   | Wing, follows the sun |
| --------- | -------------- | --------------------- |
| S         | 40 m², 1.8 kW  |                       |
| M         | 500 m², 22 kW  | 300 m², 18 kW         |
| L         | 2000 m², 90 kW | 1500 m², 90 kW        |

A fixed panel only gives that much when it faces the sun squarely. At 60 degrees it gives half, and from behind nothing. A wing turns around its arm by itself, so it does well from most sides. Whatever is in the shadow of a rock gets nothing. The editor shows where the light comes from, and the SOLAR row what all panels give.

So panels keep a quiet station going, but no refinery. That takes a reactor.

**Every watt becomes heat.** A 6 MW reactor needs large radiators, and a large coolant tank to carry the heat there:

| Radiator | Gets rid of, at 450 K | Coolant tank | Tiles     |
| -------- | --------------------- | ------------ | --------- |
| S        | 134 kW                | 100 kg       | 1 × 2 × 2 |
| M        | 1.7 MW                | 300 kg       | 2 × 2 × 2 |
| L        | 5.7 MW                | 1.2 t        | 3 × 3 × 3 |
|          |                       | 4.5 t        | 4 × 5 × 4 |

## Where the code is

| File                                   | Job                                                       |
| -------------------------------------- | --------------------------------------------------------- |
| `src/sim/systems/docking.ts`           | Cables, and everything that goes through them             |
| `src/sim/systems/industry.ts`          | Machines and their jobs                                   |
| `src/sim/systems/fuel.ts`              | Hydrolox in tanks                                         |
| `src/sim/trade/market.ts`              | Prices, and the money of a player                         |
| `src/sim/trade/tradePost.ts`           | The station that buys and sells. Its plans are next to it |
| `src/sim/sensors/broadcast.ts`         | What a broadcast says, and who hears it                   |
| `src/sim/systems/solar.ts`             | How much light a panel gets                               |
| `src/client/docking.ts`, `stations.ts` | What the pages work out                                   |
| `src/client/panels/`                   | `dock.ts`, `industry.ts` and `corporation.ts`             |

To add something a refinery can do, add it to `RECIPES` in `industry.ts`, say what goes in and what comes out in `work`, and give it a name in `src/client/panels/industry.ts`.
