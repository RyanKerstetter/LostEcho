# The hill and the AI

## The hill

The hill is a circle 20 km across in the middle of the belt, as high as it is wide. Only the team with **more ships** inside it earns points. With as many ships on both sides, nobody does.

Each ship of that team inside earns a point every second, or less if it is damaged: a ship with half its hull and half its components left earns a quarter. A damaged ship still counts as one ship, and a wreck doesn't count.

The first team with 600 points wins. Two intact ships need 5 minutes.

The score is at the top of the FLIGHT page, and the SHIPS page shows what each ship earns. While the hill earns you points, it is green on the map. +0.0/S means that you are on it, but don't have more ships there than the enemy.

## The AI

An AI plays the second seat until someone joins. It gives the same orders as a player, and knows only what its own ships' computers know.

1. **Look.** One ship at a time switches its radar on, for 5 seconds out of every 14, so that it is hard to pin down.
2. **Hold the hill.** Each ship waits behind another rock on the hill, on the side away from the enemy.
3. **Attack together.** Once an enemy is within 16 km, or 24 km if it is on the hill, all ships go for the same one. Ship 1 intercepts. Ship 2 goes round the side and flies past.
4. **Shoot.** Within 5 km, a ship stops manoeuvring, keeps its nose on the enemy and fires its autocannons, unless a rock is in its way or they rush past each other. In between it stays 3 km away.
5. **Dodge.** A ship under fire evades for 7 seconds, unless it has a good shot itself.
6. **Hide.** A ship that is more than half broken goes behind a rock and leaves the shooting to its turrets. It comes back to the hill when no enemy is about, because it still counts as a ship there.

## Where the code is

| File                      | Job                                |
| ------------------------- | ---------------------------------- |
| `src/sim/hill.ts`         | Who is on the hill, and the points |
| `src/sim/ai/commander.ts` | What each ship of the AI should do |
| `src/sim/ai/situation.ts` | What the AI knows                  |
| `src/sim/ai/spots.ts`     | Good places to wait and to hide    |
