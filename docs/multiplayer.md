# Accounts and multiplayer

## Accounts

The first time you open the game, it asks for your name. That makes an account. There is no password: your browser gets a secret key, and logs you in with it from then on.

**The account belongs to that browser.** Another browser or computer starts a new one. If you clear the browser's data, there is no way back into the old one.

Your account keeps the ships you designed, your ships in the belt with their cargo, the rocks and stations you know there, your credits, your sandbox, and which ship you spawned last.

## The belt

BELT on the start page takes you into the asteroid belt that **everybody on this server shares**. There are no teams, no score and no end. [mining.md](mining.md) explains what to do there.

- **Everyone is on their own.** Another player is an unknown ship on your radar, like any other. You can shoot each other.
- **What is mined is gone for everyone.** But each player has to find and scan the rocks for themselves.
- **You can have 3 ships and a station there.** For now they are free. The first ship is a PROSPECTOR. ADD on the SHIPS page puts another one beside yours, and × takes one away. Neither works during a fight. If you lose them all, you get a new one somewhere else, and can add one in the place of a wreck.
- **It runs in real time**, and there is no developer mode.

**When you leave, your ships are safe.** They stay for a minute, so that a lost connection doesn't matter, and carry on with their orders. Then they are taken out of the belt. When you come back, they are in the same place, with the same speed, damage, hydrolox and cargo. In a fight, they stay until 2 minutes after the last shot, so leaving is no way out.

**Your station stays where it is.** It goes on with its jobs, and nothing can damage it until you are back. Nobody else can dock with it.

When the last player leaves, the belt stands still until somebody comes back.

You can only be in the belt in one window at a time. The newest one wins.

## Lobbies

1. Press CREATE LOBBY. The server makes a five-character code, and the address becomes `/?lobby=CODE`.
2. Pick what to play:
   - **SANDBOX** is for flying around and trying out ships. There is no score, and nobody wins.
   - **BATTLE** is a fight for the hill. Pick the ships from the menu and press ADD, up to 8 for each side. SAME SHIPS gives both sides the same ones, and DIFFERENT SHIPS has a list for each. The list shows how many there are of each. See [hill-and-ai.md](hill-and-ai.md#the-ships).
3. Someone else can type the code, or open that address. They can also do so later.
4. The host presses START. If they have a saved sandbox, that key says CONTINUE, and NEW starts another in its place.

EXIT, on every menu page, takes you back to the start.

If you start a battle alone, an AI plays the other side. Whoever joins later takes over its ships as they are.

## The sandbox

A belt of your own, as endless as the shared one, with up to 6 ships and 2 stations on each side. The first is the one you spawned last, or the brawler. The SHIPS page has the rest:

| Key | Does                                               |
| --- | -------------------------------------------------- |
| ADD | Puts the chosen ship beside yours, and you fly it  |
| ×   | Takes a ship away. The last one of your side stays |
| DEV | Turns on developer mode                            |

A guest is on the other side, and can add their own ships.

**Developer mode** lists the ships of both sides, and has more keys:

| Key            | Does                                                            |
| -------------- | --------------------------------------------------------------- |
| ADD ENEMY      | Puts the chosen ship about 8 km ahead of you, on the other side |
| An enemy's row | Puts you in control of that ship, and on its side               |
| TEAM           | Moves a ship to the other side                                  |
| REFILL         | Fills up hydrolox, water, ammunition and batteries              |

**To fight yourself**, give a ship its orders, click one of the other side and give that its orders too. No AI flies them: each just carries on with what you told it last. You see only what the side you are on knows.

Every player turns it on for themselves. It doesn't show enemies on the map: your computer still has to find them.

The sandbox belongs to the host. It is saved every 30 seconds, when the host leaves, and when the server stops: every ship, with its place, speed, damage, heat, hydrolox and cargo, the rocks each side knows, and what has been mined. While nobody is in it, time stands still.

## Dropping out

The page reconnects by itself, and reloading takes you back to your ships.

- In a battle, your ships carry on with their last orders while you are gone, and the other player is told. Guns that you switched on keep firing at a locked target. The AI doesn't step in.
- After 15 seconds, anyone with the code can take your seat. The host's seat in a sandbox is never given away.
- A lobby with nobody in it is forgotten after 5 minutes. A sandbox has been saved by then.

To play against yourself, join with the code in a second tab.

## What is saved, and where

Everything goes into the folder `data/`, or the one that `DATA_DIR` names:

```
accounts/
  3f9a…/              a folder for each player
    account.json      their name, and the ship they spawned last
    designs.json      the ships they designed, see ship-editor.md
    sandbox.json      their own belt and every ship in it
    belt.json         their ships in the shared belt, their credits, and the rocks they know
world/
  belt.json           the shared belt: its seed, its time, what was mined, and every station
```

To make a backup, copy that folder. Copy all of it at once: the ore in somebody's hold and the rock it came from are in different files, which are always saved together.

The shared belt is saved every 30 seconds, when its last player leaves, and when the server stops.

- **Nobody can log in with these files.** A folder's name follows from the key in the browser, but not the other way round.
- **A crash never leaves half a file.** New files are written under another name and then take the place of the old one.
- **Nothing is thrown away.** A damaged file is put aside with `.damaged` in its name. A design that this version of the game can't read stays in its file.
- **Old saves have to keep working.** If you change what is saved, make sure that the old form can still be read. `tests/sim/readDesigns.test.ts` and `tests/sim/sandbox.test.ts` check this. A sandbox from before the endless belt opens in that belt: its ships are kept, and its old rocks are gone. In a belt from before asteroids had classes, what was mined is forgotten, but every rock is where it was.

Battles are only kept in memory, so restarting the server ends them.

## Messages

Page and server talk over a WebSocket at `/ws`, in JSON. All messages are listed in `src/net/protocol.ts`.

| From the page                              | From the server                                                    |
| ------------------------------------------ | ------------------------------------------------------------------ |
| `hello`, `register`: who you are           | `account`: your name and designs. `nameless`: you have to register |
| `save`, `delete`: a design                 | `saved`, `deleted`, `notSaved`                                     |
| `belt`: takes you into the shared belt     | `match`: you are in, as with a lobby that starts                   |
| `create`, `mode`, `join`, `start`, `leave` | `lobby`: who is here. `refused`: why you couldn't join             |
| `command`: an order for one ship           | `match`: it has started                                            |
| `sandbox`: adds a ship, and so on          | `snapshot`: what your side knows, 10 times a second                |

Messages are compressed. A player gets about 2 KB a second for each of their ships, and 20 to 35 KB with every radar on, because the endless belt has hundreds of rocks within its reach. Known rocks, shells and ship designs are sent only once: a shell flies straight, so the page can work out the rest.

Between snapshots, the page works out where ships should be by now (`src/client/motion.ts`), so movement looks smooth.

## Safety

- Every message is checked before use, and anything odd is ignored. That goes for designs too: the server builds no ship that breaks the rules.
- You can only give orders to your own ships.
- What an asteroid is made of is only sent once you have scanned it, and its name and shape don't give it away.
- Enemy ships appear only as signals. Signals are numbered in the order they are found, so the number gives nothing away.
- How many credits somebody has, and what is in their station, is only sent to them.
- Of an enemy ship that you can see, you get only the outside: never what is in it, or how thick its walls are.
- Enemy shells are only sent once they are within 5 km of one of your ships. They get their own numbers too, so you can't count how much the enemy fires.
- One player can save up to 400 ships, and 4 MB in all. New accounts are limited to 20 a minute, so that nobody can fill up the disk.

## Playing on a network or the internet

`npm run lan` lets computers on your network join. Windows may ask you to allow Node through the firewall.

For the internet, run `npm run build` and `npm start` on a host that supports WebSockets. The server reads `HOST`, `PORT` and `DATA_DIR`, answers `GET /health`, and uses secure WebSockets when the page is on https.

- `DATA_DIR` has to be a folder that updates leave alone. The game writes nowhere else.
- Run a single copy of the server. The belt and the lobbies live in its memory, and two copies would overwrite each other's saves.
- Eight players with a station and three ships each, all mining with their radar on, take about a sixth of one processor core.
- To stop it, send SIGTERM. It then saves the belt and every sandbox. After a restart, players are logged in again by themselves. Those in the belt are back in it at once, and those in a sandbox go on with CREATE LOBBY and CONTINUE.
