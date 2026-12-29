# Screens and panels

There are eight small screens, four on each half.

```
 0 1 | 2 3
 4 5 | 6 7
```

**MENU** opens the menu page of a screen, which lists every page by its short name. Flight and radar also have a **+** in the top right corner. It makes that screen fill its half, and never more than its half. The other three screens of that half are still there underneath, and come back when you press **−**.

The game starts with flight filling the left half. Behind it are electrical, damage and coolant. Radar, autopilot, weapons and feedback are on the right.

| Menu | Page       | For                                                        |
| ---- | ---------- | ---------------------------------------------------------- |
| FLT  | FLIGHT     | The view, the score, and where the nose points             |
| RDR  | RADAR      | The map, signals, rocks and waypoints                      |
| AUTO | AUTOPILOT  | How the ship flies itself, and everything about the target |
| WPN  | WEAPONS    | Which guns may fire, from how far, and NOSE ON             |
| FDBK | FEEDBACK   | What your guns have done to the enemy                      |
| DMG  | DAMAGE     | What is hit on your ship, and what is wrong with it        |
| THR  | THRUSTERS  | Each engine                                                |
| COOL | COOLANT    | Water, and where the heat goes. Radiators in or out        |
| ELEC | ELECTRICAL | What each component uses. Switching components on and off  |
| SHIP | SHIPS      | All your ships at a glance. Pick the one to fly            |

On a small screen, flight leaves out the heading tape and the mode boxes.

## The look

It copies cockpit displays: black, thin straight lines, square corners, and one plain fixed-width typeface. That is B612 Mono, which Airbus had made for cockpit screens.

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

1. In `src/client/panels/panelIds.ts`, add its name to `PANEL_IDS` and its short name to `SHORT_NAMES`. If it may fill half the display, add it to `EXPANDABLE` too.
2. Write `src/client/panels/yours.ts`. It gets the `Game` and returns:
   - `element`: what to show.
   - `update()`: called when news arrives, 10 times a second. For text and keys.
   - `draw()`: called every frame. Only needed for things that move.
   - `resize(grown)`: called when the panel fills its half or shrinks again.
   - `dispose()`: tidies up when the panel closes.
3. Add it to `PANELS` in `panels.ts`. It is now on every menu page.

Read everything from `Game`, and act only through `game.order(...)`. `thrusters.ts` is a good one to copy.

## Where the code is

| Files                | Job                                                         |
| -------------------- | ----------------------------------------------------------- |
| `screens/layout.ts`  | Which panel is where. Plain data, with tests.               |
| `screens/cockpit.ts` | Draws the screens and menu pages, and handles the keyboard  |
| `panels/`            | One file for each page                                      |
| `targeting.ts`       | What every page shows about the target                      |
| `ui/`                | Shared keys, checklists, colours, number formats and labels |
| `styles.css`         | All styling                                                 |

All of these are in `src/client/`.
