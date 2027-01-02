# Job 366 — One World in Place of Seven Towns (Study, Measure Only)

Standalone streaming study on `feat/one-world-study` (nothing for a release; zero edits to Curbside or `src/`).

## What Was Built

`examples/one-world-study/` slices the **real** `examples/public/assets/curbside/maps/city.json` (`1,405` lots, `7,788` props, `545` road edges, `5` districts, `897 KB`) and `sterling.json` (`77` lots, `88` props, `28` road edges, `8` piers, `27 KB`) into `256 × 256 m` cells aligned to The City's `64 m` block grid, joined by a `1,536 m` coastal highway along `z = 0` straight into Port Sterling's main avenue (`x = -460 → 2,560 m`, `39` cells total: `23` city, `5` highway, `11` Sterling).

An auto-driver runs the full `3,020 m` route at **`130 km/h` (`36.11 m/s`)** using Curbside's real `MapCityBuilder.build(...)` (time-sliced generator) and `dispose()`, measuring frame times, stalls, per-cell build/evict times, geometries, textures, JS heap, WebGPU render-pipeline compiles, and pop-in distance vs `fogFar = 340 m`.

## Quadro P1000 Results (`1280×720`, `130 km/h`, `fogFar = 340 m`, `0` errors)

| Config | Boot Upload\* | p50 / p95 / p99 | Stalls `>25 / >50 / >100 ms` | Max Stream / Step / Dispose | Max Cells / Evicted | Pop-in (`< 340 m`) | Geom (Max / Hwy Min) | Tex (Max / Hwy Min) | Heap Max | Pipes (Boot / Drive) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `stream`, `r=1`, `4 ms` (WebGPU) | `883.2 ms` | `16.7 / 16.8 / 16.8 ms` | `13 / 3 / 1` | `16.0 / 15.3 / 3.4 ms` | `9 / 24` | `18 / 24` | `169 / 19` | `282 / 126` | `115.7 MB` | `16 / 7` |
| `sync`, `r=1` (WebGPU) | `866.6 ms` | `16.7 / 16.7 / 16.8 ms` | `12 / 12 / 8` | `185.0 / 82.3 / 4.9 ms` | `9 / 24` | `18 / 24` | `170 / 26` | `282 / 141` | `125.8 MB` | `16 / 7` |
| `stream`, `r=2`, `4 ms` (WebGPU) | `1,549.9 ms` | `16.7 / 16.8 / 16.8 ms` | `12 / 2 / 1` | `18.9 / 18.1 / 3.2 ms` | `24 / 30` | **`0 / 24`** | `292 / 33` | `466 / 186` | `217.8 MB` | `18 / 5` |
| `stream`, `r=1`, `4 ms` (WebGL 2) | `883.3 ms` | `16.7 / 16.7 / 16.8 ms` | `14 / 3 / 2` | `29.2 / 28.0 / 8.3 ms` | `9 / 24` | `18 / 24` | `169 / 19` | `282 / 135` | `114.9 MB` | `n/a` |
| `all` (39 cells upfront, WebGPU) | `2,766.5 ms` | `16.7 / 16.7 / 16.8 ms` | `3 / 1 / 1` | `0.2 / 0 / 0 ms` | `39 / 0` | `0 / 0` | `427 / 340` | `682 / 547` | `325.3 MB` | `18 / 1` |

\*The single `> 100 ms` frame in the streaming runs (`883–1,550 ms`) and `all` (`2,766 ms`) is the initial GPU resource/pipeline upload right at boot (`t = 0`), not cell crossing.
\*Note on draws: `WebGPURenderer`'s `renderer.info.render.calls` reports `2` render-pass entries per frame here, not inner bundle draw calls, so inner draw counts are intentionally omitted rather than guessed.

### Key Findings

1. **Time-slicing works; synchronous loading stutters badly:** `sync` (`r=1`) produced **`8` stalls over `100 ms`** and **`185 ms` max stream time**. Time-slicing `MapCityBuilder.build` at `4 ms/frame` cut that to **`0` in-drive stalls over `100 ms`** (`15.3–28.0 ms` max single step).
2. **`radius = 2` (`512 m` ahead) eliminates pop-in completely** (`0 / 24` popped inside `fogFar = 340 m`, vs `18 / 24` at `radius = 1`, where road edges and buildings appear `240–248 m` ahead).
3. **Current `MapCityBuilder` duplicates textures, materials, and global objects per cell:** Each cell creates `20+` fresh `MeshStandardNodeMaterial`/`MeshBasicNodeMaterial` instances and `~20–24` procedural textures (`282` textures for `9` cells, `466` for `24`, `682` for `39`), plus **mid-drive pipeline compiles** (`5–7` entering City `0,0` and Port Sterling piers/boats). Even on the empty Coastal Highway (`3` cells left after `15–21` evicted), **`126–186` textures remained allocated** (vs geometries dropping cleanly `169 → 19`!).
4. **Loading everything upfront won't fit phones or 7 towns:** Just **2 of 7 towns** (`city` + `sterling`) already used **`325 MB` JS heap**, **`682` textures**, and a **`2.77 s` initial upload** — before adding Low Key, Northridge, North Pass, Palmera, Test Lake, terrain, foliage, traffic, or harbor GLBs.
5. **Single-step granularity in `MapCityBuilder.build()`:** Worst single generator step reached `15.3–18.1 ms` (WebGPU) and `28.0 ms` (WebGL 2), slightly above one `16.6 ms` frame; building a cell inside a worker or adding finer `yield` points inside lot/prop loops keeps every frame under `8 ms`.

## What Would Have to Be Built (In Shippable Steps)

1. **Shared World Material & Texture Pool (`src/world/cityMap.ts`):** Create asphalt, sidewalk, brick/glass/window facades, roof, awning, road-paint, and prop textures/materials **once per renderer**, passing them into `MapCityBuilder`. Eliminates `~90%` of texture allocations (`682 → ~30`), fixes the `126–186` lingering texture baseline, and removes the `5–7` mid-drive pipeline compiles. *Ships alone as a memory/boot speedup for today's 7 towns.*
2. **Cell-Safe World Coordinates & Global Singletons:** Move `skyline`, `sea`, `bayMesh`, and outer perimeter `collisionWorld` boxes out of `MapCityBuilder` so they exist once per world. Add a clean world-offset table placing all 7 towns (`city`, `sterling`, `lowkey`, `northridge`, `northpass`, `palmera`, `testlake`) on one shared map plane with highway/bridge connectors. *Ships alone with fast-travel unchanged.*
3. **One Macro Road Graph + Cell-Scoped Collision:** Split `RoadGraph` into a lightweight persistent whole-world spline/node graph (`< 50 KB`, always loaded for GPS, traffic routing, and police pursuit) while spawning/removing static OBB building colliders, lamps, and props strictly per loaded cell. *Ships alone as better GPS/map preview.*
4. **Finer Slicing + Streaming Ring (`radius = 2`, `fogFar <= 340 m`):** Break `MapCityBuilder.build`'s `15–28 ms` steps into `<= 4 ms` chunks (or build vertex arrays in a Web Worker) and add an asynchronous hysteresis ring (load at `512 m`, evict at `768 m` so driving back and forth doesn't thrash cells). *Ships first on one corridor: **The City ↔ Port Sterling** only.*
5. **Cross-Town Connector Roads & Distant Low-Detail Skyline:** Add the real coastal highway/causeway/mountain pass bridges linking The City → Port Sterling → Low Key → Northridge → North Pass → Palmera → Test Lake, plus one cheap billboard/merged-box skyline silhouette per town so you see the next town's towers/lighthouse beyond the fog while driving. *Ships town-by-town without ever breaking existing saves.*
6. **Persistent World State & Unloaded-Entity Freeze:** Convert save positions, hidden packages, payphones, active missions, and parked cars to shared world coordinates (with a versioned save migration from per-map IDs). Keep distant traffic/pedestrians/boats simulated as cheap dots (or despawned cleanly outside `200 m`).

## What Could Not Be Kept (Without Trade-Offs)

- **Sharp per-town sky/climate/hour jumps:** Today each town has its own default hour, sky palette, fog color, and grade (e.g. Sterling's cool coastal harbor vs Palmera's golden skyway vs Northridge's alpine forest). One world must **blend** sky/fog/grade/climate smoothly over `200–500 m` along the connecting highway, losing instant postcard-specific mood lighting at the exact gate.
- **Unbounded all-towns-live on phones:** Even after sharing materials, keeping all 7 towns' full buildings, trees, props, and harbor cranes resident simultaneously exceeds mobile VRAM and JS heap. Phones must keep a tighter ring (`radius = 1` with denser fog `~240 m`) or show distant towns only as low-poly skyline cards.
- **Exact current `story` / `afterHours` per-map teleports as-is:** Jobs/races assume each map starts at `(0, 0)` with isolated traffic density and perimeter walls; either each town's missions keep soft zone bounds or mission routes must be rewritten onto the shared coordinate frame.
- **Zero-pop-in at extreme speeds (`> 200 km/h`) without worker builds:** At `130 km/h` (`36.1 m/s`), crossing a `256 m` cell takes **`7.1 s`**, plenty of time to stream at `4 ms/frame` (`~95 ms` total CPU = `24` frames = `0.4 s`). At `250 km/h` with heavy foliage + harbor GLBs + main-thread physics, worker-side mesh building and a `250 m+` fog ceiling become mandatory.
- **Isolated `city.json` `x = 1051` bridge stub & sea heights:** Each town currently chooses its own `waterLevel` (`city`: `-2.2 m`, `sterling`: `-0.35 m`); one world needs a single sea level (`0 m`) or locked dam/valley elevation transitions along roads.

## Proofs

- [`j366_city.jpg`](../proof/j366/j366_city.jpg) — inside The City (`x = -88 m`, real `city.json` towers, crosswalks, bollards, steam vents)
- [`j366_exit_to_highway.jpg`](../proof/j366/j366_exit_to_highway.jpg) — leaving The City onto the coastal highway (`x = 497 m`)
- [`j366_highway.jpg`](../proof/j366/j366_highway.jpg) — `1,536 m` coastal highway (`x = 1,226 m`, `3` cells live, `15` evicted, `19` geoms / `126` tex)
- [`j366_sterling_entry.jpg`](../proof/j366/j366_sterling_entry.jpg) — entering Port Sterling (`x = 2,028 m`, real piers & dock buildings)
- [`j366_sterling_harbor.jpg`](../proof/j366/j366_sterling_harbor.jpg) — Port Sterling harbor avenue (`x = 2,431 m`, lighthouse emerging from fog)
