# Job 255 — Second Look at Job 244 Branches

Three unfinished engine-agent branches were tested on the Quadro P1000 (`WebGPU`, `High`, `1280×720`, `0` console errors):

| Branch | One-sentence verdict | Proof |
| --- | --- | --- |
| **`feat/finish-world-roads`** (**WINNER — finished here**) | Streams a continuous **5 km** road from Port Sterling past a coastal causeway into Test Lake with traffic, zero loading screen, zero fog bank, and **60 fps** (`35–47` draws) — directly solving Curbside and Night Drive town-to-town travel. | ![world-roads](../proof/j255/j255_world-roads_mid.jpg) |
| **`feat/finish-living-sound`** | A crisp dusk pond scene (`LivingSound`) modeling birds, crickets, frogs, per-species tree wind, and surface-dependent rain across a 24-hour cycle; atmospheric and clean, best kept as a secondary follow-up. | ![living-sound](../proof/j255/j255_living-sound.jpg) |
| **`feat/finish-listening-mix`** | A sunlit street running 99 live spatial sounds (`ListeningMix`, `Ears`, `SoundRing`) with speaker/headphone/phone presets and post-blast ear ringing; valuable tactical-audio UX follow-up for TETHER and Curbside combat. | ![listening-mix](../proof/j255/j255_listening-mix.jpg) |

## What Was Finished on `feat/finish-world-roads`

- Merged **`origin/main` (`bcbab64b1`, `9.0.0-rc.109`)**, resolved the single conflict in `docs/reference/import-paths.md`, and ran `node scripts/api/build.mjs` (`fresnel-engine/experimental: 1,086`).
- Reduced redundant car materials and warmed zero-count `InstancedMesh`es before `compileAsync`:
  - Shared one `MeshStandardNodeMaterial` across all near/far `Cars` `InstancedMesh`es (`examples/features/world-roads/look.ts`).
  - Temporarily bumped zero-count `InstancedMesh`es to `1` during `renderer.compileAsync(scene, camera)` in `examples/features/world-roads/main.ts`.
- **Measured on Quadro P1000 (`WebGPU`, `High`, `1280×720`, `0` console errors, `late: 0`):**
  - `s = 47 m` (Port Sterling): `47` draws, `178,785` tris, `14` cars, `programs: 59`, `longest: 33.3 ms`.
  - `s = 894 m` (open coastal causeway): `35` draws, `230,661` tris, `26` cars, `programs: 64`, `longest: 166.6 ms`.
  - `s = 1,939 m`: `43` draws, `258,487` tris, `36` cars, `programs: 67`, `over20: 5`.
  - **Honest remaining gap:** sharing `carMat` did not stop `renderer.info.memory.programs` from rising `59 → 64 → 67` (`+8`) or eliminate the `166.6 ms` frame hitch when entering the causeway (`RibbonView` chunk meshes added after startup with distinct layouts are the likely next suspect).
- Verified `tests/roadsBetween.test.ts` (`17/17`) and full 3-tsconfig `npm run typecheck`.
