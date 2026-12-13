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

1. **Version Sync:** Update version strings in `package.json`, `examples/index.html`, `examples/<game>/index.html`, and the demo's `DebugDiagnostics` / asset cache-bust config.
2. **Unit Tests & Production Build:**
   - Write targeted unit tests in `tests/` covering the new formulas, state transitions, and regressions.
   - Run `npm run typecheck && npm run build:demo && npm test` with 100% passing.
3. **Real GPU Verification & Visual Inspection (Quadro P1000):**
   - Because `tsc --noEmit` only checks `src/` while Vite bundles `examples/`, always run a headless Chrome CDP verification pass against `vite preview` with Vulkan/NVIDIA GPU enabled (`VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json`, `node --experimental-websocket`).
   - Verify **`0` console/runtime/WebGL errors** (catches TDZ errors, missing bindings, and shader compile issues).
   - **Mobile (`?tier=phone`) 60 fps Budget Gate:** Keep Curbside `phone` tier under **`< 165 draws`** and **`< 310k tris`**.
   - **Visual inspection:** Capture and inspect screenshots of the new features in action before shipping.
4. **Git Release:**
   - `git add -A && git commit -m "vX.Y.Z: ..."`
   - `git tag vX.Y.Z && git push origin main --tags`
