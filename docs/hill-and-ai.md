# The hill and the AI

A lobby in BATTLE mode plays for the hill. The belt and the sandbox have no hill, no score and no AI.

## The hill

The hill is a circle 20 km across in the middle of the belt, as high as it is wide. Only the team with **more ships** inside it earns points. With as many ships on both sides, nobody does.

Each ship of that team inside earns a point every second, or less if it is damaged: a ship with half its hull and half its components left earns a quarter. A damaged ship still counts as one ship, and a wreck doesn't count.

The first team with 600 points wins. Two intact ships need 5 minutes. A team that loses all its ships has lost at once.

The score is at the top of the FLIGHT page, and the SHIPS page shows what each ship earns. While the hill earns you points, it is green on the map. +0.0/S means that you are on it, but don't have more ships there than the enemy.

## The ships

The host picks them in the lobby, up to 8 for each side: public ships and their own designs, but no stations. With SAME SHIPS, one list is for both sides. With **DIFFERENT SHIPS**, each side has its own, so a battle can be one big ship against five small ones. It starts out as two brawlers each. A guest sees what was picked, and flies the host's designs without having them in their own account.

Each side starts in a wedge 75 degrees wide, on opposite sides of the hill. Every ship is at a random place in it, exactly 20 km from the middle, and up to 1.5 km above or below. Two ships are at least 25 degrees apart, which is 9 km. Eight can be as near to each other as 2 km.

## The AI

In a battle, an AI plays the second seat until someone joins. It gives the same orders as a player, and knows only what its own ships' computers know. It flies whatever ships you give it, and looks at what each one has on board.

1. **Look.** One ship at a time, of those that have one, switches its radar on, for 5 seconds out of every 14, so that it is hard to pin down.
   **Without a search radar** in the whole team, it goes by heat and by the radars it hears. That gives only a direction, so it points a lock radar there to get the distance. You are warned when it does.
2. **Hold the hill.** Each ship waits behind another rock on the hill, on the side away from the enemy.
3. **Attack together.** Once an enemy is within 16 km, or 24 km if it is on the hill, all ships go for the same one. Ships with an odd number intercept. The others go round the side and fly past.
4. **Shoot.** Within 5 km, a ship stops manoeuvring, keeps its nose on the enemy and fires its autocannons, unless a rock is in its way or they rush past each other. In between it stays 3 km away.
5. **Shoot from afar.** A ship with a railgun picks targets up to 60 km away. It points its nose there, locks on and waits for a good chance. While the railgun charges, it goes on to a place on the hill with a clear view. If nothing comes of it within 25 seconds, it does something else for a while.
6. **Dodge.** A ship under fire evades for 7 seconds, unless it has a good shot itself.
7. **Hide.** A ship that is more than half broken, or has lost its guns, its ammunition or its lock radar, goes behind a rock and leaves the shooting to its turrets. It comes back to the hill when no enemy is about, because it still counts as a ship there.

A ship that never had any guns, such as a miner, only hides when it is badly damaged. Until then it holds the hill, because it counts there as much as any other. At the start, the AI switches on every gun and sensor that the design leaves off, and folds out the radiators.

## Where the code is

| File                      | Job                                |
| ------------------------- | ---------------------------------- |
| `src/sim/hill.ts`         | Who is on the hill, and the points |
| `src/sim/ai/commander.ts` | What each ship of the AI should do |
| `src/sim/ai/situation.ts` | What the AI knows                  |
| `src/sim/ai/spots.ts`     | Good places to wait and to hide    |
