# The renderer · integration notes

[Current guide](../guides/renderer.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 2.1 Backends and fallback

`GamePipeline.create` calls `createGpuRenderer` from `fresnel-engine/webgpu`, which does the following:

1. **Limit negotiation.** It probes the adapter and requests up to 32 sampled textures and samplers per shader stage,
   clamped to what the adapter reports. WebGPU's default is 16. Some drivers, such as NVIDIA on Vulkan/D3D12, cap
   samplers at 16 even when they allow more sampled textures.
2. **Automatic fallback.** If `WebGPURenderer.init()` fails (no `navigator.gpu`, no adapter, a blocklisted driver),
   it retries on three's WebGL 2 backend of the same renderer. The scene, node materials and post chain stay the
   same: TSL compiles to WGSL on WebGPU and to GLSL ES 3.00 on WebGL 2.
3. **Failure reporting.** Device loss (WebGPU) and context loss (WebGL 2) call `onFatal`, so you get an error message
   instead of a black canvas. `onLost` is called as well. Nothing is drawn after it, so start the renderer again.

**Coming back from a lost GPU.** Phones take the GPU from a page when memory runs low. `RendererRecovery` holds the
rules: progress is kept first, recovery happens once by itself, a second loss soon after asks the player
(`showRendererLost`), and a page that is hidden waits until it is shown. You supply the steps.

```ts
import { RendererRecovery, recoveryStores, releaseThenGo, showRendererLost } from 'fresnel-engine';

const recovery = new RendererRecovery({
  key: 'mygame.recovered',
  stores: recoveryStores(),
  stop: () => loop.stop(),
  keep: () => save(),
  cover: () => showLoading(),
  restore: () => releaseThenGo(loop, pipeline, () => location.reload()),
  giveUp: (why) =>
    showRendererLost(document, {
      title: 'The picture stopped',
      text: 'Your progress is saved.',
      why,
      actions: [{ label: 'Try again', run: () => recovery.retry() }],
    }),
});
// GamePipeline.create(scene, camera, { onLost: (why) => recovery.lost(why) })
```

`restore` can also build a new pipeline on a new canvas, as TETHER does, and keep the page. `FirstPicture` checks that
the canvas shows something once a menu has uncovered it.

To check what you got, read `pipeline.backendName` (`'WebGPU' | 'WebGL 2'`), `pipeline.isWebGPU`, and
`pipeline.info`:

- `backendWhy`: one sentence explaining the choice. The demos show it as a tooltip.
- `fellBack`: true if WebGPU was attempted and failed.
- `requiredLimits`: the limits that were requested.
- `stageBindingLimit`: textures per stage actually available.

`?backend=webgl` forces the fallback (`backendFromUrl()`), so you can compare backends on one machine. Every demo
supports it, and the smoke test runs every page both ways.

Things that differ between the backends:

- **Compute shaders run only on WebGPU.** The compute modules (`buildFluid3D`, Render Lab's own swarm) check `isWebGPU`
  and fall back to fragment or CPU paths, or hide themselves.
- **Screen-space contact shadows band on sloped surfaces on the WebGL 2 backend.** The alpine demo sets
  `contactShadows: false` when `!pipeline.isWebGPU`.
- **`THREE.Points` draw 1 px wide on WebGPU.** Use `PointSpriteCloud` instead (§4.4).

### 2.2 `GamePipeline`

`GamePipeline` (`src/webgpu/game/gamePipeline.ts`) is the game-facing renderer. It wraps Render Lab's post chain
(`buildPost`): a scene pass, an optional depth/normal pre-pass, GTAO, SSGI, Hi-Z SSR, energy-conserving bloom, height
and froxel fog, volumetric clouds, god rays, bokeh DoF, motion blur, local tonemapping, grade, lens, and
SMAA/FXAA/TAA/TAAU/FSR 1. On top of that it adds engine quality tiers, resize handling and a post-effect hook.

```ts
const pipeline = await GamePipeline.create(scene, camera, {
  tier: 'medium', // default: ?tier= / ?preset= from the URL, else phone → 'phone', iPad → 'medium', else 'high'
  backend: 'auto', // 'webgl' forces three's WebGL 2 backend; default reads ?backend=webgl
  exposure: 1.05,
  bloomStrength: 0.36, // energy-conserving bloom mix = 0.3 × this; 0 turns bloom off
  settings: { grade: 'cinematic', aa: 'SMAA' }, // any key of src/webgpu/core/features.ts
  world: createWorldQuery({ heightAt: (x, z) => Math.sin(x * 0.03) * 3, waterY: 0 }),
  container: document.getElementById('game'), // default document.body; null = do not attach
});
console.info(pipeline.backendName, pipeline.info.backendWhy, pipeline.info.fellBack);
```

**Settings.** All settings live in one flat object, `pipeline.settings`. `src/webgpu/core/features.ts` is the
catalogue: `GROUPS` lists every control with a description, typical games that use it, a cost class (`free` …
`very high`) and the reason for that cost. Change settings with `set(key, value)`. What a change costs depends on the
key:

- **`CHAIN_KEYS`** (`shadows`, `aa`, `ao`, `giMode`, `ssr`, `dof`, `bloom`, `clouds`, `fog`, `froxelFog`,
  `volumetric`, `godrays`, `contactShadows`, `grade`, `lens`, `motionBlur`, `upscaler`, `mobileBandwidth`, `view` …)
  mark the chain dirty. The next `render()` disposes the post graph, builds a new one, and draws the scene once
  directly so shadow maps exist before the pre-pass binds them. New shader variants then compile, so expect a hitch.
  Do not toggle these keys every frame.
- **`exposure`, `toneMap`, `shadows`** also update the renderer immediately.
- **`renderScale`** resizes the drawing buffer.
- **Any other key** is stored. It takes effect only if something reads it (see §2.3).

```ts
// Uniform-only settings apply immediately; CHAIN_KEYS ('ssr', 'aa', 'bloom', 'dof', …) rebuild the graph next frame.
pipeline.set('exposure', 1.1);
pipeline.setSsr(wetness > 0.3 ? 1 : 0);
pipeline.setDof(1, /* focus distance, m */ 14);

// Transparent/additive things must not write the depth/normal pre-pass (AO, SSR, fog read it).
pipeline.hideFromPrePass(...particles.meshes);

// What SSR reflects: a material takes part through `userData.reflectivity` (0..1; 0 or unset skips the trace).
floorMat.userData.reflectivity = 0.8;          // a number or `float(0.8)`: a per-material uniform
puddleMat.userData.reflectivity = wetMask.mul(0.9); // a TSL node graph: compiled into the pre-pass shader
waterMat.userData.ssrRoughness = 0.08;         // optional: the roughness SSR blurs by (default: see below)

// `extra` overrides post inputs for this frame (fog multiplier, underwater amount, focus …).
pipeline.render(dt, undefined, { fogMul: 0.6 });

const { draws, triangles } = pipeline.stats;
```

SSR reads two values per material in the pre-pass. **Reflectivity** is `userData.reflectivity`: a number or a
`float(…)` constant reaches the shader as a per-material uniform, so materials that differ only in it share one
program, and changing it needs no rebuild. A node graph (a puddle mask, a Fresnel term) is compiled into the
pre-pass shader instead: the engine adds the graph to the material's program key, so each graph gets its own
program, and changing it needs `material.needsUpdate = true`. **Roughness** is `userData.ssrRoughness` if set,
else `clearcoatRoughness` when `clearcoat > 0.5`, else `roughnessNode`, else `roughness`; per material too.
(Up to 6.24 both were baked in when a shader was built, so plain materials with the same settings could get the
first one's reflectivity and roughness.)

The convenience setters map onto `set()`:

| Setter | Effect |
| --- | --- |
| `setExposure(v)` | Sets `exposure`. |
| `setBloom(strength)` | Sets the strength, and `bloom` to `'energy-conserving'` or `'off'`. |
| `setSsr(s)` | Turns `ssr` on when `s > 0` (on tiers that allow it), then fades the reflections by `s` (0..1) through the `uSsrStrength` uniform. Once on, SSR stays compiled: later values, 0 included, only change the uniform, with no rebuild. |
| `setDof(s, focusM)` | Turns `dof` on or off and sets the focus distance. |
| `setMotionBlur(s)` | Turns `motionBlur` on or off. |
| `setAntiAliasing(on)` | Picks AA for the current tier: FXAA, SMAA or TAA. |

The rest of the API:

| Member | Purpose |
| --- | --- |
| `render(dt, sunDir?, extra?)` | Draw one frame. Reads the sun, fog and rain from the attached `GameSky`. `extra: Partial<PostFrame>` overrides inputs for this frame, e.g. `fogMul`, `underwater`, `fireIntensity`, `snow`. |
| `hideFromPrePass(...objs)` | Keep particles, sprites, decals, rain and UI meshes out of the depth/normal pre-pass and the volumetrics. Otherwise GTAO, SSR and fog treat them as solid surfaces. Rebuilds the chain. |
| `setView(scene, camera)` | Render another scene or camera through the same chain from the next frame. Sign Off uses this for its TV room. Rebuilds the chain. |
| `addPostEffect` / `removePostEffect` / `hasPostEffect` / `postEffectIds` | Game post stages (§2.7). |
| `setDeps(deps)` | Attach Render Lab scene systems: terrain shadow map, extra lights, GI, VSM pages, fluid. This re-enables the post features that need them. |
| `world` (option) | A `WorldQuery` for height-aware effects: froxel fog ground, lake mist, AO lakebed mask. Default: a flat, dry world. |
| `invalidate()` | Force a chain rebuild, e.g. after swapping many materials. |
| `stats` | `{ draws, triangles }` of the last frame, all passes included. |
| `postNodes` | The named nodes of the current graph, for inspection. |
| `dispose()` | Releases the chain, the post effects, the resize listener, the canvas and the renderer. Idempotent. |

The canvas follows the visual viewport through `bindViewportResize`, which is safe for the iOS URL bar. On every
resize the pipeline recomputes the pixel ratio as `computeSafePixelRatio(device, renderScale)`: capped at 2 on
desktop, 1.85 on 3× iPhones and 1.5 on iPads. Moving the window to another monitor therefore picks up the new DPR.

### 2.5 Node materials vs classic materials

`WebGPURenderer` draws node materials (`MeshStandardNodeMaterial`, `MeshPhysicalNodeMaterial`,
`MeshLambertNodeMaterial`, `MeshBasicNodeMaterial` …). Classic materials such as `MeshStandardMaterial` still render,
because three converts them to node materials the first time it draws them. The difference is in what you can attach
to them:

| | Node material | Classic material |
| --- | --- | --- |
| Renders on both backends | yes | yes (converted) |
| `fx(material).add(feature)` (§2.6) | yes | no: `fx()` reports "is not a node material" (throws in development) |
| `sky.clouds.injectCloudShadows` | yes | skipped, with a console warning |
| `DynamicFlashLights.injectMaterial` | yes (a feature) | yes (sets `emissiveNode`) |
| `AssetLibrary.applySilhouetteRim` | yes (a feature) | yes (sets `emissiveNode`) |
| `onBeforeCompile` | — | ignored by `WebGPURenderer` (it is a `WebGLRenderer` hook) |

Use node materials for anything you want to extend. To convert a loaded model's materials, use
`toNodeMaterial(src)`. It returns the node twin, with every property copied; given a node material, it returns a
clone that keeps its features.

```ts
// Node material: takes shaderfx features (cloud shadows, flash lights, your own).
const ground = new THREE.MeshStandardNodeMaterial({ color: 0x6d7a5e, roughness: 0.92 });
sky.clouds?.injectCloudShadows(ground);
flashes.injectMaterial(ground);

// Classic material: WebGPURenderer converts it when it first draws it. It renders, keeps `emissiveNode`
// (flash lights work), but cannot take features (fx() requires a node material).
const crate = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });
flashes.injectMaterial(crate);

// GLTFLoader returns classic materials: convert the ones you want to extend.
gltfRoot.traverse((o) => {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh || Array.isArray(mesh.material)) return;
  const node = toNodeMaterial<THREE.MeshStandardNodeMaterial>(mesh.material);
  sky.clouds?.injectCloudShadows(node);
  mesh.material = node;
});
```

The engine's own world systems already use node materials: terrain, foliage, water, decals, particles, weather, the
vehicle paint, city maps, character batches and the stylized toolkits.

### 2.6 Shader features (`shaderfx`)

Up to 5.0, games patched GLSL strings with `onBeforeCompile`. Since 6.0, `fx(material)` from `fresnel-engine/webgpu` keeps
an ordered list of **features** per node material. A feature fills **slots** with TSL:

| Slot | Contents |
| --- | --- |
| `position` | Object space, after skinning and instancing. |
| `color` | Base colour, vec4, including `map`. |
| `normal` | View space, including `normalMap`. |
| `ao` | Multiplies indirect light. |
| `output` | The final lit colour. |
| `roughness`, `metalness`, `emissive` | The matching material properties. |
| `clearcoat`, `clearcoatRoughness`, `clearcoatNormal` | `MeshPhysicalNodeMaterial` only. |

Each slot is a chain: a feature receives the node so far and returns the new one, so features stack.

```ts
const wetness = uniform(0); // a TSL uniform: change `.value` at runtime, no recompile
fx(material).add({
  id: 'my-wet',
  slots: {
    // Each slot receives the node so far (three's default or the previous feature's) and returns the new one.
    color: (prev) => vec4(prev.rgb.mul(mix(float(1), float(0.55), wetness)), prev.a),
    roughness: (prev) => mix(prev, float(0.08), wetness),
  },
});
```

```ts
const set = fx(material);
set.add({ id: 'grime', slots: { color: (prev) => vec4(prev.rgb.mul(fxNoise(vec2(screenUV.x, screenUV.y).mul(40)).mul(0.3).add(0.7)), prev.a) } });
console.info(set.ids(), set.slots()); // ['grime'], [['grime', ['color']]]
set.remove('grime'); // slots are rebuilt from the material's own nodes: nothing is left behind

// Material.clone() copies the composed nodes but not the feature list: carry it explicitly.
const copy = material.clone();
cloneFeatures(material, copy);
```

Rules for writing features:

- **Ids are unique per material.** Adding the same id twice is reported, and in a development build it throws
  (`IS_DEV`). Engine features use fixed ids: `flash-lights`, `silhouette-rim`, `banded-rim`, `print-cut`,
  `terrain-surface`, `grass-wind` …. `fx(m).has(id)` makes your own helpers idempotent.
- **Set the material's own nodes first.** The first `fx(material)` call records `material.colorNode` and the other
  slot nodes as the base of each chain, and every add or remove rebuilds the chains from that record. A node you
  assign directly to a slot property after that point is overwritten at the next rebuild.
- **Clones forget the feature list.** `Material.clone()` copies the composed nodes, so the clone renders with the
  features, but it does not copy the list. Without `cloneFeatures(src, dst)`, removing a feature from the clone is
  impossible and re-adding one applies it twice. `toNodeMaterial()` and `AssetLibrary` clones call
  `cloneFeatures` for you.
- **Use the shared TSL helpers.** `fxNoise(vec2)` and `fxHash(vec2)` are emitted once per shader.
- **Inspect features in the debug view.** `registry` holds every material with features, and the setting
  `view: 'shader features'` lists them.
- **Features cost compile time, not frame time, when you change them.** Each add or remove sets
  `material.needsUpdate`, so the material compiles again. Change values through uniforms instead of adding and
  removing features.

### 2.8 GPU limits: 16 samplers, 8 vertex buffers

The two WebGPU limits that games run into, and how to stay within them:

| Limit | Guaranteed default | How the engine stays inside it |
| --- | --- | --- |
| Sampled textures / samplers per shader stage | 16 | `createGpuRenderer` requests up to 32 where the adapter allows. The game-path materials of Curbside, Exo Genesis and Tethered are compiled in tests and kept within 16 (some within 8 or 12). Render Lab's Ultra configuration is designed to use the negotiated headroom. `pipeline.info.stageBindingLimit` reports the real number; `GamePipeline` and `GameSky` do not adapt to it themselves, so cap point-light shadows and texture layers yourself. |
| Vertex buffers per render pipeline | 8 | Per-instance and per-vertex extras are interleaved into **one** buffer: `TrafficSystem` per-instance car state, `VehicleGlbLibrary` part tags, character data read from a data texture by `instanceIndex`. |

How vertex buffers add up: every non-interleaved `BufferAttribute` is one buffer. An `InstancedMesh` adds one for
`instanceMatrix` and one more for `instanceColor`. A plain textured instanced mesh with colours (position, normal,
uv, matrix, colour) therefore uses 5 already. Pack your extras into one buffer:

```ts
// Four per-instance floats in ONE vertex buffer instead of four (WebGPU: at most 8 vertex buffers per pipeline;
// position/normal/uv, instanceMatrix and instanceColor already use 5).
const state = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 4), 4, 1).setUsage(THREE.DynamicDrawUsage);
geometry.setAttribute('aBrake', new THREE.InterleavedBufferAttribute(state, 1, 0));
geometry.setAttribute('aSiren', new THREE.InterleavedBufferAttribute(state, 1, 1));
geometry.setAttribute('aSteer', new THREE.InterleavedBufferAttribute(state, 1, 2));
geometry.setAttribute('aLight', new THREE.InterleavedBufferAttribute(state, 1, 3));
return new THREE.InstancedMesh(geometry, material, count);
```

Textures add up just as fast: shadow maps, the cloud-shadow map, IBL, PBR layers and data textures all count
against the 16. Over the limit, pipeline creation fails on strict GPUs only, so it can pass on your desktop and fail
on a user's. Check in a Node test. `tests/fixtures/nodeShaders.ts` builds a material to WGSL and GLSL exactly as the
renderer would, including instancing, attributes, lights and shadows:

```ts
/** In a Vitest test (Node, no GPU): build the material to WGSL and GLSL and count what it binds. */
export function shaderLimitCheck(mesh: THREE.Mesh, scene: THREE.Scene, camera: THREE.Camera) {
  compileNodeMaterial(mesh, scene, camera, 'glsl'); // throws on TSL errors for the WebGL 2 backend
  const wgsl = compileNodeMaterial(mesh, scene, camera, 'wgsl');
  return {
    buffers: vertexBufferCount(mesh), // expect ≤ 8
    vertexInputs: wgslVertexInputs(wgsl.vertex), // @location inputs (WebGPU default limit 16)
    fragmentTextures: wgslTextureBindings(wgsl.fragment), // expect ≤ 16 (the default per-stage limit)
  };
}
```

`tests/curbsideNodeMaterials.test.ts` and `tests/exogenesisNodeMaterials.test.ts` use this pattern for real scenes,
with a lit scene that includes a shadow-casting sun. Node compilation does not cover driver-side pipeline validation;
the smoke test does (§11).

### 13.1 AgX Colour Grade, `toneMapNode` and Threshold Bloom (`core`)

`src/webgpu/grade/agxGrade.ts` implements a custom AgX tone curve followed by a 7-uniform colour grade (exposure,
dark/bright saturation, pink mids, contrast, shadow tint, highlight tint). Pass it into `GamePipeline` via
`toneMapNode` and enable `bloomThreshold: true` so `EnergyBloomNode` runs in additive threshold mode (all parameters
are uniforms — zero shader recompiles across a day/night cycle). Compiled snippet: [`tests/docs/renderingAndLook.ts`](../../tests/docs/renderingAndLook.ts).

```ts
const gradeU = createAgxGradeUniforms(AGX_GRADE_PRESETS.default);
const pipeline = await GamePipeline.create(scene, camera, {
  toneMapNode: (hdr) => agxGradeNode(hdr, gradeU),
  bloomThreshold: true,
  exposure: 1.0,
});
pipeline.setBloomThreshold(0.82);
pipeline.setBloomStrength(0.62);
gradeU.setExposure(1.38);
```
