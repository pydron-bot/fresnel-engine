# Find the code behind a page

The address you opened tells you which build to follow. The [showcase inputs](../../vite.config.ts) pair each page with an HTML file. Follow its module script first. An example often sets a default before handing control to the engine.

| Question | Start here | Check |
| --- | --- | --- |
| Where does a package import land? | The exports in [package.json](../../package.json) and [the entry points](../reference/import-paths.md) | `npm run build` and `npm run test:package` |
| What is safe to rely on? | [Compatibility](../roadmap/compatibility.md) and [the API inventory](../../scripts/api/api.json) | `node scripts/api/build.mjs --check` |
| Where does a frame take shape? | [The game pipeline](../../src/webgpu/game/gamePipeline.ts) and [quality settings](../reference/quality.md) | Check both renderers. A backend label alone cannot prove a frame was drawn |
| Which Studio is open? | [Home](../../examples/studio/home.ts), [the scene editor](../../tools/editor/main.ts) or [the world editor](../../tools/editor/worldEditor.ts) | `node scripts/docs/studio-pages.mjs` |
| Who runs the game? | [Curbside’s page and session](../games/curbside-session.md) or [TETHER’s simulation and clients](../games/tether-match.md) | Reproduce in the game, including after leaving and returning |
| Why does a page or link disappear? | [The documentation index](../site.json) and [the reader](../../scripts/docs/build.mjs) | `npm run docs:sync` and `npm run test:docs` |

## Choose the smallest useful check

A deterministic rule belongs in a unit test. A file format also needs an old file opening successfully and a broken file refusing to load without damaging the current work. A control needs a browser test that operates it and checks the result. A visible change needs a picture from the same camera and lighting on both sides.

Run `npm run typecheck` and `npm test` from the root for wider coverage. [The checks](../roadmap/support.md) distinguish automated coverage from device checks. A passing software renderer cannot establish a phone’s frame budget.
