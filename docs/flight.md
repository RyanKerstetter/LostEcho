# Flight

There is no air, so nothing slows you down. If you burn for a minute, you keep that speed until you burn the other way.

## Thrusters

All thrusters are chemical rockets that burn liquid hydrogen with liquid oxygen. How hard they push you follows from their thrust and the weight of the ship: twice the weight, half the acceleration. A brawler has four, and each gives it 0.5 g, so all four give 1.9 g. Switch them on and off on the THRUSTERS page.

## Hydrolox

**Hydrolox** is liquid hydrogen and liquid oxygen, LH2 and LOX for short. It is what the upper stages of large real rockets burn, and it can be made out of ice: see [stations.md](stations.md#industry).

How much you can still change your speed is your **delta-v**, or ΔV on the screen. Δ is the Greek letter for a difference, and v is speed. It is at the top of the FLIGHT page, and in more detail on the THRUSTERS page. Speeding up to 500 m/s and stopping again takes 1000 m/s of it. Going faster than that gets you there sooner, but costs more.

| Ship                          | Hydrolox | ΔV       | Burns with all engines |
| ----------------------------- | -------- | -------- | ---------------------- |
| Brawler                       | 80 t     | 3520 m/s | 2 minutes              |
| Prospector, empty             | 80 t     | 3350 m/s | 2 minutes              |
| Prospector, with 240 t of ore | 80 t     | 860 m/s  | 2 minutes              |

- **The lighter the ship, the more you get out of each tonne.** That is why the last of it takes you furthest, and why a full hold is so expensive.
- **A thruster empties its own tank first**, and then takes from the fullest of the others. The configuration says which tank is whose.
- You are warned when it runs low, when you go too fast to be able to stop, and when it is gone. In developer mode, REFILL on the SHIPS page fills everything up again.

The autopilot is careful with it. On AUTO, a trip uses no more than half of your delta-v, so that you can get back again. An INTERCEPT uses up to half of it to speed up. If you set the trip yourself, it may use nearly all, as long as the ship can still stop. See [the trip to a waypoint](#the-trip-to-a-waypoint).

The engines swivel by themselves, so running one or two doesn't spin the ship.

## Turning

**Where the ship points and where it is going are two different things.** Turning only moves the nose. The ship keeps drifting the way it was going until the thrusters push it another way. The NOSE keys choose where the nose points:

| Key      | The nose                                                             | Use it to                 |
| -------- | -------------------------------------------------------------------- | ------------------------- |
| HOLD     | Stays where you put it                                               | Turn by hand (right drag) |
| FORWARD  | Points the way you are moving                                        | Go faster                 |
| BACKWARD | Points against the way you are moving                                | Slow down                 |
| WAYPOINT | Points at the waypoint                                               | Set off towards it        |
| TARGET   | Points at your target, or where shells will meet it if that is known | Aim autocannons, railguns |
| ROCK     | Points at the rock you picked with AIM LASERS                        | Mine                      |
| SUN      | Turns the solar panels to the sun. Only on ships that have some      | Get the most electricity  |

A brawler turns right round in about 14 seconds. How fast another ship turns depends on its gyros, and on how heavy and how long it is.

## The view

The view belongs to you, not to the ship. It stays level with the belt, and the ship turning never moves it. Left drag looks around. Right drag turns the ship and takes the view along. The LOOK keys turn the view to where the ship points, or to the target.

The green W shows where the nose is now, and the purple cross where it is turning to. The cross is always there: under the W once the ship points that way, and at the edge of the view when that is somewhere you are not looking. The small green circle shows the way you are moving, or, with a cross in it, the opposite way.

An enemy ship is drawn once one of your ships is within 5 km of it with a clear line of sight. In front of a rock it is harder to make out, and has to be within 2 km.

## Autopilot

The AUTOPILOT page decides how the ship flies itself.

| Key       | What it does                                                                              |
| --------- | ----------------------------------------------------------------------------------------- |
| GO TO WPT | Flies to the waypoint. STOP THERE or FLY THROUGH decides the end                          |
| INTERCEPT | Catches up with the target, matches its speed at the KEEP AT distance, and shoots         |
| FLYBY     | Races past the target at SPEED, at the PASS AT distance, with every gun on it. Then again |
| EVADE     | Dodges: burns sideways, keeps changing direction, and cuts the engines at random          |
| FULL STOP | Brakes to a standstill                                                                    |

NEXT picks the nearest enemy as the target, and then the next. LOOK AT turns the view to it. LOCK points the lock radar at it, and DROP lets it go. Below them are its range, direction, closing speed, height, speed, the time until you could meet it, and the chance that a shell hits.

INTERCEPT and FLYBY free the guns and, within 24 km, switch the lock radar on. They need to know where the target is, so a direction alone isn't enough.

The autopilot burns, turns round, and brakes at the last moment it still can. When you move the waypoint, change the speed or pick another mode on the way, it plans again from where it is and how fast it is going. Turning the ship or pressing a thruster key takes back control. If the ship can't turn or push any more, it switches itself off.

It steers around rocks that your team has seen, and slows down for a tight bend round one. To keep clear of a rock it only leans over a little while it goes on burning or braking. A waypoint moves clear by itself if a rock turns up there. It can't avoid rocks nobody has seen yet, so watch for "ROCK AHEAD". It doesn't care who sees your engines.

With STOP THERE it stops within 100 m of the waypoint. **It can only shoot past if you set or drag the waypoint closer than it can stop**: at 300 m/s that takes a brawler about 6 km, and at 500 m/s about 13 km, because it has to turn round first. No autopilot can help that. It then comes back by the shortest way. The autopilot knows what each ship can do, and brakes earlier with a slow one.

### The trip to a waypoint

SPEED, TIME and ΔV say how the autopilot will fly there: how fast at most, how long it takes, and how much delta-v it costs. They are worked out as soon as there is a waypoint, and on the way they show what is left.

**Change one, and the others follow.** Less time means more speed and more delta-v. **AUTO** leaves it to the autopilot, which goes as fast as it can and still keeps half of the delta-v for the way back.

- **−** and **+** go in round steps. They are grey when the ship can't go any slower or faster.
- **ΔV turns yellow** when there won't be enough left to come back.
- What you set stays until you change it, also for the next waypoint. It is kept as a speed.
- The numbers are right to within a few percent. Going round rocks takes a little longer, and isn't counted.

### Intercept or flyby?

- **Intercept** keeps you beside the target, so the guns fire for a long time. Before that you must brake, with your tail to the enemy and your engines glowing at them. If the enemy aims at you or hits you when you are about to come within 5 km, the ship leaves the braking for later, turns its nose to them and shoots back. Without a loaded autocannon it just goes on braking.
- **Flyby** shoots while you race past and are difficult to hit. **The nose comes first**: from the moment that your guns can hit the target, it stays on the target until they no longer can. Meanwhile the ship only corrects its course as far as it can without turning away, up to 1.5 degrees. So against a target that keeps burning, it passes at another speed and distance than you set. It gets those right further out, and near the target it would rather come in up to half as fast again than turn its tail to slow down.

A target that brakes hard while you are rushing at it makes you shoot past, because your brakes are no better than its own. The autopilot then turns round and comes back.

## Rocks

Rocks don't move. The shared belt and every sandbox are endless: see [mining.md](mining.md#the-belt). A battle has a small belt of its own, 55 km across: about 35 mountains, 800 m to 4.4 km across, and 160 smaller rocks down to the size of a ship. All of those lie within 2 km of the centre line. Hitting one above 2 m/s does damage, and a fast hit destroys the ship.

Click a rock on the map to see where it is and how high. SET WPT puts a waypoint right in front of it, 120 m from its surface and at its height. Drag the waypoint to the side you want, for example behind the rock as seen from the enemy.

## Where the code is

| File in `src/sim/systems/` | Job                                          |
| -------------------------- | -------------------------------------------- |
| `thrusters.ts`             | Thrust, and what is left in the tanks        |
| `gyros.ts`                 | Turning                                      |
| `navigation.ts`            | The NOSE keys and every autopilot mode       |
| `steering.ts`              | Flying to a moving place, and around rocks   |
| `trip.ts`                  | How long a trip takes, and what it costs     |
| `intercept.ts`             | Where and when a moving target can be caught |
| `collisions.ts`            | Running into rocks and stations              |

The belt of a battle is made in `src/sim/belt.ts`, and the endless one in `src/sim/openBelt.ts`. The view is in `src/client/flight/`.

## Left out on purpose

- The sun and rocks have no gravity. For a trip of a few hundred kilometres it would hardly be noticeable.
- Ships pass through each other. Only stations are solid.
