# Sky, clouds and fog: todo from Frostbite 2016 and RDR2 2019

Research notes. Check each proposal against the current implementation before scheduling it. The [engine plan](../plan.md) sets release priorities.

Gaps found by comparing the engine (`src/webgpu/sky/clouds.ts`, `atmosphere.ts`, `froxels.ts`, `post/post.ts`) with two talks:

- **[F16]** Hillaire, *Physically Based Sky, Atmosphere and Cloud Rendering in Frostbite*, SIGGRAPH 2016 course notes.
- **[R19]** Bauer, *Creating the Atmospheric World of Red Dead Redemption 2*, SIGGRAPH 2019 Advances
  (<https://advances.realtimerendering.com/s2019/index.htm>, slides PPTX).

Audited 2026-12-16 against main at 6.24.0. Nothing here is started. Check items off as they land and note the version.

## Already done (for reference, don't redo)

Ray-marched spherical-shell clouds with a weather map, Perlin-Worley shape + Worley erosion volumes [F16 §5.3–5.4, R19 s14–18];
step refinement on cloud hit [R19 s50]; temporal reprojection with 4×4 / 2×2 amortisation and blue-noise jitter [F16 §5.5.3, R19 s51–52];
per-step integration `trans × (1 − e^(−σd))`, which is [F16] Eq. 17 for albedo 1; Wrenninge octave multi-scattering
(but see S1); dual-lobe HG phase mode [F16 §5.7]; rising-stride sun cone / sun light map [F16 §5.5.2]; height-graded ambient +
ground bounce [F16 §5.5.1]; 2D cloud shadow map [F16 §5.9]; transmittance-weighted mean cloud depth [F16 Eq. 21, R19 s62];
froxel fog (64×36×32, 180 m) shadowed by cloud + terrain shadow maps [R19 s42–43]; 256² terrain shadow map [R19 s34];
cirrus 2D layer at 7.6 km [R19 s64]; lightning in the march [R19 s40]; rainbows [R19 s39]; reflection-capture dome march [R19 s70];
Hillaire 2020 transmittance / sky-view LUTs with ozone, limb-darkened sun, moon and stars [F16 §3–4].

## Correctness

- [ ] **S1. Make the cloud multi-scattering octaves energy-conserving.** [F16 §5.8] requires `a ≤ b` (each octave's scattering
  weight drops at least as fast as its extinction scale). Ours: weights `1, 0.56, 0.28` (a ≈ 0.53), extinction scales
  `1.22, 0.42, 0.16` (b ≈ 0.34, 0.13), so a > b and thick clouds gain light as density rises. The silver-rim and powder terms
  are added on top, outside the model. `clouds.ts` ~1875 calls this "energy-conserving"; fix the numbers or the comment.
  Expect a look change: retune brightness via sun irradiance/ambient, not the octaves. Compare in `examples/cloud-lab`.
- [ ] **S2. Faithful RDR2 phase mode.** [R19 s29–31] blends 2 HG octaves (g reduced each octave) by artist weights *and the
  material's extinction*, then floors at the Lambertian `1/π × rescale(BACK_SCATTER_MIN, BACK_SCATTER_MAX, extinction)`.
  Our 'RDR2' mode floors at a constant 0.55 with fixed weights (`p0Rdr2`, `clouds.ts` ~1782). Make it extinction-driven.
- [ ] **S3. Separate absorption for clouds.** Integration assumes σs = σt (albedo 1). Exposing σa (with [F16] Eq. 17's
  `S·σs·(1 − e^(−σt d))/σt` form) gives darker storm cores / smoke without hacking ambient.

## Clouds ↔ atmosphere ↔ scene lighting (the big ones)

- [x] **S4. Sky irradiance probes that see clouds.** *Done in 6.25.0 (`CloudSystem.skyAmbientAt`), as a ratio to the probe under the camera on the `ao` slot and the froxel/far fog ambient; one irradiance per probe (no SH), no terrain occlusion or bent normals.* [R19 s66–68] 32×32 grid, 256 m per probe, 3rd-order SH; position and
  bent normal from a height map; each probe casts 32 rays if on screen, 16 if not (Hammersley hemisphere, one ray per thread,
  shared-memory reduction) with a simplified march (no erosion, big steps, no refinement) and applies the in-scattering /
  transmittance to the sky's Rayleigh/Mie term. 0.22 ms on PS4. Gives grey ambient under overcast, bright patches where sun breaks
  through, cloud/mountain contact shadows. Today ambient is one global IBL capture of the sky + cloud dome: right on average,
  but uniform across the ground. Overlaps `GDC_FEATURE_IDEAS.md` §2.3 (irradiance probe volumes); design them together.
- [ ] **S5. Clouds affect aerial perspective.** [F16 §5.9.2 Eq. 22] `L_AP = L_AP × Tr_cloud + L_cloud`: render clouds over
  black from the ground into a small hemisphere, take mean transmittance and integrated luminance, and attenuate/add into the
  haze. Today an overcast deck leaves clear-sky-bright haze under it.
- [ ] **S6. Real aerial perspective on clouds.** At the transmittance-weighted depth we already compute (`clouds.ts` ~1973),
  look up the atmosphere's in-scattering + transmittance instead of the hand-tuned `horizonTint` / `exp(−d·3.2e-5)`.
  Do with S5 (same code).
- [ ] **S7. Volumetric light shafts from the march.** [R19 s62] accumulate sun visibility along the march weighted by sample
  length and transmittance, normalise by ray length, modulate the sky scattering term with it. Shafts then exist with the sun
  off-screen. Today: 24-step screen-space radial god rays (`post.ts` ~427). Cheap once S8 puts fog in the march.

## Fog

- [x] **S8. Far fog tier marched beyond the froxels.** *Done in 6.25.0 (`FarFogNode`): fog only, the clouds are still their own march; no fog volumes / local lights in the far tier, as in RDR2.* [R19 s27, s49–51] the far ray march starts where the froxel volume
  ends (blue-noise offset) and integrates fog and clouds with the same material/lighting model; drops fog volumes, probes and
  local lights for cost. Ours: froxels end at 180 m, beyond that only analytic height fog, clouds marched separately.
- [ ] **S9. Data-driven fog.** [R19 s19–23, s44–46]
  - fog map: world-space texture (start height, falloff, density; R11G11B10, 512² over the map) composed from noise + weather + time of day (morning mist that burns off);
  - rain fog under rain clouds, from cloud-map density with a height falloff;
  - fog volumes (sphere/box, artist-placed or on particles/vehicles), additive then alpha blend order so alpha volumes carve interiors;
  - material volume temporally filtered with wind velocity as the motion vector, scaled down by a velocity-magnitude volume to stop interior leaks.
  Today froxel density is procedural and scene-specific (lake mist in code, `froxels.ts` ~149).
- [ ] **S10. Froxel ambient from irradiance probes.** [R19 s36, s47] froxels sample the S4 probe field (sky + bounce × AO);
  far march uses an average sky ambient from a low-res paraboloid, weighted toward the sun/moon.

## Shadows and sky

- [ ] **S11. Bigger cloud shadow map.** [R19 s35] 768² R16F ESM over the whole cloud dome, depth = transmittance-weighted
  ray length (`depth = lerp(depth, t, pow(trans, 4))`), blurred + 6 mips, 1 ray per 4×4 tile per frame. Ours: 256² over
  ±450 m (`SHADOW_SPAN`), then the soft 32 km sun light map beyond.
- [ ] **S12. Earth shadow in the sky.** [R19 s61] Bruneton 4D scattering with earth shadow, LUT update time-sliced, plus a
  32×16×32 frustum volume caching sky scattering/transmittance for forward + deferred. Our 2020-style LUTs can't show it.
- [ ] **S13. Time-slice LUT rebuilds.** [F16 §3.5.1] spread the update over ~19 frames and lerp the last two results.
  Ours re-bakes on the CPU (~1 ms) whenever parameters change; only matters for continuously changing weather.

## Performance / smaller

- [ ] **S14. Single-channel noise volumes.** [F16 §5.4] pre-combine shape/detail noise into one channel to cut bandwidth;
  ours samples RGBA8 64³ + 32³. Measure on the P1000 first, may be noise-level.
- [ ] **S15. Depth-aware ray placement.** [R19 s52–56] checkerboard min/max depth downsample, per-frame ray index offset in a
  checkerboard, move the ray to an under-represented depth in the 3×3 tile neighbourhood; dithered 4-tap blue-noise upscale
  with kernel width from the weighted ray depth. Only needed once fog (S8) puts marched pixels against foliage edges.

## Suggested order

~~S4 + S8~~ (6.25.0) → S7 (nearly free after S8) → S5 + S6 → S1 (+ retune) → S9 → the rest.
