# Space Game

A slow, realistic space battle for two players, in the browser. Each side has two automatic gun ships in an asteroid belt 50 km across. Nobody can see the enemy from afar: you find them by radar, by listening for their radar, and by the heat of their engines. Then you get close, lock on, and the guns do the rest.

There are two ways to win:

- **Hold the hill**, the circle 20 km across in the middle, until you have 600 points. You only earn them while you have **more ships in it than the enemy**. Then each of your ships in it earns a point a second, or less if it is damaged.
- **Destroy both enemy ships.** A ship is lost with its hull or its reactor. Nothing can be repaired.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer. The first time, run `npm install`.

| Command                           | What it does                                                                              |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev`                     | Runs the game at http://localhost:3000. The page updates itself when you change the code. |
| `npm run lan`                     | Lets another computer on your network join. The console shows the address to open.        |
| `npm run build`, then `npm start` | Runs the finished version. Set `PORT` and `HOST` to change where.                         |
| `npm test`                        | Runs all tests.                                                                           |
| `npm run typecheck`               | Checks the types.                                                                         |
| `npm run format`                  | Tidies the code's layout.                                                                 |

To play with someone, press CREATE LOBBY and tell them the code. If you start alone, an AI plays the other side, and someone can still take over from it with the code.

To try both sides yourself, join with the code in a second tab.

## Controls

| Where     | Do this                 | To                                                |
| --------- | ----------------------- | ------------------------------------------------- |
| Flight    | Left drag               | Look around (double click to look ahead again)    |
| Flight    | Right drag              | Turn the ship, and the view with it               |
| Flight    | Scroll                  | Roll the ship                                     |
| Radar map | Left drag, scroll       | Move and zoom                                     |
| Radar map | Right drag              | Turn and tilt, to see heights                     |
| Radar map | Click a signal          | See what gave it away, and target it              |
| Radar map | Double click a signal   | Target it straight away                           |
| Radar map | Click a rock            | See where it is, and set a waypoint at its height |
| Radar map | Drag the waypoint       | Move it. It keeps its height                      |
| Radar map | Click one of your ships | Fly that ship                                     |
| Anywhere  | 1 to 3                  | Fly that ship                                     |
| Anywhere  | MENU                    | Choose which page a screen shows                  |

There is no fire key. Guns fire by themselves when they are lined up.

## Five things to try

1. Press RADAR OFF to switch the radar on. The map fills with echoes, and the enemy now knows exactly where you are.
2. On the AUTOPILOT page, press NEXT to target the nearest enemy, LOOK AT to see where it is, and INTERCEPT. The ship flies there, locks on, turns its nose to the target and shoots.
3. Do the same with FLYBY: the ship races past with every gun firing, then turns round and comes back.
4. Click a rock on the map near the hill, press SET WPT, and drag the waypoint to the side the enemy can't see. Then press GO TO WPT, and wait there with your radar off.
5. With the radar on, switch MAIN COOLANT off on the ELECTRICAL page and watch the radar heat up. It shuts itself down after about a minute.

## Find your way around

Start with [docs/README.md](docs/README.md). To change how the game plays, go straight to [docs/tuning.md](docs/tuning.md).
