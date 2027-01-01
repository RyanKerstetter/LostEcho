# The ship editor

Every ship and every station is made here, the brawler included. Open it with MENU, then EDIT. A ship is **one thing with one name**, and SAVE saves all of it. Three tabs show different sides of the same ship, and you can go from one to another at any time:

| Tab        | What you decide                                                  |
| ---------- | ---------------------------------------------------------------- |
| **HULL**   | Its shape, its walls, and where the hardpoints and thrusters go  |
| **LAYOUT** | What is inside, and what is on the hardpoints                    |
| **CONFIG** | The coolant lines, who gets electricity first, and how it starts |

## Your first ship

1. In HULL, the BOX tool is ready. Drag on the grid for the floor, move up, and click. Draw more boxes against it. Ctrl and drag cuts a box out.
2. Pick HARDPOINT S, M or L and click on the outside. Pick a thruster from the list and click at the back.
3. In LAYOUT, open a list on the left, such as POWER, pick a component and click in the hull. J, K and L turn it. LAYER shows one deck at a time.
4. Go on until everything in the checklist on the right is ticked.
5. CONFIG has coolant lines and all the rest filled in. Change what you like, or leave it.
6. Type a name at the top and press SAVE.
7. SPAWN puts the ship into the sandbox, and you fly it.

To start from a ship that works, press OPEN and pick the brawler. When you change and save it, you get your own copy.

## Keys

They are those of Blender where it has the same thing. **?** shows them all. The keyboard belongs to the editor while the pointer is over it.

| Key                          | Does                                                        |
| ---------------------------- | ----------------------------------------------------------- |
| Right or middle button, drag | Turns the view. With Shift, moves it                        |
| 1, 3, 7                      | Front, right and top. 9 is the other side, 5 is perspective |
| Shift + A, or right click    | Lists what you can add                                      |
| G, then X, Y or Z            | Moves along that axis. Type a number for how far            |
| E                            | Pulls the selected tiles out of the hull, or pushes them in |
| J, K, L                      | Turn around X, Y and Z, like the TURN keys                  |
| R                            | Turns by 90 degrees, as you look at it                      |
| Shift + D                    | Copies                                                      |
| X                            | Deletes                                                     |
| Double click                 | Selects a whole flat wall                                   |
| H                            | Hides what is selected. Alt + H shows everything again      |
| Tab                          | Goes to the next tab                                        |
| Ctrl + Z, Y, S, O            | Undo, redo, save, open                                      |

## Hull

Everything is made of tiles: cubes of 1.2 m. Sizes are given as across × along × up. X is across, Y is forwards and Z is up. The largest ship is 25 × 65 × 25 tiles, with at most 6000 of them, and the largest station 49 × 65 × 49, with at most 12,000.

**MIRROR** does everything on both sides at once.

### Walls

**Every side of a tile has its own wall.** The WALL tool paints the side you point at, and a double click paints the whole flat wall it belongs to. ALL paints the whole hull. With tiles selected, WALL changes the side you clicked on. Thicker walls keep more out, and make the ship heavier and slower:

| All walls | Weight of a ship like the brawler | Acceleration | Keeps out     |
| --------- | --------------------------------- | ------------ | ------------- |
| 1 mm      | 145 t                             | 2.1 g        | Nothing       |
| 12 mm     | 151 t                             | 2.0 g        | The CIWS      |
| 50 mm     | 169 t                             | 1.8 g        |               |
| 120 mm    | 203 t                             | 1.5 g        | 40 mm shells  |
| 500 mm    | 388 t                             | 0.8 g        | 100 mm shells |

A shell that gets through a wall has lost some of its force, and so has its explosion. At an angle, there is more wall to get through. [heat-power-damage.md](heat-power-damage.md#how-much-armour-helps) has the numbers.

**Armour makes the ship bigger on the side you put it on.** It stands out from the tiles by its own thickness, and runs smoothly over to the walls around it, so there is never a step. Paint a few walls thicker than the rest, and the hull bulges there. That is how you shape a ship that isn't a brick. Armour on the nose alone leaves the rest of the ship as it was. Hardpoints and engines sit on top of it. The thickest is 500 mm, which is less than half a tile. For more protection, use slag, or put ARMOUR blocks inside.

### Slag armour

**SLAG ARMOUR** draws blocks like BOX does, but each tile is solid slag: nothing but armour. Put it over what you want to keep. It is a separate layer, so no component, hardpoint or thruster can go in it or on it.

|           | A tile of slag  | A plain tile, 10 mm walls |
| --------- | --------------- | ------------------------- |
| Weight    | 2 t             | About 30 kg               |
| Stops     | 500 mm of steel | 10 mm of steel            |
| Toughness | 0.3 MJ          | Next to nothing           |

One layer stops the shells of every autocannon and turret. The medium railgun gets through one but not through two, and the heavy one through three. It is heavy, so put it only where it counts.

### Hardpoints

They hold everything that is outside. Each needs a flat piece of hull as wide as itself, and keeps the space above it free.

| Size | Outside   | Inside                        | Takes                                                                                                                                    |
| ---- | --------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| S    | 1 × 1 × 1 | 1 × 1, 1 deep                 | CIWS, autocannon, lock radar, and small mining lasers, radiators, solar panels and docks                                                 |
| M    | 3 × 3 × 2 | 3 × 3, 1 deep                 | 40 mm turret, 100 mm autocannon, **railgun**, and medium versions of the same, or anything that fits on S                                |
| L    | 5 × 5 × 3 | 5 × 5 without corners, 2 deep | 100 mm turret, **heavy railgun**, long range lock radar, and large mining lasers, radiators and solar panels, or anything that fits on M |

**Mechanics need room too.** Behind the wall, a component takes up the tiles under INSIDE, and nothing else can be there. LAYOUT shows them in the component's colour. What counts is the component, not the hardpoint: a CIWS on an L takes a single tile. TOO SHALLOW means that the hull is too thin there.

**A railgun reaches far into the ship.** Its rails take up a channel straight behind the hardpoint: 3 tiles wide and 5 deep for the medium one, 3 wide and 9 deep for the heavy one. It fires the way its hardpoint faces and hardly swings at all, so you aim it by turning the ship. The nose is the best place for it.

An autocannon only fires forward, so nothing may be in front of it. Radiators and solar panels fold out far beyond their hardpoint, and need room for that.

### Thrusters

All are chemical rockets, and always push forward.

| Thrust  | Tiles     | Weight |
| ------- | --------- | ------ |
| 150 kN  | 1 × 2 × 1 | 0.3 t  |
| 750 kN  | 2 × 4 × 2 | 1.1 t  |
| 3750 kN | 4 × 7 × 4 | 4.2 t  |

A thruster has to touch the hull with its front or a side, and nothing may be behind it. It swivels by itself, so it needn't be in the middle.

## Layout

The lists on the left have everything there is: THRUSTERS, POWER, COOLING, HYDROLOX, CARGO, CONTROL, SENSORS, WEAPONS, MINING, DOCKING, INDUSTRY and ARMOUR. Thrusters belong to the hull, so picking one takes you back to that tab. **The right side shows all the numbers of what you picked**: what it gives and uses, how far it reaches, how exact it is. [ships-and-components.md](ships-and-components.md) says what each component does. ARMOUR blocks go inside too: a shell has to get through one as if it was a 300 mm wall, so put them in front of what you can't lose.

**Fitting it all in** is the puzzle. Many components come in several sizes, and **the bigger ones do more for each tile**, so one large hold beats a pile of small ones. All of them can be turned: with **J, K and L**, or with **TURN X, Y and Z** on the right, while you place one, while you drag it, or when it is selected. **R** turns it as you look at it. The size it takes that way is at the bottom left.

A ship needs a reactor, a computer, gyros, a thruster and a tank. All the rest is up to you. More gyros turn a big ship faster.

A ship with guns also needs a hold for its ammunition. You can build one without, but it can't shoot. The checklist shows that as AMMO HOLD.

**A component goes where you point, inside the hull.** If it doesn't fit there, it goes to the nearest place where it does, turned if it has to be. It is red only when there is no room for it anywhere. Hidden components still take up their room: they keep an outline, and **SHOW HIDDEN** on the right brings them back.

ACCEL is the acceleration with every thruster burning. ΔV is how much the ship can change its speed with full tanks and an empty hold. [flight.md](flight.md#hydrolox) explains why that matters. HOLD is the space for cargo. USES is what everything takes together with the radars on and every machine working. It turns yellow when the reactor makes less than that. SOLAR is what the solar panels give at best.

### Radar echo

RADAR ECHO is how much of a radar's pulse the ship sends back from each side, in square metres. It follows from the shape:

- **A flat wall is a mirror.** It sends about half of its area back to a radar that it faces.
- **A slope throws the pulse aside.** A nose that gets one tile narrower with every tile sends back less than half as much as a flat one of the same size, and one that takes three tiles for it only a sixth.
- What stands out from the hull, such as engines and turrets, adds a little. Radiators and solar panels add nothing.

So a brick is easy to see from everywhere, and a sleek ship is hard to see from ahead. Every radar in the list says how far away it sees 1, 10 and 100 m². [sensors.md](sensors.md#active-radar) has the distances.

### Stations

**NEW STATION** starts one that stays where it is. It is made in the same way, with a few differences:

- It can be twice as wide and high, and has no thrusters.
- It needs a computer, a reactor or solar panels, and a dock.
- Refineries and the assembler only fit into something this big. What they do is in [stations.md](stations.md#industry).

## Configuration

**Until you change something here, it looks after itself**: every component that you add gets coolant and electricity. Once you have changed it, it stays as you made it, and a new component is on no coolant line until you put it on one.

### Coolant

A **line** is a pipe from a coolant tank to some components and back.

- **Pick a line** by its number. Then click components, on the ship or in the list below, to put them on it or take them off. A yellow one isn't cooled by anything.
- **Backups.** A component on several lines uses the first in the list that works. ▲ and ▼ change the order.
- **REGULATOR** is the valve that can shut the line. Each REGULATORS block has four of them. A line without one can't be shut.
- **SHUTS ON** makes the regulator shut by itself: on a LEAK, when its tank is half empty (LOW), or when the water is about to boil (HOT).
- **START** is whether it is open when the ship arrives.
- **AUTO** makes lines for everything again.

A leak drains the tank, and with it every other line of that tank. So give what matters most its own line, and a second line from another tank. What leaks do is in [heat-power-damage.md](heat-power-damage.md).

### Power and start

POWER is the order in which components get electricity when there isn't enough. Drag them, or use ▲ and ▼. ON and OFF is how they start. TOTAL turns yellow where the reactor alone can't keep up.

START has the rest: radiators in or out, guns on or off and from how far they fire, how many rounds of each calibre the ship takes along, and which tank feeds which thruster.

## Saving

- **SAVE** saves the whole ship. **SAVE AS** makes a copy under another name. **NEW SHIP** and **NEW STATION** start from nothing.
- **OPEN** lists all your ships and stations, and the public ones. **×** deletes one.
- **EXPORT** gives you a file with a ship, for example to send to a friend. **IMPORT**, at the top of OPEN, takes in such a file: the ship is saved as your own and opens. It never replaces a ship that you have. If its name is taken, it gets a number. If you have unsaved work, that stays open and the new ship is in the list.
- You can save a ship that isn't finished. It can't be spawned until nothing is red and everything in the checklist is ticked. Ships that are already flying stay as they were.
- What you haven't saved yet is kept in your browser, so reloading the page doesn't lose it.

Your designs are in your account. See [multiplayer.md](multiplayer.md).

## Public ships

Every player can use the ships in the folder `public-ships/`, and nobody can change them in the game. To add one:

1. In OPEN, press EXPORT next to the ship. You get a file.
2. Put it into `public-ships/`.
3. Start the server again.

Ships that players copied from it are their own, and stay as they are when you change the file. An improved ship has to keep its `id`, because that is how it is found.

`outpost.json` is a station, with the id `outpost`. `brawler.json` is also the ship that both sides fly in a battle unless the host picks others, and the first one that a new player gets in the sandbox. It has to keep the id `brawler`. `prospector.json` is the first ship in the shared belt, with the id `prospector`.

## The files

Saved ships and public ships look the same. This is a ship with one hardpoint and one thruster, shortened:

```json
{
  "version": 2,
  "ships": [
    {
      "id": "ship-1",
      "name": "DART",
      "hull": {
        "wallMm": 12,
        "tiles": [
          [0, 0, -5, 10],
          [1, 0, -5, 10, 80]
        ],
        "hardpoints": [{ "id": "hardpoint-1", "size": "small", "at": [0, 0, 0], "side": "top" }],
        "thrusters": [{ "id": "thruster-1", "part": "thruster-150", "at": [0, 0, 5] }]
      },
      "layout": {
        "parts": [{ "id": "coolant-1", "part": "coolant-100", "at": [0, 0, 0], "axes": "xyz" }],
        "mounts": [{ "id": "ciws-1", "part": "ciws-20", "hardpoint": "hardpoint-1", "turned": false }]
      },
      "config": { "lines": [], "powerOrder": [] }
    }
  ]
}
```

- **Tiles** are saved in rows along the ship: `[x, y, z, how many]`, with the thickness of the walls at the end if it isn't that of the hull. Here y is up and the nose points along -z, as in the rest of the code.
- **`part`** is an id from `src/sim/components/parts.ts`. Never change those ids, or saved ships that use them can't be read any more.
- **`version`** goes up when the format changes, so that old files can still be read. In version 1, hulls, layouts and configurations were saved one by one, each with a name of its own. `read.ts` makes ships of them, which are called what their hull was called. If one hull was used several times, every ship made of it is kept, and the others get their old names. The first time such an account is saved, the old file stays beside the new one as `designs-1.json`.

`src/sim/ships/blueprint.ts` describes every field.

## Where the code is

| File in `src/sim/ships/` | Job                                                                        |
| ------------------------ | -------------------------------------------------------------------------- |
| `tiles.ts`               | The grid                                                                   |
| `blueprint.ts`           | What is saved: a ship, with its hull, layout and configuration             |
| `read.ts`                | Reads files and messages, and refuses what makes no sense                  |
| `checks.ts`              | What is wrong with a design. The server spawns no ship with anything wrong |
| `config.ts`              | The configuration a new ship starts with                                   |
| `compile.ts`             | Works out a finished ship: its weight, toughness and components            |
| `echo.ts`                | How big a ship looks to a radar from each side                             |

| File in `src/client/editor/`                    | Job                                                 |
| ----------------------------------------------- | --------------------------------------------------- |
| `editorPanel.ts`                                | The page: the bar at the top, the tabs, the keys    |
| `workspace.ts`                                  | What is open, undo, and whether it is saved         |
| `hullMode.ts`, `layoutMode.ts`, `configMode.ts` | What the mouse and the keys do on each tab          |
| `hullEdit.ts`, `layoutEdit.ts`, `configEdit.ts` | The changes themselves. No mouse and no screen here |
| `hullSide.ts`, `layoutSide.ts`, `configPage.ts` | The keys and numbers beside the picture             |
| `viewport.ts`, `orbit.ts`, `editorScene.ts`     | The 3D picture and its camera                       |
| `palette.ts`                                    | The lists of components on the left                 |
| `openPage.ts`, `keyList.ts`                     | The OPEN page and the list of keys                  |

To add a component to the editor, add it to `parts.ts`. It then shows up in the lists by itself. Its numbers come from `src/client/partFacts.ts`.
