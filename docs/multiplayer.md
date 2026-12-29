# Multiplayer

## Lobbies

1. The host presses CREATE LOBBY. The server makes a five-character code, and the address becomes `/?lobby=CODE`.
2. The other player types the code, or opens that address. They join at once.
3. The host presses START MATCH.

If the host starts alone, an AI plays the other side. See [hill-and-ai.md](hill-and-ai.md). Someone can still join with the code, and they take over its ships as they are.

## Dropping out

The page reconnects by itself, and reloading takes you back to your ships. The browser tab keeps a secret key that proves the seat is yours. A new tab doesn't have it, so joining there makes you the other player.

- Your ships carry on with their last orders while you are gone, and the other player is told. Guns that you switched on keep firing at a locked target. The AI doesn't step in.
- After 15 seconds, anyone with the code can take your seat.
- A lobby with nobody in it is forgotten after 5 minutes.

Matches are kept only in memory, so restarting the server ends them.

## Messages

Page and server talk over a WebSocket at `/ws`, in JSON. All messages are listed in `src/net/protocol.ts`.

| From the page                      | From the server                                     |
| ---------------------------------- | --------------------------------------------------- |
| `create`, `join`, `start`, `leave` | `lobby`: who is here                                |
| `command`: an order for one ship   | `match`: it has started                             |
|                                    | `snapshot`: what your side knows, 10 times a second |
|                                    | `refused`: why you couldn't join                    |

Messages are compressed. A player needs about 2 KB a second when it is quiet, 7 KB with every radar on, and 20 KB in a battle, with peaks of twice that. Rocks and shells are sent only once: a shell flies straight, so the page can work out the rest.

Between snapshots, the page works out where ships should be by now (`src/client/motion.ts`), so movement looks smooth.

## Safety

- Every message is checked before use, and anything odd is ignored.
- You can only give orders to your own ships.
- Enemy ships appear only as signals. Signals are numbered in the order they are found, so the number gives nothing away.
- Enemy shells are only sent once they are within 5 km of one of your ships. They get their own numbers too, so you can't count how much the enemy fires.

## Playing on a network or the internet

`npm run lan` lets computers on your network join. Windows may ask you to allow Node through the firewall.

For the internet, run `npm run build` and `npm start` on a host that supports WebSockets. The server reads `HOST` and `PORT`, answers `GET /health`, and uses secure WebSockets when the page is on https. Run a single copy of it, since lobbies live in its memory.
