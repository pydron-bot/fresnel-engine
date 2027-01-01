# Engine Train 3 (`feat/engine-train-gpu-3` — Job 268)

- **Base:** `origin/main` @ **`bcbab64b1`** (`9.0.0-rc.109`)
- **Version change:** **None** (stays `9.0.0-rc.109` per instructions)
- **Merged branches (11 total, one by one):**
  1. `origin/feat/finish-world-roads` (`346e84907` — Jobs 255 & 256)
  2. `origin/feat/engine-comparison` (`c1b51517d` — Jobs 257 & 265)
  3. `origin/feat/j253-night-drive-polish` (`3a197483c` — Job 253)
  4. `origin/feat/motion-matching` (`cc677fcfc` — Job 264)
  5. `origin/feat/dense-geometry` (`de0f44e2f` — Job 263)
  6. `origin/feat/online-rooms` (`1c089636b` — Job 262, local P2P only)
  7. `origin/feat/profiler-recordings` (`b6e081586` — Job 261)
  8. `origin/feat/asset-pipeline` (`264519466` — Job 260)
  9. `origin/feat/j252-crossing` (`9d9e01d9a` — Job 252)
  10. `origin/feat/j251-phone-boot` (`a77cd6af3` — Job 251)
  11. `origin/feat/motion-detail` (`7eb5f9aaf` — Job 258)

## Player-Facing Before / After Table

| Feature / Branch | What changes for a player | Phone measurement (before → after) | High / Desktop measurement (before → after) | Download / bundle impact | Status / Unfinished |
|---|---|---|---|---|---|
| **`j251-phone-boot`** | Faster Curbside phone boot (`flushLateLinks`, skip WGSL JSON on WebGL 2, zero-concat `hashShaderPair`) | Cold boot `33,711 → 29,602 ms` (`-12.2%`), warm `33,067 → 28,636 ms` (`-13.4%`), `fx/lights` `6,565 → 966 ms` (`-85.3%`) | WebGPU sanity `29,005 ms`, `0` errors | Saves fetching/parsing unused `3.8 MB` `phone.json` on WebGL 2 | `prewarm` main-thread build still `11.9–13.0 s`; `sw.js` still precaches `49 MB` in background |
| **`j252-crossing`** | Smoother town-to-town crossings (prebaked sea coast pass, sliced `worldLight` / `seeThrough` / `buildPieces`) | `city → lowkey` `still` `2,900/1,417 → 283/250 ms`, `task` `158 → 129 ms`, `ready` `90 → 83 s`; `lowkey → city` `still` `2,417/1,550 → 283/333 ms` | Leak probe flat across 2 laps (`571` geoms, `95` tex, `169 MB`, `0` compiled in play) | `0 B` extra | Remaining blockers: `209 ms` `RenderPipeline` & `126–134 ms` single flow nodes |
| **`j253-night-drive-polish`** | **11 open I-44 exit lots** (`3 → 10` Studio lots + `195`) and phone exit prompt pill below `#speedbox` | `247` lot `150 d / 192k tris`, highway `154 d / 219k tris`, prompt `y = 96..131 px`, `0` errors | All 7 new lots `195–204 d / 268–286k tris`, `stream 0.00 ms`, `0` errors | `0 B` extra (reuses `exits/`) | `152` minor exits stay barricaded; `#fillBtn` stays centered away from pumps; `loadStep`/`loadDone` not present on `rc.109` `main` |
| **`finish-world-roads`** | Continuous **5 km** Port Sterling → Test Lake road with traffic & **0 mid-drive compiles** | Not primary phone target | `35–47 d`, `179–258k tris`, `60 fps`, `modulesAfterStart` **`9 → 0`**, `pipelines` **`8 → 0`**, `longest` **`249.9 → 133.4 ms`** | Isolated feature chunk | `feat/finish-living-sound` & `feat/finish-listening-mix` remain separate follow-up branches |
| **`motion-detail`** | Look-ahead streaming + motion-driven detail (`src/webgpu/core/motionDetail.ts`) | Tested via unit tests (`tests/motionDetail.test.ts`) | Proof JPEG `docs/proof/j258/` | Opt-in module | Keep disabled where frame already fits; hardware VRS absent in browsers |
| **`asset-pipeline`** | One CLI (`npm run asset:pack`) & Studio `Optimize GLB…` button | 15 Curbside start GLBs: raw `7,759 → 6,456 KB` (`-16.8%`), gzip `1,369 → 1,130 KB` (`-17.5%`) | Same tool | Dev/Studio only (`0 B` in games) | `ktx2-encoder` not installed; tiny GLBs `< 110 KB` should skip meshopt |
| **`profiler-recordings`** | One-tap `?record=1` phone pill + Studio `profiler.html` timeline | Zero overhead when `?record=1` absent | Verified `3/3` tests + Studio proof (`0` errors) | Negligible | Needs real iPhone/Android trace round-trip |
| **`online-rooms`** | Direct WebRTC P2P rooms via 6-char code + local/copy-paste SDP | Local `BroadcastChannel` + copy/paste | Live 2-window proof (`PP4K72`, `22/22` packets, `0` errors) | Studio/experimental only (`0 B` in Curbside) | **Stays local** — no public/TURN server without owner approval |
| **`motion-matching`** | Zero-alloc `MotionMatcher` beside `AnimGraph` (1st-party procedural clips) | `50` people: `0.34 ms/f` (`10 Hz`) vs `0.16 ms/f` `AnimGraph` | `1` person: `0.011 ms/f`, `Idle` `sw 0` | Tree-shaken unless imported | Uses procedural clips only; `AnimOffset` inertialization next |
| **`dense-geometry`** | `meshoptimizer/clusterizer` helper + `three@0.186.1` limit report | Off (WebGPU High/Ultra only) | P1000 `1.05M` tris: multi-indirect `+52.4%` slower, CPU-compacted `-4.8%` | `0 B` in Curbside (verified clean) | **Blocked on `three.js r188+`** (`MeshletDrawingPipeline`) & owner upgrade word |
| **`engine-comparison`** | Evidence table vs UE 5.6 / Unity 6 / Godot 4.5 + Job 265 priority list | Docs only | Docs only | `0 B` | Top remaining gap: engine `i18n` + accessibility labels |

## Bundle & Isolation Check (Built Examples, `dist-demo/`)
- `curbside-DX-0qhub.js`: `1,369,347 B` raw (`511,482 B` gzip) — **verified zero leaked `meshopt_clusterizer` or WebRTC code**.
- `nightDrive-BIMczToa.js`: `368,987 B` raw (`144,109 B` gzip).
- `tethered-DbCUsTkt.js`: `154,692 B` raw (`53,860 B` gzip).

## Merge Conflicts Resolved
- `examples/studio/home.html` + `vite.config.ts`: kept both `Online Rooms` (`rooms.html`) and `Profiler` (`profiler.html`).
- `examples/curbside-city/game.ts`: kept both `await inSteps(applySeeThroughSteps(...), rest)` (`j252-crossing`) and `freezeStaticTransforms(...)` (`rc.109` Job 248 train).
- `scripts/api/api.json` + `docs/reference/import-paths.md`: synced cleanly via `npm run api` + `npm run docs:sync` (`fresnel-engine/experimental: 1,117`, `fresnel-engine/webgpu: 506 supported`).

## Verification Gates
- `npm run typecheck` (all 3 tsconfigs): **PASS** (`0` errors)
- `npm run docs:sync`: **PASS**
- `npm run build` (lib + d.ts + Studio CLI): **PASS**
- `npm run test:package`: **PASS**
- `npx vite build` (all examples): **PASS** (`51.65 s`)
- Train-affected & previously-timed-out vitest suites (`18` files w/ `--testTimeout=30000`): **`18/18` files (`241/241` tests) PASS** (`roadsBetween`, `motionMatcher`, `meshletBuilder`, `onlineRooms`, `perfRecording`, `assetPipeline`, `lateLinks`, `motionDetail`, `nightDriving`, `animation`, `docsSite`, `loadingWork`, `curbsideBarriers`, `branchBuilds`, `designedTrees`, `studioPicking`, `vehicleRules`, `nightTraffic`).
- Honest note: the full 646-file bare `vitest run` tripped default `5000 ms` timeouts on 7 slow files under parallel CPU load; re-running every affected + timed-out file with `--testTimeout=30000` passed cleanly.
