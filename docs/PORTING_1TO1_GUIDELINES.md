# Fresnel Engine — 1:1 Game Porting & Translation Guidelines

Standing engineering workflow for porting original games (e.g., Curbside, Tethered, Exo Genesis, Sign Off) onto **Fresnel Engine** (`/home/dmw/dev/fresnel-engine`).

---

## 1. Understand First, Talk It Out Before Implementing
Whenever starting a new 1:1 porting domain (police, NPCs, vehicle physics, environment, audio, missions, etc.):
1. **Read the original source code thoroughly** (logic, constants, equations, state machines, shaders, textures, and GLB assets) side-by-side against the current Fresnel Engine implementation.
2. **Do not write code yet.** Present a clear walkthrough explaining:
   - Exactly how the original system works under the hood.
   - Every discrepancy, bug, or missing detail in Fresnel Engine.
   - A proposed phased breakdown (one semantic version per milestone).
3. **Align with the user** on priorities and adjustments before beginning implementation.

---

## 2. Strict Repository & Asset Boundaries
- **Reference repositories are strictly read-only:** NEVER modify `/home/dmw/dev/curbside`, `/home/dmw/dev/tethered`, `/home/dmw/dev/exogenesis`, `/home/dmw/dev/signoff`, or `/home/dmw/dev/render-lab`.
- All engine code, demo code, tests, copied GLB/PNG/JSON assets, and documentation live strictly inside `/home/dmw/dev/fresnel-engine`.
- **Engine vs. Game split:**
  - Reusable rendering, physics, AI, audio, and asset systems belong in `src/` and must be exported from `src/index.ts`.
  - Game-specific content, maps, dialogue, HUD, and orchestration belong in `examples/<game>/`.

---

## 3. 1:1 Fidelity Standards
- **Match original math, constants, and state machines:** Port exact tunables, thresholds, cooldowns, curves, and edge cases rather than rough approximations that alter game feel.
- **Use real assets & zero placeholders:** Use the original GLBs, decals, textures, and procedural shaders (e.g., `CharacterBatch` GPU-skinned GLBs, all 25 `vehicles.glb` roots, `debris.glb`, `forest.glb`, `island.glb`, `props.glb`). Never ship wireframe markers or stick-figure stand-ins.
- **No silent fallbacks:** Verify every archetype, map, and shader hook is wired end-to-end (not dead code or silently falling back to a default).

---

## 4. Mandatory Verification & Release Gate (Every Phase / Version)
Every completed phase gets its own version bump (`vX.Y.Z`) and must pass **all** checks before tagging and pushing:

1. **Version Sync:** Bump `package.json`, then `npm run version:sync` (writes `src/version.ts`; HTML badges use
   `%VITE_APP_VERSION%` and asset cache-busting uses `ENGINE_VERSION`, so nothing else needs editing — a unit test
   fails if they drift).
2. **Tests & builds:** Write targeted unit tests in `tests/` for new formulas, state transitions and regressions
   (simulation changes: extend the seeded golden-snapshot tests). Then `npm run verify` (typecheck of engine, demos
   and tests; unit tests; library build; demo build) must pass with zero errors.
3. **Headless GPU verification & visual inspection:**
   - `npm run test:smoke` drives every demo with scripted input in headless Chromium on WebGPU (SwiftShader, via
     ANGLE-on-Vulkan) and on the WebGL 2 backend; it must report `all pages clean` (0 console/runtime errors, 0 WebGPU
     validation errors, 0 failed requests). Add `--shots=<dir>` to capture screenshots and look at them.
   - On a real GPU (e.g. Quadro P1000), additionally check frame time on the `phone` tier.
   - **Mobile (`?tier=phone`) budget gate:** keep Curbside `phone` tier under **`< 165 draws`** and **`< 310k tris`**.
4. **Git Release:** commit and push; `main` gets the release once CI is green. No git tags: the version lives in
   `package.json` / `ENGINE_VERSION` and the CHANGELOG entry.
