# Wiring Guide — Task 22: Map Leftovers (`ext/map-leftovers`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: wired into Curbside in 6.14.0** (`ext/wire-map-leftovers`).

Three standalone 1:1 modules ported from Original Curbside under `examples/curbside-city/island/` and pinned bit-for-bit across all 4 shipped maps in `tests/mapLeftovers1to1.test.ts` (`tests/fixtures/curbsideMapLeftovers1to1.json`). No existing `examples/curbside-city/main.ts` lines were edited.

---

## 1. Exact `examples/curbside-city/main.ts` Wiring Lines

### Imports (near the other `./island/*` imports)
```ts
import { createPowerLines, planMapPowerLines } from './island/powerLines';
import { filterClutterForTier, planMapClutter } from './island/islandClutter';
import { GraphSignals, createSignalGlows } from './island/signalGlows';
```

### At map build (right after `islandLook = buildIslandLook(...)` and before `new PropInstancer(...)`)
```ts
// 1. Power lines (wooden poles + 1 static catenary ribbon mesh; 0 draws on `city`)
const islandField = bakeMapField(cityData, islandLook.graph);
const mapPower = planMapPowerLines(cityData, islandLook.graph, islandField);
const powerLinesMesh = createPowerLines(mapPower);
scene.add(powerLinesMesh);

// 2. Yard clutter (shrubs, stop signs, mailboxes, kayaks, coolers, yard junk)
//    Use `filterClutterForTier(allClutter, pipeline.tier)` to keep `phone` <= 12 extra prop kinds.
const allClutter = planMapClutter(cityData, islandLook.graph, islandField, mapPower.poles, mapPower.solids);
const activeClutter = filterClutterForTier(allClutter, pipeline.tier);
const combinedProps = [
  ...(cityData.props ?? []),
  ...mapPower.poles.map((p) => ({ kind: p.kind, x: p.x, z: p.z, heading: p.heading, scale: p.scale })),
  ...activeClutter.map((c) => ({ kind: c.kind, x: c.x, z: c.z, heading: c.heading, scale: c.scale, tint: c.tint })),
];
// Pass `combinedProps` into `new PropInstancer(scene, combinedProps, ...)` (before `upgradeFromGlb`).

// 3. Glowing traffic-light lenses (0 extra draws — emits into the existing `GlowSprites` batch)
const islandSignals = new GraphSignals(islandLook.graph);
const islandSignalGlows = createSignalGlows(islandLook.graph, islandSignals);
```

### Per frame (inside the fixed-step update and render pass, before `glowSprites.end()`)
```ts
// Fixed update:
islandSignals.step(dt);

// Render (right before `glowSprites.end()`):
const vSpan = pipeline.tier === 'phone' ? 95 : 160;
islandSignalGlows.emit(
  glowSprites,
  {
    minX: camera.position.x - vSpan,
    maxX: camera.position.x + vSpan,
    minZ: camera.position.z - vSpan,
    maxZ: camera.position.z + vSpan,
  },
  sky.night,
);
```

### Prewarm & Dispose
- `powerLinesMesh` is a single `MeshBasicNodeMaterial` mesh (`visible = power.spans.length > 0`); include it in `scene` before `pipeline.prewarm()` (or flip `visible = true` during prewarm on maps with spans).
- `activeClutter` and `mapPower.poles` reuse `PropInstancer`'s already-prewarmed `props.glb` batch materials.
- `islandSignalGlows` emits into `GlowSprites` (`0` new materials, `0` new draws).
- On map unload: `powerLinesMesh.geometry.dispose(); (powerLinesMesh.material as THREE.Material).dispose();`.

---

## 2. Phone-Tier Draw & Triangle Budget (All 4 Maps, Everything Wired)

Baseline `6.10.0` `phone` peak draws/tris are from the Quadro P1000 re-test (`REPORT.md`, Part b).
- **Power lines:** `+1` draw for the catenary ribbon mesh (`0` on `city`) + `+2` instanced prop draws (`power_pole`, `power_pole_transformer`).
- **Yard clutter (`filterClutterForTier(..., 'phone')`):** capped at `<= 12` distinct `PHONE_PRIORITY_CLUTTER` kinds (`stop_sign`, `street_sign`, `mailbox_post`, `shrub`, `shrub_flower`, `palmetto`, `agave`, `lawn_flamingo`, `cooler`, `kayak`, `surfboards`, `trash_bags`), each drawn as 1 instanced `PropInstancer` batch (`<= +12` draws, ~`12–28k` tris depending on map).
- **Traffic-light signal glows:** **`+0` draws** / **`+0.3k`–`3.6k` tris** (shared `GlowSprites` ring buffer, view-culled to `95 m` on phone).

| Map | `6.10.0` Phone Peak (Draws / Tris) | Power Lines (Poles / Spans / Wire Tris) | Phone Clutter (Instances / Distinct Kinds) | Signal Heads | Projected Wired Phone Total (Draws / Tris) | Budget (`<= 165` / `<= 310k`) |
|---|---:|---:|---:|---:|---:|---|
| `lowkey` | 77 / 166k | 85 / 53 / 5.1k | 712 / 12 | 28 | **92 / ~196k** | **PASS** (73 draws / 114k tris headroom) |
| `testlake` | 58 / 125k | 34 / 20 / 1.9k | 365 / 11 | 3 | **72 / ~141k** | **PASS** (93 draws / 169k tris headroom) |
| `northridge` | 95 / 161k | 53 / 29 / 2.8k | 1,284 / 10 | 8 | **108 / ~194k** | **PASS** (57 draws / 116k tris headroom) |
| `city` | 101 / 207k | 0 / 0 / 0 | 312 / 7 | 604 | **108 / ~221k** | **PASS** (57 draws / 89k tris headroom) |

Every map remains **57+ draws and 89k+ triangles below** the `165` draw / `310k` tri phone budget with all three leftover systems wired.

---

## 3. Side-by-Side Comparison Screenshots (Original Curbside vs. Port)

Captured on `lowkey` at matching world coordinates (3 spots per item = 9 side-by-side pairs in `docs/map-leftovers/`):
- **Power lines (3 spots):** `power_1_{orig,port}.png`, `power_2_{orig,port}.png`, `power_3_{orig,port}.png`
- **Yard clutter (3 spots — shrubs, mailboxes, stop signs, flamingos/beach):** `clutter_1_{orig,port}.png`, `clutter_2_{orig,port}.png`, `clutter_3_{orig,port}.png`
- **Glowing traffic-light lenses at night (3 signalled junctions):** `signals_1_{orig,port}.png`, `signals_2_{orig,port}.png`, `signals_3_{orig,port}.png`
