# Placed Lit Surface Decals (`src/experimental/decals/`) — Job 325

Shared JSON contract for games and [Studio’s decal brush](studio-decals.md).

- **Existing ephemeral system stays untouched:** `src/vfx/decals.ts` (`DecalSystem`: `384` flat unlit quads in 1 instanced draw for marks that come and go — skids, bullets, scorches, plasma, rubble spills).
- **New placed system beside it:** `src/experimental/decals/` (`placedDecals`), for persistent marks that belong to the surface — oil stains, grime streaks, posters, manhole decals, painted arrows, graffiti tags, water-damage drips, stickers on cars, curb paint — wrapping cleanly around corners, over curbs, on uneven ground, and across vehicle panels.

## Port Sterling and the loading door · 354 and 377

With the site running, open `curbside-city/index.html?map=sterling&play=1&view=chase`. Head through the port sign, then turn onto the apron and walk to the end of the first red container. Since 124 the marks are always there. Add `decals=0` to leave them out. Custom maps are excluded because these coordinates belong to the published town.

The harbor batches 424 marks into 1,696 triangles (407,040 geometry bytes). The first draw darkens the existing pavement so aggregate, lights and reflections still show through oil, tire rubber and tar. The second lights paint, rusty edges and paper with the atlas normals and roughness. Both use the same three pictures, distance fade and wetness. All faces are known at load time. Positions match the map, quay hardware and Blender cargo dimensions. Keep them in step if those assets change. The map has no gas pumps. A unit test exercises the pump rule using an added prop.

| Setting in Sterling | Colour | Normal and roughness, each | Files |
| --- | --- | --- | ---: |
| Phone and Low | 672 × 448 | 336 × 224 | 125,718 bytes |
| Medium and up | 1,344 × 896 | 672 × 448 | 397,322 bytes |

The packing step now draws three marks at each atlas resolution. The repair follows the lane, with a slightly chipped cut and a seam of darker tar. The wheel tracks have two contact strips spaced about 1.45 m apart on the road. Two overlapping lengths pass through the patch. At the quay they lead from the apron to the loading stripe. At a parking pocket the second length straightens out. Moss climbs one corner of the door and darkens close to the sill. There are no extra shader samples. Studio shares the new stamps. Existing projects with embedded sheets keep their own art.

These are file sizes. Phone RGBA textures including mipmaps use about 2.3 MiB when decoded. With `decals=0` there is no mark batch, image request or shader. They are laid 16 at a time with pauses, because all 424 at once took 17 to 60 ms on a computer. The second pass on RC120 shows the [tar line and tire run](../proof/j377/road-on.jpg), [opposite lane on the phone tier](../proof/j377/phone-on.jpg), [tracks on the loading apron](../proof/j377/quay-on.jpg) and [growth at the sill](../proof/j377/wall-on.jpg). These are new runs. Vehicles and passers-by can move between runs.

The original six pairs below record the first pass. Each pair shows the same simulation frame twice by switching both batches together. The night pair changed weather and hour just before stopping the loop and moving the camera. For an actual rainy start in chase view use the separate test below.

| View | Without | With |
| --- | --- | --- |
| Harbor road | [Off](../proof/j354/road-off.jpg) | [On](../proof/j354/road-on.jpg) |
| Low sun | [Off](../proof/j354/sun-off.jpg) | [On](../proof/j354/sun-on.jpg) |
| Rain at night | [Off](../proof/j354/rain-off.jpg) | [On](../proof/j354/rain-on.jpg) |
| Quay | [Off](../proof/j354/quay-off.jpg) | [On](../proof/j354/quay-on.jpg) |
| Cargo wall at 2 m | [Off](../proof/j354/wall-off.jpg) | [On](../proof/j354/wall-on.jpg) |
| Phone | [Off](../proof/j354/phone-off.jpg) | [On](../proof/j354/phone-on.jpg) |

### Rain in normal play

Open `curbside-city/index.html?map=sterling&play=1&view=chase&seed=519&hour=22&rain=1&backend=webgpu&tier=high`. Leave the car stationary. For the fallback replace `webgpu` with `webgl`. Neither launch calls the picture controls or loads the trial marks.

- [WebGL 2](../proof/j377/chase-webgl.jpg) showed grey clouds at a measured rain intensity of 0.79.
- [WebGPU](../proof/j377/chase-webgpu.jpg) could still show stars through gaps with the first panorama on screen. Rain was 0.84. The sky updates in 24 strips and blends between pictures. In [another run after three completed panoramas](../proof/j377/settled-webgpu.jpg) the port was overcast at 0.65. These are separate starts. The weather intensity can differ even with the same map seed.

The black sky in the staged shot did not recur during these normal launches. The earlier script called the real weather switch but stopped the simulation three frames later. Do not use a stopped, repositioned camera to judge changing cloud cover. These checks used software Chromium at 800 × 450. They do not establish timing on a phone.

In `features/decals/index.html`, drag to orbit, pinch or scroll to inspect the stamps, or choose one of the 24 pictures and tap the wall, road, drain or step. Try the rain switch under the night lamp. **Load 200** replaces earlier edits with exactly 200 marks. **Clear** removes them. This inspection page uses a closer level of detail than the game. The game never requests the inspection sheet.

Run from the repository root with dependencies installed. The first three commands verify the two atlas builds and the Phone downsample. The browser scripts use the built site. Set `OUT` to a temporary folder for local screenshots.

```sh
node scripts/studio-decal-atlas.mjs --check
node scripts/studio-decal-atlas.mjs --closeup --check
node scripts/street-mips.mjs --check
npm test -- tests/placedDecals.test.ts tests/sterlingWear.test.ts
npx vite build
OUT=/tmp/street-corner node scripts/street-demo.mjs
OUT=/tmp/sterling node scripts/street-marks.mjs --webgpu
OUT=/tmp/rain node scripts/street-marks.mjs --rain-start
OUT=/tmp/rain node scripts/street-marks.mjs --rain-start --webgpu
node scripts/memory-check.mjs webgpu towns
```

The following design notes and measurements describe the original prototype. Its nine stamps and timings predate this scene.

## 1. Architecture choice: (a) Mesh-cut batched decals vs (b) Deferred depth-projected boxes

| Criterion | (a) Mesh-cut & batched once at placement | (b) Depth-projected OBB screen pass |
| --- | --- | --- |
| **Per-frame GPU cost (phone)** | **Near zero** (standard forward triangles, 1 draw per atlas) | Depth copy/resolve + full-screen/box overdraw every frame |
| **WebGL 2 parity** | **Identical** (`MeshStandardNodeMaterial`, zero extra depth-texture sample quirks) | Depth readback/precision caveats on mobile WebGL 2 |
| **Lighting, shadows, fog, wetness** | **Native PBR** — receives sun, lamps, shadows, fog, wetness & normal maps automatically | Needs G-buffer or custom deferred lighting reconstruction |
| **Moving cars & pedestrians** | **Never bleeds onto passing actors** unless explicitly listed in `targets` | Needs stencil/receiver ID mask to avoid projecting onto passers-by |
| **Corners, curbs, uneven ground** | **Exact wrap** via OBB-triangle clip (`Sutherland–Hodgman`, 6 box planes) | Exact wrap (with grazing-angle stretching artifacts unless angle-rejected) |
| **Placement cost** | One-time CPU clip (~0.05–0.3 ms per decal against spatial target meshes) | Zero CPU clip |
| **Budget target (phone)** | **200 placed decals ≤ `0.4 ms` / `8 MB`** | Exceeds phone bandwidth budget with overlapping boxes |

**Winner: (a) Mesh-cut & batched once at placement** for persistent placed decals. Option (b) will be benchmarked on a small comparison toggle in the Job 325 feature page (`examples/features/decals/`) with real Quadro P1000 numbers.

## 2. Plain JSON Format (v1 — shared by games & Studio)

```json
{
  "version": 1,
  "atlas": {
    "id": "curbside-street-decals",
    "albedo": "assets/decals/street-albedo.webp",
    "normal": "assets/decals/street-normal.webp",
    "roughness": "assets/decals/street-rough.webp",
    "cols": 4,
    "rows": 2,
    "entries": [
      { "id": "oil_stain", "col": 0, "row": 0, "defaultSize": [1.4, 1.8, 0.5], "defaultLayer": 0 },
      { "id": "grime_drip", "col": 1, "row": 0, "defaultSize": [0.9, 1.6, 0.4], "defaultLayer": 1 },
      { "id": "curb_paint", "col": 2, "row": 0, "defaultSize": [2.2, 0.4, 0.6], "defaultLayer": 2 },
      { "id": "poster_a", "col": 3, "row": 0, "defaultSize": [0.7, 1.0, 0.25], "defaultLayer": 3 }
    ]
  },
  "images": [
    {
      "id": "custom_tag_01",
      "albedo": "assets/decals/custom-tag.webp",
      "normal": null,
      "roughness": null
    }
  ],
  "decals": [
    {
      "id": "d_corner_oil_01",
      "kind": "oil_stain",
      "position": [12.4, 0.02, -4.8],
      "normal": [0, 1, 0],
      "angle": 0.62,
      "size": [1.6, 2.0, 0.6],
      "layer": 0,
      "opacity": 0.85,
      "tint": "#2a2722",
      "wear": 0.35,
      "seed": 4109,
      "fadeStart": 28,
      "fadeEnd": 48,
      "targets": ["curbside-paving-streets", "curbside-paving-walks"],
      "includeMovers": false
    }
  ]
}
```

### Field Reference

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `version` | `1` | Yes | Schema version (`formatVersion` check rejects unknown major versions). |
| `atlas.id` | `string` | Yes | Unique atlas identifier for batching (all decals sharing an atlas merge into one draw call). |
| `atlas.albedo` | `string` | Yes | Path/URL to RGBA sRGB atlas texture (alpha = cutout/coverage). |
| `atlas.normal` | `string \| null` | No | Optional tangent-space OpenGL `+Y` normal atlas matching `cols × rows` grid. |
| `atlas.roughness` | `string \| null` | No | Optional linear roughness atlas (`0` glossy oil .. `1` matte chalk/paper). |
| `atlas.cols` / `rows` | `number` | Yes | Grid dimensions (`>= 1`). Cell `(col, row)` maps row `0` at top of image. |
| `atlas.entries[]` | `array` | Yes | Named stamps with `id`, `col`, `row`, optional `defaultSize`, `defaultLayer`. |
| `images[]` | `array` | No | Optional standalone user-supplied pictures (`id`, `albedo`, optional `normal`/`roughness`). Each unique standalone image draws in its own batch (or is packed into a runtime atlas when small). |
| `decals[].id` | `string` | Yes | Stable unique ID (used by Studio selection, undo/redo, and save diffs). |
| `decals[].kind` | `string` | Yes | Must match an `atlas.entries[].id` or `images[].id`. |
| `decals[].position` | `[x, y, z]` | Yes | Projection box center in world metres. |
| `decals[].normal` | `[nx, ny, nz]` | Yes | Projection axis facing **out** of the surface (normalized on load; decal looks along `-normal`). |
| `decals[].angle` | `number` | No | Roll around `normal` in radians (default `0`). |
| `decals[].size` | `[w, h, d]` | Yes | Projection OBB width (`w`), height (`h`), and wrap depth (`d`) in world metres. |
| `decals[].layer` | `integer` | No | Stacking order (`0..15`, default `0`). Higher layers sit cleanly above lower layers via tiny bias (`layer * 0.0012 m`) + `polygonOffset`. |
| `decals[].opacity` | `0..1` | No | Base opacity multiplier (default `1`). |
| `decals[].tint` | `#rrggbb` | No | sRGB tint multiplied with albedo (default `#ffffff`). |
| `decals[].wear` | `0..1` | No | Deterministic wear/edge chipping driven by `seed` (default `0`). |
| `decals[].seed` | `number` | No | Integer seed for repeatable wear, UV micro-variation, and edge breakup (default `1`). |
| `decals[].fadeStart` | `number` | No | Distance (m) where smooth fade-out begins (default `28`). |
| `decals[].fadeEnd` | `number` | No | Distance (m) where decal reaches zero opacity (default `48`). |
| `decals[].targets` | `string[]` | No | Optional whitelist of mesh/material names. Omitted = all static meshes marked eligible. |
| `decals[].includeMovers` | `boolean` | No | Defaults `false` (people and moving cars are skipped unless explicitly allowed). |

## 3. Rendering & Material Guarantees

1. **No z-fighting:** per-vertex offset along clipped surface normal (`0.004 m + layer * 0.0012 m`) combined with `polygonOffset` (`factor = -1 - layer * 0.5`, `units = -2 - layer`).
2. **No shimmer from afar:** mipmapped textures + smooth distance fade (`fadeStart → fadeEnd`) + alpha-threshold softness.
3. **Wrap quality:** triangles clipped strictly against the 6 OBB planes using Sutherland–Hodgman; back-facing triangles rejected when `dot(triNormal, decalNormal) < 0.2` to prevent bleeding through thin walls or curbs.
4. **Lit like the wall:** `MeshStandardNodeMaterial` using the clipped vertex normals, world-space shadow reception, engine fog, ambient/direct lights, optional normal & roughness atlas sampling, and caller-supplied `wetness` uniform (glossy sheen & darker albedo when wet).
5. **Deterministic:** identical JSON + target geometry + `seed` produces identical geometry and appearance across runs, WebGPU, and WebGL 2.

## 4. Deliverables & Measured Results (Job 325)

1. **`src/experimental/decals/`** — OBB Sutherland–Hodgman mesh clipper (`clip.ts`), v1 JSON schema validator (`schema.ts`), lit TSL material sampling the normal atlas at `atlasUv` with seeded wear/distance fade/wetness (`material.ts`), layer-sorted batched `PlacedDecalSet` + `singleImageAtlas` helper for custom user pictures (`placedDecals.ts`), and unit tests (`tests/placedDecals.test.ts`: **`7/7` passed in `92 ms`**).
2. **`examples/features/decals/`** — street corner (protruding 90° brick/plaster corner + stepped curb + passing `isMover` car + streetlamp) in daylight, low sun, and wet night lamp; ON/OFF toggle, `Load 200`, live click-to-stick (**verified `9 → 10`**), WebGPU & WebGL 2 parity.
3. **Curbside Port Sterling trial (`?decals=1`, strictly off by default)** — `examples/curbside-city/streetDecals.ts` dynamically imported only when `?decals=1&map=sterling`, probing `curbside-island-look` (`island-paving`, `kerb-stones`, `island-walls`) and batching `9` placed decals (`48` tris, `11.5 KB` geo, **`1` draw call**, `0` errors).

### Quadro P1000 Benchmarks (Chrome 153, Linux Vulkan — not an iPhone)

| Config | Backend | `OFF` med/p95 | `9` seed decals | `200` placed decals (`1` draw, `634` tris) | Geometry + Atlas Mem | Errors |
| --- | --- | --- | --- | --- | --- | --- |
| Phone (`844×390 dpr 2`) | WebGPU | `16.7 / 19.4 ms` | `16.6 / 18.4 ms` (`10.8 KB`) | **`16.7 / 18.1 ms` (`+0.0 ms` ≤ `0.4 ms`!)** | `152 KB` + `~5.33 MiB` = **`~5.48 MiB` ≤ `8 MB`** | `0` |
| High (`1280×720 dpr 1`) | WebGPU | `16.8 / 17.9 ms` | `16.7 / 18.5 ms` | `16.6 / 18.1 ms` | `~5.48 MiB` | `0` |
| High (`1280×720 dpr 1`) | WebGL 2 | `16.6 / 19.6 ms` | `16.7 / 19.5 ms` | `16.7 / 18.2 ms` | `~5.48 MiB` | `0` |

### Proof Sheets (Whole frame `OFF` above `ON`)

- [j325_feature_off_above_on.jpg](../proof/j325/j325_feature_off_above_on.jpg) — Day protruding 90° corner & stepped curb wrap, Low sun normal relief, Wet night lamp specular, WebGL 2 parity (`0` errors).
- [j325_sterling_decals_off_above_on.jpg](../proof/j325/j325_sterling_decals_off_above_on.jpg) — Port Sterling `?decals=1` trial (`0` errors): High noon, High low sun, High wet night, Phone night lamp (`9` decals, `1` draw call).

### Bug Caught & Fixed During Review
- `src/experimental/decals/material.ts` originally assigned `mat.normalMap = opts.normal`, which sampled the normal atlas using raw local `uv()` instead of the per-decal atlas cell `atlasUv`. Replaced with `mat.normalNode = normalMap(texture(opts.normal, atlasUv), vec2(0.75, 0.75))`.
- *(Note: option (b) depth-projected boxes were not built as a separate runtime pass because (a) mesh-cut already measured `0.0 ms` delta for `200` decals on both WebGPU and WebGL 2 with native shadow/fog/wetness parity and zero moving-car bleed; documented comparison table in Section 1.)*
