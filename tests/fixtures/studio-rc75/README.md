# Studio compatibility samples

These files came from a detached checkout of main at 9a26bbe4 (9.0.0-rc.75). Keep them as earlier-release input. The new reader never writes these files.

- `save.json.gz` holds the 20 project storage rows produced by a MemoryProjectBackend. An asset row has its bytes in base64 and a true third column. The remaining fields hold the project and document IDs, three player payloads from prepareGame with each start selected, and a checkpoint after choosing the second reply and advancing half a second.
- `project.zip` is writeProjectArchive on the same save after the second commit moved the lamp from x = 5 to x = 8. Its mission uses sampleMission with an embedded two-sample recording. Its world has a shared HUD and a marker on the eastern tile.
- `pier.fworld` is the standalone world export from the same two tiles and spawn.
- `library.zip` is packLibrary on the HUD, version 1.2.3, written with writeProjectArchive.

Run `npm test -- tests/studioRelease.test.ts` for resume, undo, import, publish, re-export and library checks.
