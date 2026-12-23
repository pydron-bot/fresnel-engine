# What the simulation costs

`npm run bench:sim` times traffic, people, police, street scenes and DMS characters with nothing drawn, on Curbside's real maps. It takes about half a minute.

```sh
npm run bench:sim                                   # ms a step by system, garbage a step, a fingerprint of the result
npm run bench:sim -- --only=city --profile=/tmp/p   # and V8 CPU and heap profiles to open in Chrome DevTools
git worktree add /tmp/before origin/main && ln -s "$PWD/node_modules" /tmp/before/node_modules
npm run bench:sim -- --against=/tmp/before          # two checkouts, turn and turn about
```

Each scenario is a fixed script from a fixed seed. The fingerprint is made from the exact bits of everybody's place, speed and state, so with `--against` it says whether a change made for speed changed what happens. The command fails if it did.

## Before and after

Milliseconds a 60 Hz step, best of two runs, RC51 against the version with these changes. **Measured on a shared build machine (Xeon at 2.1 GHz, Node 22), not on a phone.** Compare the two columns with each other. Every fingerprint was the same.

| Scenario | System | RC51 | Now | |
|---|---|---|---|---|
| City, 96 moving and 54 parked cars, one shoved every 2 s | Traffic | 1.95 | 0.41 | −79 % |
| City on `phone`, 48 and 30 cars, 72 people | Traffic | 1.02 | 0.24 | −77 % |
| | People | 0.20 | 0.14 | −29 % |
| | All | 1.27 | 0.42 | −67 % |
| City, 96 and 54 cars, 120 people, four stars | Traffic | 2.17 | 0.72 | −67 % |
| | People | 0.49 | 0.35 | −29 % |
| | Police | 0.23 | 0.16 | −30 % |
| | All | 2.97 | 1.29 | −56 % |
| Northridge, 48 and 30 cars, 72 people | Traffic | 1.00 | 0.38 | −62 % |
| | All | 1.34 | 0.57 | −57 % |
| Eight DMS characters | Bodies | 1.30 | 1.14 | −12 % |

Garbage fell from 280–430 KB a step to 98–124 KB in the scenes with people, and from 667 KB to 82 KB for the eight bodies. These figures come and go by about a third from one run to the next. It is not nil: what is left is mostly numbers V8 boxes between functions. In the streets it goes on falling as the code warms up, to 20–30 KB a step on the phone street after two minutes of play. The eight bodies stay at about 65 KB.

## What was slow

* **Vehicles were object literals with accessors in them.** V8 kept each as a table of names, so every read of `x` was a look-up and every write made an object. They are instances of a class now. Check with `%HasFastProperties(agent)` under `node --allow-natives-syntax`.
* **Every driver read every car.** Places and headings are now side by side in typed arrays, and a car is touched only once it is known to be in reach.
* **Functions of hundreds of lines.** A rare branch in one threw away the compiled code for the whole. They are split by job.
* **`Math.hypot`** is a call on boxed numbers. `hypot2` and `hypot3` (`src/core/math2d.ts`) give the same bits several times as fast. `Math.sqrt(x * x + y * y)` does not: it differs in the last place about four times in ten, enough to change a long simulation.
* **A lane was looked for among every road.** `RoadGraph.edgesNear` looks through a grid of the map. `nearestLane` and cars finding their way back use it.
* **Emptying an array** (`length = 0`) gives its memory back, and filling it asks for it again. Lists refilled every step keep a count instead (`SpatialHash2D.gather`, Curbside's `Refilled`).

A change here should leave the fingerprints alone. If it is meant to change behaviour, keep it apart from the ones that are not.
