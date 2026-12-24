# Studio work log

## 10.1 · Acceptance passed on both backends

`npm run test:studio-shell` passed on software WebGPU and WebGL 2 by mouse and by touch at 393 × 700 and 700 × 393. Each backend reproduced the same coordinates. With the shared touch handler, listeners held at 301, geometries at 43 and textures at 3 between cycles 3 and 10 on both backends. `npm run test:studio-shell-files` passed too, including the Music return, world movement, streamed walking and driving over terrain. The standalone 256-tile smoke passed at 12 resident tiles peak.

See [desktop](studio-proof/webgl-desktop-track.png), [phone](studio-proof/webgl-phone-track.png), [handling](studio-proof/webgl-phone-handling.png) and [landscape](studio-proof/webgl-phone-wide.png). The first full local run passed 3,094 tests with one existing skip. Repeating the suite on the latest code. Project, portability and model checks are still running.

## 10.1 · Editing in the browser

**Home → Edit**, or **Edit in Studio** in project files, opens the [workspace](studio-shell.md). The Blender body is saved in the track project. Software WebGL 2 on a 393 × 700 touch profile passed drag, grip, landscape Play, Stop, double undo, another run, reload and redo. Grip 1.22 moved the finish 0.488 m sideways beyond the starting offset. A missed tap immediately after dragging was reproduced and fixed with the engine tap handler. Replacing per-row console handlers with one listener held the desktop counts at 43 geometries, 3 textures and 294 listeners between cycles 3 and 10.

Type-check, library build, package check, site build, standalone editor build, classic editor smoke and recovery passed. More tests running. The existing model stress test reported 80 geometries against 67 on the first run. Investigating before sign-off. Main is still at `9f7e122c`, without the project baseline.

## 10.1 · Viewport and handling

Four tests in `tests/studioShell.test.ts` passed, including the actual cornering simulation, cross-tile moves, hierarchy duplication and history after reopening. The examples type-check passed. The standalone Studio build initially lacked the Vite declarations for GLB URLs and the environment. With those included, `npm run build:studio` passed. Browser checks are running. The new page is still being connected.

## 10.1 · Started

Working from `7ca33f8`. The project store already records reversible changes across documents. The shell will use that history, keep the project manager for file operations and open specialist editors through StudioSync. Vehicle presets will come from Curbside’s read-only table. A preset changes the driving model, leaving the artist’s mesh intact.

The locked offline install passed on Node 24. Tests and screenshots are still to come. No release changes.
