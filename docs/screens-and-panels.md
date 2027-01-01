# Screens and panels

There are eight small screens, four on each half.

```
 0 1 | 2 3
 4 5 | 6 7
```

**MENU** opens the menu page of a screen: 24 places, 4 across and 6 down. Each page has one, by its short name. Those without a page yet are empty. The last one is **EXIT**, which leaves the match and has to be pressed twice.

Flight, radar and the ship editor have a **+** in the top right corner. It makes that screen fill its half, and never more than its half. The other three screens of that half are still there underneath, and come back when you press **−**. The editor opens that way by itself.

The game starts with flight filling the left half. Behind it are electrical, damage and coolant. On the right are radar, navigation, weapons and cargo. A battle has autopilot and feedback there instead of navigation and cargo.

| Menu | Page        | For                                                                                            |
| ---- | ----------- | ---------------------------------------------------------------------------------------------- |
| FLT  | FLIGHT      | The view, the score, and where the nose points                                                 |
| RDR  | RADAR       | The map, signals, rocks and waypoints                                                          |
| NAV  | NAVIGATION  | Asteroids and stations: scanning, saving, and flying there                                     |
| AUTO | AUTOPILOT   | How the ship flies itself, and everything about the target                                     |
| WPN  | WEAPONS     | Guns, their rounds and range, NOSE ON, and the mining lasers                                   |
| CRGO | CARGO       | Ore and ammunition: space, weight, and what is in it                                           |
| DOCK | DOCKING     | Tying up to a station or ship, moving cargo, and trade. See [stations.md](stations.md#docking) |
| IND  | INDUSTRY    | The machines of a station and their jobs. See [stations.md](stations.md#industry)              |
| FDBK | FEEDBACK    | What your guns have done to the enemy                                                          |
| DMG  | DAMAGE      | What is hit on your ship, what is wrong with it, and what each component can do                |
| THR  | THRUSTERS   | Each engine, hydrolox and ΔV                                                                   |
| COOL | COOLANT     | Water, and where the heat goes. Shutting lines, radiators                                      |
| ELEC | ELECTRICAL  | What each component uses. Switching components on and off                                      |
| SHIP | SHIPS       | All your ships at a glance. Pick the one to fly, or add more                                   |
| CORP | CORPORATION | Your credits, ships, stations and jobs                                                         |
| EDIT | EDITOR      | Designing ships. See [ship-editor.md](ship-editor.md)                                          |

There are no scroll bars. When a list is longer than its screen, **drag it up or down**, or use the wheel. Everything fits sideways.

On a small screen, flight leaves out the heading tape and the mode boxes.

The keys for adding and removing ships are there in the belt and in the sandbox. [multiplayer.md](multiplayer.md#the-sandbox) says what they do. A page leaves out what a ship doesn't have: without a mining laser, there is no LASERS key.

## The look

It copies cockpit displays: black, thin straight lines, square corners, and one plain fixed-width typeface. That is B612 Mono, which Airbus had made for cockpit screens. The Δ in ΔV is from the same typeface.

**Keep it clean.** Short labels, numbers and checklists. No tooltips, explanations or sentences: those belong in these pages.

Each colour has a fixed meaning, in `src/client/ui/colors.ts`:

| Colour | Means                                   |
| ------ | --------------------------------------- |
| Green  | Yours, on, or fine                      |
| Cyan   | You can press or set this               |
| Purple | Where you are going                     |
| Yellow | Caution, and radar signals              |
| Red    | Warning, heat signals, and enemy shells |
| Blue   | Rocks and the level of the belt         |
| White  | Readings, radar echoes, and your target |
| Grey   | Not available                           |

Keys fill with colour when they are on.

## Add a page

1. In `src/client/panels/panelIds.ts`, add its name to `PANEL_IDS` and its short name to `SHORT_NAMES`. If it may fill half the display, add it to `EXPANDABLE` too, and to `OPENS_GROWN` if it should do so at once.
2. Write `src/client/panels/yours.ts`. It gets the `Game` and returns:
   - `element`: what to show.
   - `update()`: called when news arrives, 10 times a second. For text and keys.
   - `draw()`: called every frame. Only needed for things that move.
   - `resize(grown)`: called when the panel fills its half or shrinks again.
   - `dispose()`: tidies up when the panel closes.
3. Add it to `PANELS` in `panels.ts`. It now has a place on every menu page. If it has a row for each component, wrap it in `perDesign(...)`: ships differ, and it is then made again for each kind of ship.

Read everything from `Game`, and act only through `game.order(...)`. `thrusters.ts` is a good one to copy.

## Where the code is

| Files                | Job                                                         |
| -------------------- | ----------------------------------------------------------- |
| `screens/layout.ts`  | Which panel is where. Plain data, with tests.               |
| `screens/cockpit.ts` | Draws the screens and menu pages, and handles the keyboard  |
| `panels/`            | One file for each page                                      |
| `editor/`            | The ship editor                                             |
| `flight/`, `radar/`  | The 3D view and the map                                     |
| `lobby/`             | Your name, and the lobby                                    |
| `account.ts`         | Your designs, and what you haven't saved yet                |
| `targeting.ts`       | What every page shows about the target                      |
| `mining.ts`          | What every page shows about the rock to mine                |
| `docking.ts`         | What a ship can dock with, and what goes through the cable  |
| `stations.ts`        | The stations that are known                                 |
| `partFacts.ts`       | The numbers of a component, for the editor and DAMAGE       |
| `ui/`                | Shared keys, checklists, colours, number formats and labels |
| `styles.css`         | All styling                                                 |

All of these are in `src/client/`.
