# What is left before Fresnel 9.0

Review of the RC120 source at `2a7142302`, 1 January 2027.
[Release conditions](production-plan.md#90-stable-decision) · [Request list](requested-features.md) · [Device matrix](support.md#devices)

**Hold the stable release.** The two mobile routes, sustained hardware results, and evidence for the exact candidate across upgrade and rollback matter more than adding another feature. Keep the original Curbside available. “Before” below means a release condition. “Later” keeps an item on the request list without making 9.0 wait for it. “Drop” retires a proposed approach or a completed tracking item.

## Package and game dependencies

[All names, entry points, kinds, source files and lines](nine-api.md). The compiler resolved aliases and direct imports to the declarations in the [published inventory](../../scripts/api/api.json). It counted references in source, including optional paths and tools. A name can be in more than one game or entry. For example, `snowSparkle` has two public spellings.

| Source tree | Function spellings | Other value spellings | Before |
| --- | ---: | ---: | --- |
| Curbside | 20 | 20 | Check the weather, traction and body pipeline on the release drive. Exercise the optional fracture, snow and foliage paths separately. |
| TETHER | 3 | 3 | Keep the weather switch, ghosts, positional sound and capture working in a match and after restarting. |
| Night Drive | 12 | 4 | Keep the study pinned to its tested build. Identify animal, vehicle, camera, street and vegetation experiments in the release notes. |
| Storm Rescue | 7 | 11 | Test sound, biome, glass and weathering against the packed build away from the repository. This is the independent consumer. |

- **Before** — pin the build each game consumes and disclose the dependencies in the release notes. Exercise them in the game checks on the final candidate. Keep the [compatibility promise](compatibility.md) for supported exports. Compare signatures as well as names. The automated inventory cannot tell if changing an argument broke a caller.
- **Later** — promote individual names only after documenting the contract, limits, examples and compatibility tests. Game use by itself does not grant support. For each row in the linked inventory, retaining and testing current use is due before release, promotion can wait.
- **Drop** — a removal round for 9.0. There are zero public declaration deprecations and zero records in [changes.json](../../scripts/api/changes.json), hence no deadline for callers. The warning helper is infrastructure. After 9.0 a supported export deprecated in 9.x can go no earlier than a major release, with the replacement and date recorded first.

## Skipped checks

- **Drop the mirror requirement for the assault map only.** [The mirror check](../../tests/tethered/map.test.ts#L37) is conditional on the map having no assault stages. [Deepcut Station](../../examples/tethered/src/sim/map.ts#L1427) deliberately gives attackers and defenders different routes. Keep the guard and the other reachability and objective checks. This is the single skip seen on Node 24.
- **Before** — keep [Copy as TypeScript](../../tests/tethered/editor.test.ts#L163) running on a Node version that provides `stripTypeScriptTypes`. It skips on older runtimes. Use the release Node version when counting results. Calls to `skip()` on mission timelines skip dialogue, not tests.
