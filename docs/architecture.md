# Architecture

## Three parts

```
   PAGE (browser)                 SERVER (Node)
 +------------------+   orders   +------------------+
 | panels, map, 3D  | ---------> | lobbies          |
 | src/client       |            | src/server       |
 |                  | <--------- |   |              |
 +------------------+  what your |   v              |
                       side knows|  world (src/sim) |
                                 +------------------+
```

**The simulation** (`src/sim`) holds the rules. `stepWorld` in `world.ts` moves a match forward by one tick, a twentieth of a second.

**The server** (`src/server`) keeps lobbies in memory, runs a world for each match, and passes messages.

**The page** (`src/client`) draws and sends orders. It never decides what happens.

## Rules worth keeping

These make multiplayer work. Breaking one usually shows up much later, as cheating or as two players seeing different things.

1. **The server decides.** A player sends an order, such as "radar on". `applyCommand` in `commands.ts` checks that the ship is theirs and that the order makes sense.
2. **Secrets stay on the server.** `takeSnapshot` in `src/net/snapshot.ts` is the only place that chooses what a player is sent. If you add something to ships, think about whether the enemy could learn from it. A test checks that nothing else gets out.
3. **The simulation stays pure.** Code in `src/sim` uses no browser, no Node and no clock. `npm run typecheck` fails if it does.
4. **All chance comes from `world.rng`.** The same seed and the same orders give the same match, which makes bugs repeatable. Never use `Math.random` in `src/sim`.
5. **The AI plays by the same rules.** It gives the same orders through `applyCommand`, and sees only its own team's picture.
6. **Sensors measure, the computer decides.** Code in `sensors/` hands over numbers and never says what they came from. Code in `computer/` works out which measurements belong together and what each thing is.
7. **Aim only at what is known.** Guns and the autopilot use the team's picture of the target, never where it really is. Shells then hit or miss what is really there.

The page may use functions from `src/sim`, and does. The gunsight and the intercept on the map come from the same code that the server aims and steers with, so they always agree.

## What happens in a tick

`stepWorld` first does this for each ship:

1. **Navigation**: the autopilot chooses where to point and how hard to push.
2. **Power**: electricity is shared out.
3. **Gyros**: the ship turns.
4. **Thrusters**: the ship is pushed and moves.
5. **Heat**: components warm up, the water carries their heat to the radiators, and the rest leaks into the hull.
6. **Coolant**: leaks and boiling.
7. **Wear**: overheated and burning components lose integrity or shut down.
8. **Collisions**: anything touching a rock is stopped and damaged.

Then, for the whole world:

9. **Guns** turn and fire.
10. **Shells** move and hit.
11. **Sensors** measure, and each team's computer updates its picture.
12. **The hill** gives points, and the match ends if somebody has won.

Each step uses what the ones before it decided, so the order matters.

## Why normal numbers are precise enough

Positions are ordinary JavaScript numbers (64-bit floats) in metres. At 100 km they are precise to far less than a millimetre, and at 4000 km still to a billionth of a metre, so whole numbers would gain nothing.

Graphics cards are the weak spot, because they use 32-bit numbers. The 3D view therefore puts your ship at the centre and draws everything relative to it.
