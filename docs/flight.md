# Flight

There is no air, so nothing slows you down. If you burn for a minute, you keep that speed until you burn the other way.

## Thrusters

A brawler has four chemical rockets. Each gives 0.5 g, so all four give 2 g. Switch them on and off on the THRUSTERS page.

Fuel never runs low, so there is no limit to how much you can change your speed. A thruster whose tank has been shot away stops all the same.

The engines swivel by themselves, so running one or two doesn't spin the ship.

## Turning

**Where the ship points and where it is going are two different things.** Turning only moves the nose. The ship keeps drifting the way it was going until the thrusters push it another way. The NOSE keys choose where the nose points:

| Key      | The nose                                                                   | Use it to                 |
| -------- | -------------------------------------------------------------------------- | ------------------------- |
| HOLD     | Stays where you put it                                                     | Turn by hand (right drag) |
| FORWARD  | Points the way you are moving                                              | Go faster                 |
| BACKWARD | Points against the way you are moving                                      | Slow down                 |
| WAYPOINT | Points at the waypoint                                                     | Set off towards it        |
| TARGET   | Points at your target. With a lock, at the place where shells will meet it | Aim the autocannons       |

Turning right round takes about 14 seconds. Rolling is quicker.

## The view

The view belongs to you, not to the ship. It stays level with the belt, and the ship turning never moves it. Left drag looks around. Right drag turns the ship and takes the view along. The LOOK keys turn the view to where the ship points, or to the target.

The green W shows where the nose is now, and the purple cross where it is turning to. The small green circle shows the way you are moving, or, with a cross in it, the opposite way.

An enemy ship is drawn once one of your ships is within 5 km of it with a clear line of sight. In front of a rock it is harder to make out, and has to be within 2 km.

## Autopilot

The AUTOPILOT page decides how the ship flies itself.

| Key       | What it does                                                                              |
| --------- | ----------------------------------------------------------------------------------------- |
| GO TO WPT | Flies to the waypoint, no faster than SPEED. STOP THERE or FLY THROUGH decides the end    |
| INTERCEPT | Catches up with the target, matches its speed at the KEEP AT distance, and shoots         |
| FLYBY     | Races past the target at SPEED, at the PASS AT distance, with every gun on it. Then again |
| EVADE     | Dodges: burns sideways, keeps changing direction, and cuts the engines at random          |
| FULL STOP | Brakes to a standstill                                                                    |

NEXT picks the nearest enemy as the target, and then the next. LOOK AT turns the view to it. LOCK points the lock radar at it, and DROP lets it go. Below them are its range, direction, closing speed, height, speed, the time until you could meet it, and the chance that a shell hits.

INTERCEPT and FLYBY free the guns and, within 12 km, switch the lock radar on. They need to know where the target is, so a direction alone isn't enough.

The autopilot burns, turns round, and brakes at the last moment it still can. Turning the ship or pressing a thruster key takes back control. If the ship can't turn or push any more, it switches itself off.

It steers around rocks that your team has seen, and slows down for a tight bend round one. To keep clear of a rock it only leans over a little while it goes on burning or braking. A waypoint moves clear by itself if a rock turns up there. It can't avoid rocks nobody has seen yet, so watch for "ROCK AHEAD". It doesn't care who sees your engines.

With STOP THERE it stops within 100 m of the waypoint. It can only shoot past if you set or drag the waypoint closer than it can stop: at 300 m/s that takes about 6 km, and at 500 m/s about 13 km, because it has to turn round first.

### Intercept or flyby?

- **Intercept** keeps you beside the target, so the guns fire for a long time. Before that you must brake, with your tail to the enemy and your engines glowing at them.
- **Flyby** gives a short, hard burst while you are difficult to hit, and never shows your tail on the way in.

A target that brakes hard while you are rushing at it makes you shoot past, because your brakes are no better than its own. The autopilot then turns round and comes back.

## Rocks

Rocks don't move. Every match has a new belt: about 35 mountains, 800 m to 4.4 km across, and 160 smaller rocks down to the size of a ship. All lie within 2 km of the centre line. Hitting one above 2 m/s does damage, and a fast hit destroys the ship.

Click a rock on the map to see where it is and how high. SET WPT puts a waypoint right in front of it, at its height. Drag the waypoint to the side you want, for example behind the rock as seen from the enemy.

## Where the code is

| File in `src/sim/systems/` | Job                                          |
| -------------------------- | -------------------------------------------- |
| `thrusters.ts`             | Thrust                                       |
| `gyros.ts`                 | Turning                                      |
| `navigation.ts`            | The NOSE keys and every autopilot mode       |
| `steering.ts`              | Flying to a moving place, and around rocks   |
| `intercept.ts`             | Where and when a moving target can be caught |
| `collisions.ts`            | Running into rocks                           |

The belt is made in `src/sim/belt.ts`. The view is in `src/client/flight/`.

## Left out on purpose

- The sun and rocks have no gravity. In a fight this small it wouldn't be noticeable.
- Ships pass through each other.
