# Game feel

Asked for on December 31, 2026, after a list of nine classic tricks that make a game fair, quick to answer and easy to read. The logic is in `src/experimental/gameFeel` (`gameFeel` in `fresnel-engine/experimental`): no graphics, no downloads, the same result for the same input. A page to feel each one switched off and on comes next.

| Trick | In the engine | What is left to the game |
| --- | --- | --- |
| Teaching without pop-ups | `FirstLessons`: words only for the one lesson a player doesn't get | A first minute whose layout teaches: a low step before a gap, a gap that forgives |
| Late and early jumps | `JumpHelp`: 0.1 s after the ledge, 0.12 s before the ground | – |
| A press a moment too soon | `KeptPress`: waits 0.3 s for its chance, then acts once. Curbside's doors use it: press while running up to a car | – |
| Blows with weight | `HitPause`: 0.03 to 0.08 s, the same at any frame rate; the shake is in the cameras already | Not under quick fire, and a switch in Settings |
| Attacks that are announced | `Telegraph`: warning, strike, recover | A pose, a light and a sound for the warning |
| The screen in the world | `gaugeLights`: a value as a row of lights on the thing itself | Where it sits. A plain number stays as an option, for those who can't read the lights |
| Chance that feels fair | `FairChance`: as many hits as it says, without long dry spells; `atMost` for a sure one | Save `misses`. If odds are shown, they are the average |
| Leading the eye | `contrastRatio`: 3 or more for what can be used | Lamps, rails and floor lines that run to the goal |
| Trusting the player | `FirstLessons` and `LostHelp` stay silent for those who don't need them | No text that gives the answer away |
| Yellow paint after all | `LostHelp`: nothing for 20 s, then a slow, growing hint | What glows: the ledge, the door, the handle |

## In the games

After the engine list, one game at a time, with a before and after to try. Nothing changes in a game without that.

| Game | First candidates |
| --- | --- |
| Curbside City | A hold for a heavy crash and a hard punch; police that show a ram before it comes; finds by `FairChance`; a hint on the job's goal only for the lost |
| TETHER | It has the jump help (0.1 and 0.12 s). A hold for heavy blows; `LostHelp` on the next anchor |
| Storm Rescue | `FirstLessons` in place of the opening text; the lighthouse beam as the line to the goal |
| Night drive | Fuel, speed and lights read from the dashboard alone in the inside view |
| Mơ | `LostHelp` and `FirstLessons` in the puzzles. The two lights are never the hint |
