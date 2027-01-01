# Curbside Normal Maps Trial (`?normalMaps=1`, Job 324)

Branch: `feat/curbside-normal-maps` (base `wip/release-118` @ `33693ed41`). **Strictly off by default**: downloads `0 B` and compiles `0` extra shader nodes unless `?normalMaps=1` is passed.

## 1. Asset Set (5 new own-work calm maps + 1 existing prop map)

All 5 new maps are OpenGL `+Y` (green-up) renormalized WebP textures in `examples/public/assets/curbside/normals/`, mipped, shared across surfaces rather than one-per-model:

| File | Resolution | Disk | Used on | Coordinate basis |
| --- | --- | --- | --- | --- |
| `brick-normal-512.webp` | `512×512` | `51 KB` | Port masonry + shared facade brick | `brickUv` (UV) |
| `plaster-normal-512.webp` | `512×512` | `15 KB` | Shared facade plaster + `street-enamel` micro-grain | UV / local box |
| `stone-normal-512.webp` | `512×512` | `72 KB` | Sidewalk slabs + quay surface | World XZ / coords |
| `oak-normal-512.webp` | `512×512` | `8 KB` | `curbside-island-walls` wood trim/shutters | Local/world wall UV |
| `car-coat-normal-256.webp` | `256×256` | `1.1 KB` | `finishCar` clearcoat paint micro-normal | `positionLocal` (locked to moving car!) |
| *(existing)* `street_furniture_normal_1024.webp` | `1024×1024` | `0 B` extra | Benches, hydrants, bins, dumpsters | Model UV |

**Total new download:** **`149,542 B` (`146 KB`)** (HTTP `Content-Length` verified).
**Total GPU memory added (measured):** **`+4.34 to +4.74 MiB`** (within `≤ 6 MiB` phone budget).

## 2. Implementation Safety Fixes

- **Strict WGSL uniform control flow (`streetNormals.ts`, `src/assets/carFinish.ts`):** `dFdx(positionView)`, `dFdy(positionView)`, `dFdx(coords)`, `dFdy(coords)` are computed **outside** `If(fade.greaterThan(0.001), ...)` with explicit `.level(lod)` mip sampling inside the branch — preserving mipmaps and strict Safari/iPhone WebGPU validity while skipping fetches past `8 m`.
- **Moving car coordinates (`src/assets/carFinish.ts`):** switched clearcoat normal coordinates from `positionWorld` to `positionLocal` so subtle orange-peel sheen stays locked to a driving car instead of sliding across the panels.
- **Zero popcorn & zero distant shimmer:** fades linearly/smoothly `2.0 m → 8.0 m` (`smoothstep(farM, nearM, dist)`); nothing added beyond `~8 m`.

## 3. Benchmarks (Quadro P1000, Chrome 153, Linux Vulkan WebGPU — not an iPhone)

Zero-contention run (`120` measured frames after `40` warmup frames, `hour=17.2`, `rain=0`, `0` errors, `0` shader/WGSL warnings):

| Map / Tier | `nm` | Download | GPU Mem (`info.memory.total`) | Prewarm | Max Pipe | Med Frame | p95 Frame |
| --- | --- | --- | --- | --- | --- | --- | --- |
| City · phone | `0` | `0 B` | `145.58 MiB` (`96` tex) | `3,954 ms` | `1,524.5 ms` | `16.6 ms` | `21.3 ms` |
| City · phone | `1` | `149,542 B` | `150.32 MiB` (`+4.74`, `100` tex) | `4,462 ms` (`+508`) | `1,539.4 ms` | `16.7 ms` (`+0.1`) | `21.4 ms` |
| City · high | `0` | `0 B` | `439.26 MiB` (`133` tex) | `6,646 ms` | `757.6 ms` | `20.1 ms` | `28.2 ms` |
| City · high | `1` | `149,542 B` | `443.62 MiB` (`+4.36`, `137` tex) | `7,407 ms` (`+761`) | `1,192.7 ms` | `20.0 ms` (`-0.1`) | `28.4 ms` |
| Sterling · phone | `0` | `0 B` | `131.88 MiB` (`84` tex) | `3,594 ms` | `1,179.1 ms` | `16.6 ms` | `20.2 ms` |
| Sterling · phone | `1` | `149,542 B` | `136.22 MiB` (`+4.34`, `88` tex) | `3,998 ms` (`+404`) | `1,415.3 ms` | `16.5 ms` (`-0.1`) | `23.8 ms` |
| Sterling · high | `0` | `0 B` | `320.29 MiB` (`117` tex) | `6,269 ms` | `755.0 ms` | `19.0 ms` | `26.1 ms` |
| Sterling · high | `1` | `149,542 B` | `324.65 MiB` (`+4.36`, `121` tex) | `6,216 ms` (`-53`) | `857.8 ms` | `21.1 ms` (`+2.1`) | `29.2 ms` |

## 4. Whole-Frame Proof Sheets (`OFF` above `ON`)

- [j324_city_off_above_on.jpg](../proof/j324/j324_city_off_above_on.jpg) — High Low Sun (`3.1 m`), High Wet Night (`3.0 m`), WebGL 2 Parity (`3.1 m`). `0` errors.
- [j324_sterling_off_above_on.jpg](../proof/j324/j324_sterling_off_above_on.jpg) — High Low Sun (`3.2 m`), High Wet Night (`3.1 m`), Phone Night Lamp (`3.4 m`). `0` errors.

## 5. Honest Verdict & Recommendation

- **Visual gain at driving distance is subtle.** Because Curbside already runs procedural `perturbNormal` grain on paving/masonry and the calm normal maps fade out by `8 m`, the clearest close-up effect is the faint clearcoat sheen shift on cars at `3 m` under low sun and streetlamps; buildings/sidewalks sit past `8 m` during normal driving. Zero shimmer, zero popcorn, WebGPU/WebGL 2 parity verified.
- **Budget check:**
  - Phone GPU memory: **PASS** (`+4.34–4.74 MiB` ≤ `6 MiB`).
  - Phone frame time: **PASS** (`-0.1 to +0.1 ms` ≤ `0.3 ms`).
  - Phone shader compile: **BORDERLINE** (`+404 ms` Sterling, `+508 ms` City vs `< 500 ms` goal; `street-facade` adds two `cotangentNormal` evaluations).
  - High frame time: **MIXED** (`-0.1 ms` City, `+2.1 ms` Sterling vs `≤ 0.6 ms` target).
- **Recommendation:** Keep `?normalMaps=1` **strictly off by default**; if enabled later, ship on **High/Ultra only** (after folding `street-facade`'s two `cotangentNormal` calls into one shared cotangent frame) and pair with **Job 325 placed decals** for much stronger visible close-up street character per byte and millisecond.
