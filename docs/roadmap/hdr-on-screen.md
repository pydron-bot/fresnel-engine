# HDR on screen: the plan

[Plan and priorities](../../plan.md) · [All walkthroughs](README.md)

A study made before any of it was built. It says what was read in the code, computed, found on the web or not checked.

Read at `wip/hdr` e58f177 (three 0.186.1). Nothing in a worktree was changed. Marks: **[code]** read here, **[calc]** computed here from the
real grade (`hdr/calc/c.ts`), **[web]** search excerpt (most spec sites were not reachable, so
I read summaries, not the pages), **[memory]** unchecked. No browser or build was run.

## 0. Result in short

- **Keep the SDR picture exactly as it is and carry "how much brighter than white" beside it, in the alpha channel that is always 1 today.** The
  last pass multiplies. Every 8-bit copy, FXAA, SMAA and RCAS stays 8-bit and display-referred; only the canvas becomes float.
- Correction to the brief: **no Curbside level draws straight to the canvas.** `island/sky.ts:14-20` describes the *original* game; "The port grades the
  whole frame in the output pass on every tier". All levels of all three games have a half-float scene picture and one output pass. That makes this much smaller.
- **A tone curve alone will show little on a phone.** The games' lights are painted dim: after exposure a white wall at noon is 0.51, a headlight glow at
  night 1.02, the phone's sun 0.71 at most. The sun, headlight cores and lighthouse need a light level of their own that only HDR uses.
- The canvas is 8 instead of 4 bytes a pixel (not 16 instead of 8): about +8 MB and +0.33 GB/s on an iPhone in Curbside. Small.

## 1. From scene light to canvas today

Common road, `src/webgpu/post/post.ts` [code]. "Clamps" = loses what is above white.

| Step | Where | Format | Above 1? |
|---|---|---|---|
| Scene pass (three's PassNode) and fog | post.ts scenePass | rgba16float | kept |
| `finite` cap (NaN/inf guard) | post.ts:176-187 | – | capped high, fine |
| TAA/TAAU, motion blur | 1668-1713 | rgba16float | kept |
| Late layer (effects, soon flares), premultiplied over | 1714-1740, lateLayer.ts | rgba16float | kept |
| DoF, bloom | 1742-1771, bloom.ts:78 | rgba16float | kept (firefly cap 64) |
| Curbside headlight light, VRS, local tone map, white balance | 1772-1832 | – | kept |
| **Tone curve** `outputOpts.toneMap` or the renderer's | 1837 | – | **clamps**: `agxGrade.ts` log2 max 4.026, `clamp(mOut*poly,0,1)`, final `clamp(c2+…,0,1)`; CPU twin the same |
| sRGB encoding (`renderOutput`) | 1837 | – | does not clamp rgb; clamps alpha to 0…1 and **premultiplies by it** (three `RenderOutputNode.setup`) |
| Display grade / Purkinje | 1840-1857 | – | **clamps** (1855), assumes 0…1 |
| **SMAA source** | 1863 | **rgba8** | **clamps** |
| **FXAA source** | 1873 | **rgba8** | **clamps** |
| SMAA edges, weights | smaaInline.ts:53-54 | rgba8 | data, fine |
| Lens (CA, vignette, grain) | 1875-1897 | – | **clamps** (1895). Off in all three games |
| FSR: EASU target | cameraOptics.ts:406 | **rgba8** | **clamps**; not run after FXAA/SMAA |
| FSR: RCAS | cameraOptics.ts:494-519, rcasLobe.ts | – | **clamps** (518), sets alpha 1, and its lobe formula assumes 0…1 |
| Debug views, split wipe, path-trace view | 1910-1975 | – | clamp; leave SDR |
| Games' post effects | gamePipeline.ts:1874-1899 | – | get display-referred sRGB; no game here uses one (only samples, signoff) |
| Canvas quad | post.ts:1977-1978 | bgra8/rgba8 | **clamps** |

**Curbside phone** = preset `Phone` (features.ts:555) + `curbsideLookSettings` (bloom off, lens off, grade off): scene (16f) → late layer → AgX grade →
sRGB → **FXAA source (8-bit)** → FXAA → `convertToTexture` for FSR (post.ts:1902; **16f by three's default**, though it only holds 8-bit
values) → RCAS → canvas. So two copies after the tone curve.
**Medium/High**: grade → 8-bit copy → SMAA blended in the output pass. **Ultra** (TAAU): grade straight in the output pass, no 8-bit copy.
**Storm Rescue** `main.ts:63-68`, same chain, `agxGradeNode`; exposure follows the sky (`world.ts:398`).
**Tethered** `render.ts:354`: `agxGradeNode` then `.pow(2.2)`: a different curve; the gain below works on it because it is separate from the curve.

The special case, **Curbside's raw sky** (phone, low, medium; `sky.ts:39`): the dome clamps its colour to 0…1 (`sky.ts:330`), looks up the grade's inverse
(table capped at 0.985, `sky.ts:126-128`) and divides by the exposure. After exposure that is at most **0.63/0.67/0.71** [calc]. So on phones the sun disc, a white cloud
and a pale horizon arrive as the same value: no curve can tell them apart, and the sun can never pass white unless the dome says so.

**CSS over or on the canvas**: Curbside's "Neon filter" puts `filter: contrast() saturate()` on the canvas (`index.html:16`), its vignette is a CSS layer, Storm Rescue's menus blur the
backdrop. A CSS filter on the canvas may well flatten it to SDR [memory, must be seen on the phone]: with that filter on, turn HDR off.

## 2. What three r186 does

- `outputType: HalfFloatType` → canvas format `rgba16float` (WebGPUUtils.js:264-297) and `toneMapping: {mode:'extended'}` (WebGPUBackend.js:356-366), colour
  space left at the default `srgb`: values are extended sRGB-encoded, as in our test page. Nothing else changes.
- The sRGB function has no clamp (ColorSpaceFunctions.js:38-48); above 1 it carries on correctly. three's own tone curves all end in 0…1.
- Our pipeline turns three's output conversion off (`outputColorTransform = false`) and the canvas gets one full-screen quad, so `needsFrameBufferTarget` is false: no hidden extra copy.
- **Pipeline keys** hold the colour format (`getRenderCacheKey`, `needsRenderUpdate`, WebGPUBackend.js:2375-2470; also ours, `sharedPipelines.ts:38-44`). Only the
  output quad(s) draw to the canvas. **Scene materials, instance twins, shadows and all warm-up work are untouched**: one new pipeline per output graph.
- **Switching while running, without a new renderer**: three reads `backend.parameters.outputType` anew on every use and caches only the context. Setting it and calling
  `context.configure()` again is enough. **Read from the code, not run**: a small check is ready (`node hdr/switch/run.mjs`: switches three times, reads the canvas back) but waited 30 minutes for a machine slot and was stopped. Run it first; if it fails, choose the format at start and offer a reload.
- `configure()` empties the canvas. Order: set `outputType`, rebuild the output pass ahead (`markDirty('hdr')`, the existing async apply), and only when ready `configure()` and draw **in the same task**.
  Trap: `holdCanvas.ts:31-40` makes its stand-in texture from `getConfiguration().format`; it must take the *new* format during that build, or validation fails.
- `createGpuRenderer` already takes `rendererParams` (renderer.ts:46, 143), so `outputType` can be passed today. `powerPreference` etc. unaffected.
- **Several worlds on one renderer** (Curbside's crossings): `fork` options are copied by hand in `curbside-city/main.ts:326` and `travel/nextPlace.ts:87`, and `createPipeline` in `main.ts:343-355`
  lists them again. A new option forgotten there silently turns HDR off after the first bridge.
- **WebGL 2 fallback: no HDR.** three's fallback never reads `outputType`; there is no released, portable way for a WebGL canvas [memory: Chrome has an experiment, `drawingBufferStorage`]. The setting is hidden there.

**What reads the canvas** [code]: `firstPicture.ts:119-133` (16×12 through a 2D canvas: only "is it flat?", fine; its resize works the same), `profiler.ts:155` (`toDataURL`: an SDR picture), visual tests `still.mjs:134-145`
(2D canvas, 8-bit), Playwright screenshots (SDR). `launchImage.ts`, maps and thumbnails draw canvases of their own. Curbside has no photo mode. `readRenderTargetPixelsAsync` users read their own targets. A 2D canvas
is SDR, so a snapshot should clip at white, which is today's picture within a rounding step (Chromium's conversion of an `extended` canvas not tried).

## 3. Cost on a phone

iPhone of 393×852 points: ratio min(3; 1.85)·0.78 = 1.443 (`core/quality.ts:31-37`; Curbside caps at 1.2 only with the storm/bay options) → 0.70 million pixels.

| | today | HDR |
|---|---|---|
| Canvas, one buffer | 4 B/px = 2.8 MB | 8 B/px = 5.6 MB |
| Canvas, three buffers (count is [memory]) | 8.4 MB | 16.7 MB |
| Per frame, extra: written once, read once by the system | – | +5.6 MB ≈ 0.33 GB/s at 60/s |
| FXAA source, SMAA copies | 4 B/px | **4 B/px** (gain in alpha) |
| Copy FXAA → RCAS | 8 B/px | may go to 4 B/px in HDR mode: takes back ~2.8 MB per frame each way |

- **Tile memory**: the output pass has one colour target; 8 B/px is what the scene pass already uses, so the peak does not rise. **Blending**: none on the canvas; all blending already happens on 16f targets.
- Shader: about ten instructions in the output pass, one multiply-add at the end. The area limiter (4.4): 64 texture reads per *frame*.
- Had the copies gone to 16f instead: +2.8 MB per copy and double bandwidth for FXAA's 9–30 reads per pixel. Not needed.
- The real cost is the **screen**: more light means more battery and heat, and iOS lowers the headroom in long use (one developer reports it sinking to 1 [web]). Only a phone can tell.

## 4. Proposal

### 4.1 SDR picture plus gain

In the output stage, only when built for HDR:

```
m     = max(r,g,b) of the linear picture before the curve × exposure     // exposure WITHOUT flashes
a     = clamp( log2(m / 1.25) / log2(10 / 1.25), 0, 1 )                  // 0 for everything up to 1.25
sdr   = today's curve, grade and sRGB encoding, unchanged                 // rgb
copies, FXAA, SMAA, RCAS: rgb as today, a rides along in alpha           // 8 bits are enough: < 1 step of 255
out   = sdr + (sdr + 0.055) · a · K          K = peak^(1/2.4) − 1         // canvas alpha = 1
```

The last line is exactly "linear light × (1 + a·K)^2.4", written in encoded values, so it needs no decoding. **a = 0 changes nothing, K = 0 gives the SDR picture.** K is a uniform: strength, day/night, moving to another screen
and the limiter never compile anything. Details for the builder: compute `a` outside `renderOutput` (it premultiplies by alpha); FXAA's and SMAA's luma use rgb only and both return the source's alpha; RCAS must return the centre pixel's alpha
(build-time branch, or the SDR shader changes); apply the last line after the games' post effects, taking `a` from the picture before them (effects may write any alpha).

### 4.2 The curve in numbers [calc, Curbside's own grade]

Grey through today's curve: 0.18 → 206, 0.48 → 243, 0.6 → 250, **0.76 → 255** of 255. All above 0.76 is white today. HDR starts at 1.25, so a gap of ×1.6 separates "white" from "light".
Three candidates, all identical to today below their start; numbers are multiples of white (brightest channel):

- **C "straight"**: linear light above 1, cut at 4.  **B "soft roll-off"**: slope 1 from 1.25, eases into the peak.  **D "log, chosen"**: 4.1.

| Seen in Curbside | x after exposure | today | C | B, peak 4 (night 2.5) | **D, peak 4 (night 2.5)** |
|---|---|---|---|---|---|
| White wall, noon (albedo 0.85) | 0.51 | 0.95 | 0.95 | 0.95 | **0.95** |
| White wall, 18:12 sun | 0.80 | 1 | 1 | 1 | **1** |
| Blue sky, noon | 0.38 | 0.90 | 0.90 | 0.90 | **0.90** |
| White cloud edge | 0.42 | 0.87 | 0.87 | 0.87 | **0.87** |
| Whole wall lit by a blast flash (exposure ×1.87) | 0.95 | 1 | 1 | 1 | **1** |
| Sun disc, high tier, as painted today | 1.64 | 1 | 1.64 | 1.29 | 1.26 |
| Sun disc, **phone**, as painted | ≤ 0.71 | 1 | 1 | 1 | **1: nothing happens** |
| Sun disc with a level of its own (x = 8) | 8 | 1 | 4 | 3.50 | **3.56** |
| Lit window, night | 1.21 | 1 | 1.21 | 1 | **1** |
| Headlight glow, night, phone, as painted | 1.02 | 1 | 1.02 | 1 | 1 |
| Two glows overlapping | 2.4 | 1 | 2.4 | 1.68 | **1.39** |
| Headlight with a flare core of 3 (wip/flare) | 4.4 | 1 | 4 | 2.22 | **1.81** |
| Neon tube, shop (2.2–2.5) | 2.8 | 1 | 2.8 | 1.84 | **1.49** |
| Siren lens (emissive 9) | 9.4 | 1 | 4 | 2.48 | **2.45** |
| Muzzle flash, night / noon | 3.85 / 1.43 | 1 | 3.85 / 1.43 | 2.12 / 1.14 | **1.71 / 1.12** |
| Fireball, two layers, night | 8.2 | 1 | 4 | 2.46 | **2.32** |

(The wall and sky colours are worked out from the sky keys, not measured in a frame. Measure them first: step 1.)
**C** glares: lit windows and every glint pass white, and the hard cut shows as a flat disc. **B** gives neon and muzzle flashes nearly as much as the sun. **D** keeps an order (window < neon < headlight < siren < sun) with little for the
things that are everywhere. Recommended. A white road at noon is at x ≈ 0.5 and would have to be 2.5 times brighter to gain anything.
Colour: the grade turns strong lights white or pale (pink neon → 1/0.79/1), HDR makes that pale pink brighter, not more pink. Giving back colour as `a` grows would look better but does not fit in one alpha channel; look at it first.

**Peak**: 4 by day, 2.5 at night (K follows `night` smoothly; the eye is adapted, and at low brightness an iPhone has headroom to spare). Reports for one iPhone: about 8 at up to 60 % brightness, 2.2 at 100 % [web, forum]. What is over the headroom is cut off by
the screen, so 4 loses its top steps at full brightness and nothing else breaks. In sunlight outdoors expect little effect.

### 4.3 Lights that need a level of their own

Only in HDR, only where the picture is already pure white, so the SDR part does not change:
1. **Sun disc** (`island/sky.ts:210`): build time `hdr` flag; add `disc mask × (1 − cloud cover) × 8 / exposure` to the result *after* the inverse table (line 333). Moon: x ≈ 1.8. Houses hide it through depth as now. The engine's own sky (`GameSky`, `nightSky.ts`) needs a look of its own.
2. **Headlight cores** (`carLights.ts:302`, 0.9 today), **lighthouse** (Storm `effects.ts:213-215`, at most 2 before exposure) and searchlights: best through wip/flare's `core`, which hides behind things and fades already.
3. **Neon, lamps, fire, sirens**: leave as painted. They gain on their own.
Keep these as one engine uniform (`pipeline.hdrLift`, 0 in SDR), not per-game constants.

### 4.4 Bloom, flares, glare, flashing

- **Bloom** stays before the curve with the same strength and threshold: its wide glow is far below 1.25 and looks as today; only cores gain. If a real sun plus painted glow is too much, lower bloom strength in HDR later, by eye.
- **Flares** (wip/flare, uncommitted: `src/vfx/lensFlares.ts`): drawn in the late layer in linear light, so they pass through unchanged. Sun `core: 5` × 0.42 exposure = 2.1 at noon → about 1.5; for a true sun multiply `core` only by the lift. `glow` 0.12–0.42 and
  `ghost` ≤ 0.022 stay below white, as they should: haze and reflections are not light sources. Phones draw this layer at half size: a small core may flicker more in HDR; look at it.
- **Glints** (wet road, car paint) can pass 1.25 on single pixels: sparkle, but also shimmer, which HDR makes stronger. FXAA carries `a` with the colour. If it crawls, take `m` as the smaller of the pixel and 2× its neighbourhood mean.
- **Flashing.** Guidance: more than three flashes a second are risky when they cover over 25 % of a 10° field; below 160 cd/m² a change of 20 cd/m² counts as a flash; from 160 cd/m² (HDR) a contrast of 1/17 [web: ITU-R BT.1702-3, WCAG 2.3.1]. Any full HDR flash counts, so limit **area**:
  1. `m` uses the exposure *without* `exposureFlash` and lightning (`game.ts:9773-9779`): a flash that lights the street cannot lift walls above white.
  2. **Area limiter on the GPU**: a 1×1 target averages `a` at 64 points of the display copy (Ultra: of the scene picture) before the output pass; K is scaled by `min(1, 0.08 / mean)`. Down at once (same frame), up over 0.5 s. A sun and some lamps are 1–2 %; a fireball in your face or a lightning sky goes back to today's white.
  3. "Reduce motion" on (`settingsSections.ts:161`) or `prefers-reduced-motion`: peak 1.5 at most and no lift for flashes. 4. Muzzle flashes, lightning and blasts never get a lift.
  This makes HDR no riskier in area than today; it is not a certified test, and today's SDR flashes are not judged here.

### 4.5 Opting in, switch, screens

- Engine: `GamePipelineOptions.hdr?: { exposure: node; peak?: {day, night} }` (absent = today's code path, not one node different), `pipeline.setHdr(0…1)`, `pipeline.hdr` → `{ possible, on }`. Requires a `toneMapNode`; three's own curves have other shoulders.
- `possible` = WebGPU, `getConfiguration()?.toneMapping?.mode === 'extended'` after configuring, and `(dynamic-range: high)`.
  - `(dynamic-range: high)`: Safari on iOS since 13.4, Chrome [web]. It says "could be", not "does", and not how much. WebKit reports exist of it matching on Macs that then showed no HDR, and of macOS Safari accepting `extended` and still showing SDR (2025) [web]. Harmless: the picture is then today's.
  - `(video-dynamic-range: high)`: apparently not in Safari on iOS [web]; about video. Don't use.
  - Headroom: no released API. Chromium has a proposal for `ScreenDetailed`, behind a flag, with a change event [web]. CSS Color HDR says the platform doesn't expose it, for privacy [web]. Build nothing on it.
  - CSS `dynamic-range-limit: no-limit` on the canvas is the initial value [memory]; harmless to state. Safari 26's release notes list HDR in WebGPU canvases [web]; the owner has seen the check page work on their screen.
- **Settings, Display section**, shown only when `possible`: **"Brighter lights (HDR)": Off / Soft / Full**; note: "Sun, headlights and neon shine brighter than white." Soft = peaks 2.5/1.8, Full = 4/2.5. **Default Off until the owner has judged it on the phone, then Full on phones that can** ("Automatic" adds a third state nobody can check).
- Canvas format is chosen when the renderer is made; turned on in play, use the switch from section 2.
- **Another screen**: listen to the query's `change`; K goes to 0 or back over 0.5 s, the float canvas stays, nothing compiles. **Low Power Mode**: no web API; I found nothing on what iOS does. If headroom goes to 1, the screen cuts at white = today's picture. Curbside's own Battery saver should turn HDR off.
- HUD: HTML stays at ordinary white. iOS may take a moment to raise the screen's light when HDR first appears, and white HTML can look greyer beside it [memory]: turn K up over 0.5 s after the title, not with the first frame.

### 4.6 SDR byte for byte

`hdr` absent or off: `outputType` undefined, `buildPost` takes the old branch, same nodes. Tests: (1) unit: with `hdr` absent the WGSL of every pass equals a stored hash taken before the change, on phone, medium, high and ultra; (2) approved pictures unchanged without re-approving (headless
has no `(dynamic-range: high)`, so they stay SDR); (3) canvas format is the preferred one.
With HDR on and K = 0 the picture equals SDR within one step of 255, not bytes: the 8-bit canvas rounds after RCAS and the float one doesn't.

## 5. Testing without an HDR screen

- **Curve**: a CPU twin `hdrGainCpu` beside `evalAgxGradeCpu`. Tests: gain 1 for all x ≤ 1.25; never falling; ≤ peak; the table above; output line equals decode × gain × encode to 1e-6 (three uses 0.41666, not 1/2.4: use the same number).
- **Float canvas**: three configures it with COPY_SRC, so `copyTextureToBuffer` of `getCurrentTexture()` in the frame's task reads real values. A 2D copy, `toDataURL` and screenshots should clip to 0…1 (the same check prints it; not run yet), so they judge only the ordinary part.
- **Curbside phone, headless** (`?tier=phone&hdr=force`): noon road and houses: nothing above 1.0; looking at the sun: maximum 3–4 and less than 2 % of pixels above 1; night with headlights: 1.3–2.5; a wall of fire: limiter holds the mean. min(value, 1) must equal the SDR picture within 1–2 steps.
- An **exposure view** (`?hdrview`): pixels above 1 painted green/yellow/red. This finds glints and white walls without an HDR screen.

## 6. Plan for one builder

Base it on `wip/richer2`/`wip/flare` once merged: they change `post.ts`, `gamePipeline.ts`, `sky.ts`, `settingsSections.ts` and both fork lists too.

1. **Measure (half a session).** `?hdrview` or a readback of `x` in the real games at noon, evening, night: wall, road, snow (Northridge), cloud, sun, headlight, neon, fire. *Accept*: a table of real x; start 1.25 confirmed or moved, per game (Storm Rescue and Tethered are unmeasured).
2. **Smallest useful step: Curbside, WebGPU, `?hdr=1`, chosen at start.** `outputType`, gain in alpha, RCAS alpha, last line, sun disc lift, fork lists, `?hdr=0…1` as strength. *Accept*: section 4.6 tests green; readback tests of section 5 on phone and high; after a crossing still HDR; no extra pipeline but the output's; no GPU validation message. **Then the owner looks**: this decides whether to go on.
3. **Limits**: area limiter, flash-free exposure, day/night peak, reduce motion, Neon filter, battery saver. *Accept*: a full-screen fireball and lightning give a mean gain below the limit in the same frame; siren 2.5 a second unchanged in area.
4. **Setting and screens**: Settings entry, saved; switching in play without a black frame; `change` event. *Accept*: toggling 20 times: no error, no growth of textures or pipelines; canvas never empty (read back).
5. **Flares and lights**: `core` lift for sun, headlights, searchlight, lighthouse. Then **Storm Rescue**, then **Tethered**.
6. Docs, changelog, default decided by the owner.

**What could go wrong**: iOS shows the float canvas's ordinary part slightly differently from an 8-bit one (then everything shifts: compare with an HTML swatch); the switch to HDR visibly changes the whole screen's brightness; heat and battery; shimmering glints; the CSS filter; memory on older phones
(turn off with the "phone resolution" steps of `phonePacing.ts`); a browser that accepts `extended` and tone-maps rather than cuts; screen recordings and iOS screenshots look different; three's private fields change with an update (keep the switch in one file with a test).

## 7. What only an HDR screen can judge, and the page for it

Peak by day and night, whether the start at 1.25 leaves white walls calm, HUD beside bright lights, eye strain after ten minutes at night, the brightening when HDR starts, full brightness and sunlight, Low Power Mode, heat.

- **Page** (`hdr-check.html`, second part): one night street and one noon street as stored linear pictures, run through the real curve, in strips: Off | Soft 2.5/1.8 | Full 4/2.5 | Strong 6/4, a slider under them, plus an ordinary HTML white square touching the white wall: they must look the same.
- **In the game** (`?hdrsplit=1`): left half today, right half HDR, with a slider for peak and start (all uniforms: K depends on `screenUV.x`). This is the honest one, and it comes free with step 2.
- Ask three things: "Is the road or a wall too bright anywhere?", "Does the sun look like a light?", "Would you leave it on at night in bed?"

## 8. Sources

[Safari 26 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes.md) · [WebKit: canvas tone mapping, macOS report](https://bugs.webkit.org/show_bug.cgi?id=272702) · [Chrome: tone mapping mode](https://developer.chrome.com/blog/new-in-webgpu-129) ·
[dynamic-range support](https://caniuse.com/wf-dynamic-range) · [video-dynamic-range support](https://caniuse.com/wf-video-dynamic-range) · [WebKit: query true without HDR](https://bugs.webkit.org/show_bug.cgi?id=254489) · [dynamic-range-limit](https://developer.mozilla.org/en-US/docs/Web/CSS/dynamic-range-limit) ·
[Headroom proposal](https://lists.w3.org/Archives/Public/public-colorweb/2025Jun/0000.html) · [CSS Color HDR](https://www.w3.org/TR/2026/WD-css-color-hdr-1-20260303/) · [iPhone headroom reports](https://developer.apple.com/forums/thread/730672) · [currentEDRHeadroom](https://developer.apple.com/documentation/uikit/uiscreen/currentedrheadroom.md) ·
[BT.1702-3](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.1702-3-202311-I!!PDF-E.pdf) · [WCAG three flashes](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html)
