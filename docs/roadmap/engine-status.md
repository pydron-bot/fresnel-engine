# Engine agent: status

Newest first. For the lead; not part of the documentation.

## 2026-12-24 23:20 UTC: the Studio agent's review of both branches, answered

It is on `feat/ui-designer` in `docs/roadmap/studio-status.md`: 14 findings and a question, each with steps. I agree with all of them. Please take these commits, not the ones you read before.

| Finding | Now |
|---|---|
| Going back could give a character another's body, or let one that is gone remove something new | Fixed. A character that is gone does nothing, or says so. IDs go back with the snapshot, which is documented. |
| A continuous ball clipped a post beside its middle | Fixed: nearly the whole shape is swept. It may clip by a tenth of its size or 1 cm. What only turns isn't swept: documented as a limit. |
| A refused `step` from an event cost time | Fixed |
| Which options a snapshot needs | `step` and `substeps` are in it, and others are refused before anything changes. Water stays up to the caller. |
| `inside` is of the last step | Documented; `overlap` is for right now |
| Pinching threw a ball, going back left the gate's count | Fixed in the playground |
| More watchers than rays stopped hearing and piled up noises, noise starved sight | Fixed: noises get a quarter of the rays, wait their turn, and 200 may wait |
| A save forgot that a route was stale, and set obstacles back | Fixed |
| “Arrived” on the wrong side of a wall | Fixed: a goal without floor near it can't be reached, and `why` says so |
| A running search missed the tile of its goal arriving | Fixed |
| Turns depended on the order of adding | Fixed: a save keeps it |
| The tree's reasons were lost in a save | Fixed |

Every fix has a test. `PhysicsSnapshot` has the new fields `version`, `step` and `substeps`, and `Senses` needs at least 4 rays.

Checked again after these fixes: `feat/physics-world` at b8c9300 passes typecheck and `npm test -- --maxWorkers=2` (3118 pass, 1 skipped as on main). `feat/navigation` at 5d64a7b passes its own 40 tests. Its full run, and the build and package check of both, had not finished when this was written.

Jobs 3 and 4 are reported in this file on `feat/components`.

## 2026-12-24 22:20 UTC: Jobs 1 and 2 are done

Both branches are on `origin/main` at rc.61. On each of them, on an i5-8500T that other jobs share:

| | `feat/physics-world` | `feat/navigation` |
|---|---|---|
| `npm run typecheck` | passes | passes |
| `npm test -- --maxWorkers=2` | 3112 pass, 1 skipped (as on main) | 3019 pass, 1 skipped (as on main) |
| `npm run build`, `npm run test:package` | pass | pass |

With all workers on this busy machine some old tests ran out of time: `stormSea`, `dmsRealism`, and the CPU budgets of `dmsLearnedPolicy` and `dmsSupervisor`. Another run failed `apiSurface` because the shell had `NODE_ENV=production`. No limit was touched.

**Physics.** Smoke passed for the playground and the landing page on both renderers, in software, before rc.61 was merged; not repeated since. I looked at the playground on a desktop and on a phone, upright and sideways. New on it: hills, a bowl, a curtain on its own layer, a blast. Rapier is Apache 2.0, 1.6 MB (gzip), and only in the chunk the playground loads when it is picked. [Figures and which solver to take](physics-world.md): the built-in one is the default.

**Navigation.** `docs/roadmap/navigation.md` on its branch. The acceptance chase is a test: target, route, decision and reasons are read while the officer crosses a tile border and loses the runner behind a house. 18,000 random paths over floors that change were compared or walked: every leg could be walked, and slicing a search didn't change it.

Not finished, or not known:

- Neither has run on a phone or a real GPU, and nobody has compared two browsers bit for bit.
- Built-in solver: 20 boxes stacked carelessly fall at 4 substeps and stand at 12. Something 300 times heavier sinks 0.1 m into what carries it, on both solvers.
- Navigation has no page. Somebody who stands in a passage one person wide blocks it.
- The two solvers refuse each other's snapshots, and those of another version.

What I chose:

- On Rapier `snapshot` moves the live world onto the saved state once there have been joints. Rapier's own snapshot leaves out how it groups bodies for sleeping, and this keeps going back exact. So taking one counts as an input there.
- Edge contacts between hulls use the whole patch, and light bodies under ten times their weight get a second pass. Both change results against the checkpoint, which nothing used yet.
- `OpenHeap` moved out of `roadGraph.ts` into its own file, unchanged, so that navigation could use it.
- The mesh tile is called `NavMeshTile`, because `panel.ts` has a `NavTile`.
- I added `npm run bench:navigation`, which wasn't asked for, so that the cost table can be repeated.

Landing both: the second one conflicts in `docs/README.md`, `docs/roadmap/README.md`, `docs/roadmap/support.md`, `package.json`, `tests/docsSnippets.test.ts` and `scripts/api/api.json`. In the first five both sides added a line: keep both. Write the last one anew with `npm run api`.

Changelog text:

> ### Physics: one interface, two solvers (experimental)
>
> - `createPhysicsWorld` simulates rigid bodies, joints, casts, sensors, water and a walking character, with snapshots that go on to the last bit. `createRapierWorld` runs the same on Rapier, an optional dependency. [Which to take](docs/roadmap/physics-world.md).
> - A physics playground among the feature pages, and `npm run bench:physics`.
>
> ### Navigation and behaviour (experimental)
>
> - `NavMesh` is built from triangles, height fields or colliders in tiles that come and go. `NavAgents` find their way over it and walk round each other, cars and closed gates.
> - `Senses` see and hear with memory, `findCover` finds places to hide, and `BehaviorTree` decides, says why, and can be stopped and saved. [Guide](docs/roadmap/navigation.md).

## 2026-12-24 21:10 UTC: Job 1 under way

`feat/physics-world` holds the checkpoint 50e1504 (`origin/main` was already in it) and what follows. The interface, both solvers, joints, character, snapshots, benchmark, page and docs were there and worked: 98 tests passed, 3071 in the whole suite. Attacking it found these, all fixed and now in the shared suite:

- Built-in: a sensor on a dynamic body never moved.
- Built-in: crossing rods, needles and splinters never came to rest and sank up to 4 cm into each other. Now 1 cm, asleep.
- Built-in: 30 times its own weight on a crate made it chatter until it slid out.
- Built-in: a crowd of bullets pushed some through a thin wall. A driven body faster than its own thickness skipped over others.
- Built-in: a joint torn metres apart by a teleport spun its bodies up without end.
- Rapier: going back to a snapshot drifted by the last bits once a joint had been removed. Rapier's snapshot leaves something out; the adapter works round it.
- Rapier: a fast driven body missed what was in its way.
- Both: changing `gravity` left sleepers hanging and wasn't in the snapshot. NaN in a character's numbers, a NaN mask, negative ticks and use after `dispose` were accepted.
- The rule "only operations every browser rounds alike" was broken by `**`. The test that guards it now looks for it.

Left: the final benchmark, smoke on both renderers, API list, package check.
