# Engine agent: status

Newest first. For the lead; not part of the documentation.

## 2026-12-24 21:30 UTC: Job 1 under way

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
