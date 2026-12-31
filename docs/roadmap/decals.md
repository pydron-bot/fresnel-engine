# Placed Lit Surface Decals (`src/experimental/decals/`) — Job 325

Shared JSON contract for games and Studio (Job 326 builds on this document).

- **Existing ephemeral system stays untouched:** `src/vfx/decals.ts` (`DecalSystem`: `384` flat unlit quads in 1 instanced draw for marks that come and go — skids, bullets, scorches, plasma, rubble spills).
- **New placed system beside it:** `src/experimental/decals/` (`placedDecals`), for persistent marks that belong to the surface — oil stains, grime streaks, posters, manhole decals, painted arrows, graffiti tags, water-damage drips, stickers on cars, curb paint — wrapping cleanly around corners, over curbs, on uneven ground, and across vehicle panels.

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

## 4. Planned Deliverables (Job 325)

1. `src/experimental/decals/` — OBB mesh-clipper, JSON validator/loader/serializer, layer-sorted batched `PlacedDecalSet`, TSL lit material (normal/roughness/wear/distance-fade/wetness), and unit tests (`tests/placedDecals.test.ts`).
2. `examples/features/decals/` — street corner in daylight, rain, and lamplight, with/without decals, click-to-stick, (a) vs (b) comparison toggle, phone budget proof (`200` placed decals ≤ `0.4 ms`, `8 MB`).
3. Curbside trial — `?decals=1` (strictly off by default) on one street in Port Sterling with before/after comparison sheet.
