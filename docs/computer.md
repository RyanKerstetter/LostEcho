# The computer

Sensors only measure. The computer turns their numbers into a picture: which measurements belong together, where each thing is, where it is going, and whether it is a ship. Without a working computer, everything a ship's own sensors measure goes to waste.

## From directions to a position

One ship that hears or sees something knows only the **direction**, which the map draws as a band. It gets wider further out because the direction isn't exact.

When two or more ships notice the same thing, the bands cross and the computer works out a **position**. The dashed outline shows where the target probably is. It is long and thin when your ships are close together, because their lines are almost parallel. **Spread your ships out for better positions.**

The estimate gets better with every measurement, and it learns speed too. This is a Kalman filter, the usual method in real tracking systems.

## Is this the same ship as before?

A measurement says nothing about what it came from. For each one, the computer looks at every signal it knows and asks:

1. **Radar pattern.** Each radar has its own rhythm of pulses. Once heard, it is known again, even minutes later.
2. **Place.** Is it where that signal should be by now, given its last speed?
3. **Speed.** Does it come nearer or go away about as fast as that signal should?
4. **Size.** Is the echo about as strong?

Then it picks the pairs that fit best overall. So a ship that switches its radar off and on again is still S01. So is one that comes out from behind a rock where it was expected, or that turned round out of sight, if it could have got there.

These rules keep it from being fooled:

| Rule                                                                                       | Without it                                               |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| After a pause, a dot that never moved must be where it was                                 | One rock is taken for another, and seems to race along   |
| After a pause, a ship may have burned                                                      | Its old course is trusted too much                       |
| An echo that keeps still isn't a ship whose place is only roughly known                    | A ship jumps onto the nearest rock                       |
| Heat belongs to a dot that keeps still only after it lay in the same direction for a while | A rock is taken for the ship far behind it               |
| A ship being followed isn't moved because a radar pattern turns up elsewhere               | A ship jumps right across the map                        |
| A radar heard only once belongs to the ship that fits it best, not to the first found      | One ship gets another's radar, and a fourth name appears |
| Two signals noticed at the same moment are never the same thing                            | Ships that fly close together melt into one              |
| A new ship gets its name after 3 seconds. Until then it may turn out to be a known one     | One ship gets several names                              |

## Ship or rock?

Click a signal to see what gave it away:

| Evidence     | A rock never does this                                 |
| ------------ | ------------------------------------------------------ |
| SENT RADAR   | Its radar was heard                                    |
| EMITTED HEAT | An infrared camera saw it                              |
| MOVED        | Its speed is certain to be more than a measuring error |
| SEEN         | One of your ships came near enough to see what it is   |

With one tick it is a ship. With none it is taken for a rock, **so a ship that lies low looks like a rock**. It stays a ship once it has been found out, even if it stops.

A warm ship that keeps still shows up twice at first: as a direction, and as one of many dots. Your computer compares them for 6 to 12 seconds, until only one dot is left that the heat can come from. Only then does the target have a range.

## Why a course may still wander

A radar sweep comes every 2 seconds, and measures position to about 20 m but speed only along its line of sight. The sideways speed has to be worked out from several sweeps, so it takes a few seconds to settle, and lags behind a ship that is burning. The circle or outline shows how sure the computer is. A lock radar measures five times a second and settles all of this.

The screen doesn't jump with each correction. It glides to the new place: within a quarter of a second with a lock, and in about a second without one.

## Following a target that burns now and then

A ship that drifts and one that burns need different treatment. If the computer takes a drifting ship for one that may burn, it never gets its course exactly. If it takes a burning one for a drifting one, it aims where the ship won't be. And it can't know when an engine will start.

So with a lock it keeps **three guesses side by side**: the target drifts, it burns steadily, or it turns while it burns. Each measurement shows which of them fits, and that one gets a larger share. What you see is the average by share. This is an interacting multiple model filter, the usual method for following aircraft.

A lock radar also hears how fast the target comes nearer, to 1 m/s, from the pitch of its echo. The start or stop of a burn shows up there within a second or so.

## Where the code is

| File in `src/sim/computer/` | Job                                                     |
| --------------------------- | ------------------------------------------------------- |
| `picture.ts`                | What a team knows, and naming, joining and losing ships |
| `matching.ts`               | Which measurement belongs to which signal               |
| `estimate.ts`               | Turns echoes and directions into position and speed     |
| `lock.ts`                   | Turns the lock radar's measurements into movement       |
| `course.ts`                 | The three guesses about how a locked target moves       |
| `classify.ts`               | Ship or rock                                            |
| `target.ts`                 | Where a ship's target is by now                         |
| `contact.ts`                | What of all this is sent to the player                  |
