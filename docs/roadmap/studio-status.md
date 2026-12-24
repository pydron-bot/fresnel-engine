# Studio work log

## 10.1 · Viewport and handling

Four tests in `tests/studioShell.test.ts` passed, including the actual cornering simulation, cross-tile moves, hierarchy duplication and history after reopening. The examples type-check passed. The standalone Studio build initially lacked the Vite declarations for GLB URLs and the environment. With those included, `npm run build:studio` passed. Browser checks are running. The new page is still being connected.

## 10.1 · Started

Working from `7ca33f8`. The project store already records reversible changes across documents. The shell will use that history, keep the project manager for file operations and open specialist editors through StudioSync. Vehicle presets will come from Curbside’s read-only table. A preset changes the driving model, leaving the artist’s mesh intact.

The locked offline install passed on Node 24. Tests and screenshots are still to come. No release changes.
