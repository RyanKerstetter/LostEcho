# Space Game

Design a spaceship, tile by tile, and fly it through an endless asteroid belt, in the browser. Mine asteroids, sell the ore or refine it in a station of your own, and watch out for others. It is slow and realistic: propellant and ammunition run out, and nobody can see far. You find others by radar, by listening for theirs, and by the heat of their engines.

There are three ways to play:

- **BELT**: the asteroid belt that everybody on the server shares. Find asteroids, scan them, mine them and trade.
- **SANDBOX**: a belt of your own, to try things out. You can fly the ships of both sides and let them fight.
- **BATTLE**: a fight with up to 8 ships on each side, which you pick yourself. Hold the hill in the middle until you have 600 points, or destroy all enemy ships.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer. The first time, run `npm install`.

| Command                           | What it does                                                                              |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev`                     | Runs the game at http://localhost:3000. The page updates itself when you change the code. |
| `npm run lan`                     | Lets another computer on your network join. The console shows the address to open.        |
| `npm run build`, then `npm start` | Runs the finished version. Set `HOST` and `PORT` to change where.                         |
| `npm test`                        | Runs all tests.                                                                           |
| `npm run typecheck`               | Checks the types.                                                                         |
| `npm run format`                  | Tidies the code's layout.                                                                 |

The game asks for your name once, and knows your browser from then on. Your ships, your cargo and the belt are saved in the folder `data/`, or in the one that `DATA_DIR` names.

In the BELT you meet everybody else. For a sandbox or a battle with someone, press CREATE LOBBY and tell them the code. To try both sides yourself, join with the code in a second tab.

## Controls

| Where     | Do this                 | To                                                              |
| --------- | ----------------------- | --------------------------------------------------------------- |
| Anywhere  | MENU                    | Choose which page a screen shows                                |
| Anywhere  | 1 to 9                  | Fly that ship                                                   |
| Flight    | Left drag               | Look around (double click to look ahead again)                  |
| Flight    | Right drag              | Turn the ship, and the view with it                             |
| Radar map | Left drag, scroll       | Move and zoom                                                   |
| Radar map | Right drag              | Turn and tilt, to see heights                                   |
| Radar map | Click a signal          | See what gave it away, and target it                            |
| Radar map | Double click a signal   | Target it straight away                                         |
| Radar map | Click a rock            | See what is known about it, scan it, save it, or set a waypoint |
| Radar map | Drag the waypoint       | Move it. It keeps its height                                    |
| Radar map | Click one of your ships | Fly that ship                                                   |
| Editor    | ?                       | See all its keys. Most are those of Blender                     |

There is no fire key. Guns fire by themselves when they are lined up.

## Seven things to try

Press BELT for the first two, and start a sandbox for the others.

1. **Mine an asteroid and sell it.** On the NAV page, press NEAR, pick a rock and press SCAN. Press SET WPT and GO TO WPT, and then LASERS on the WEAPONS page. When the hold is full, fly to the TRADE POST under STATIONS, and dock there. [docs/mining.md](docs/mining.md) and [docs/stations.md](docs/stations.md) have the details.
2. **Run a station.** On the SHIPS page, pick OUTPOST and press ADD. Dock with it on the DOCK page, GIVE it some ore, click the outpost on the SHIPS page, and START a job on its IND page.
3. **Change a ship.** Press MENU, then EDIT, then OPEN, and pick the brawler. Give it thicker walls, save each step, and press SPAWN.
4. **Look around.** Press RADAR OFF to switch the radar on. The map fills with echoes, and everybody now knows where you are.
5. **Fight yourself.** On the SHIPS page, press DEV and ADD ENEMY. Switch your radar on. On the AUTOPILOT page, press NEXT to target the enemy, and INTERCEPT, which stays grey until your radar has found it. Your ship flies there, locks on, turns its nose to it and shoots. Now click the enemy on the SHIPS page and give it the same orders. Both go on fighting while you switch between them.
6. **Hide.** Click a rock on the map, press SET WPT, and drag the waypoint to the far side. Then press GO TO WPT, and wait there with your radar off.
7. **Lose your coolant.** With the radar on, shut the SENSORS line on the COOLANT page and watch the radar heat up. It shuts itself down after about a minute.

## Find your way around

Start with [docs/README.md](docs/README.md). To design ships, read [docs/ship-editor.md](docs/ship-editor.md). To change how the game plays, go straight to [docs/tuning.md](docs/tuning.md).
