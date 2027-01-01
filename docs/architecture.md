# Architecture

## Three parts

```
   PAGE (browser)                 SERVER (Node)
 +------------------+   orders   +-------------------+       +-------+
 | panels, map, 3D  | ---------> | accounts, lobbies | <---> | saves |
 | ship editor      |            | src/server        |       | data/ |
 | src/client       | <--------- |   |               |       +-------+
 +------------------+  what your |   v               |
                       side knows|  world (src/sim)  |
                                 +-------------------+
```

**The simulation** (`src/sim`) holds the rules. `stepWorld` in `world.ts` moves a world forward by one tick, a twentieth of a second.

**The server** (`src/server`) keeps accounts and saves, runs a world for each lobby and one for the belt that everybody shares, and passes messages. The world of a lobby is a battle or a sandbox.

**The page** (`src/client`) draws and sends orders. It never decides what happens. The ship editor is part of it, and only needs the server to save.

## Rules worth keeping

These make multiplayer work. Breaking one usually shows up much later, as cheating or as two players seeing different things.

1. **The server decides.** A player sends an order, such as "radar on". `applyCommand` in `commands.ts` checks that the ship is theirs and that the order makes sense.
2. **Secrets stay on the server.** `takeSnapshot` in `src/net/snapshot.ts` is the only place that chooses what a player is sent. If you add something to ships, think about whether the enemy could learn from it. A test checks that nothing else gets out. The one exception is developer mode in the sandbox: it adds a list of every ship, but not where they are. What an asteroid is made of is a secret too, until you have scanned it.
3. **The simulation stays pure.** Code in `src/sim` uses no browser, no Node and no clock. `npm run typecheck` fails if it does.
4. **All chance comes from `world.rng`.** The same seed and the same orders give the same match, which makes bugs repeatable. Never use `Math.random` in `src/sim`.
5. **The AI plays by the same rules.** It gives the same orders through `applyCommand`, and sees only its own team's picture.
6. **Sensors measure, the computer decides.** Code in `sensors/` hands over numbers and never says what they came from. Code in `computer/` works out which measurements belong together and what each thing is.
7. **Aim only at what is known.** Guns and the autopilot use the team's picture of the target, never where it really is. Shells then hit or miss what is really there.
8. **Never trust what is sent or saved.** `read.ts` and `reading.ts` read designs and saves field by field, and leave out what makes no sense. `checks.ts` then decides whether a ship can be built.

The page may use functions from `src/sim`, and does. The gunsight and the intercept on the map come from the same code that the server aims and steers with, so they always agree.

## From a design to a ship

```
saved ship  --->  design  --->  ship
blueprint.ts    compile.ts     ship.ts
```

The editor makes the first, and that is what gets saved. `compile.ts` works out the design from it: weight, components, coolant lines. That never changes during a match, so it is sent to a player only once. A ship is a design together with everything that does change, such as where it is and what is broken.

## What happens in a tick

First the AI gives its orders. `stepWorld` works out how much sunlight each solar panel gets, and what goes through the cables of docked ships. Then it does this for each ship:

1. **Navigation**: the autopilot chooses where to point and how hard to push.
2. **Power**: electricity is shared out.
3. **Gyros**: the ship turns.
4. **Thrusters**: the ship is pushed and moves.
5. **Heat**: components warm up, the water carries their heat to the radiators, and the rest leaks into the hull.
6. **Coolant**: leaks and boiling, and regulators that shut by themselves.
7. **Wear**: overheated and burning components lose integrity or shut down.
8. **Collisions**: anything touching a rock or a station is stopped and damaged.

Then, for the whole world:

9. **Mining lasers** cut, and ore goes into the holds.
10. **Machines** of stations work on their jobs.
11. **Guns** turn and fire.
12. **Shells** move and hit.
13. **Sensors** measure and broadcasts are sent, and each team's computer updates its picture.
14. **The hill** gives points, and the match ends if somebody has won. Only battles have one.

Each step uses what the ones before it decided, so the order matters.

## Why normal numbers are precise enough

Positions are ordinary JavaScript numbers (64-bit floats) in metres. At 4000 km they are precise to a billionth of a metre, and on the far side of the real asteroid belt still to a tenth of a millimetre, so whole numbers would gain nothing.

Graphics cards are the weak spot, because they use 32-bit numbers. The 3D view therefore puts your ship at the centre and draws everything relative to it.
