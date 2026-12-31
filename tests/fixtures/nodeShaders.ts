/**
 * Compile three node materials to WGSL and GLSL ES 3.00 in Node (no GPU): a `WebGPURenderer` on a stub canvas
 * provides the node library and lighting, and `WGSLNodeBuilder` / `GLSLNodeBuilder` generate the shaders exactly
 * as the renderer would for that object (instancing, attributes, lights and shadows included). Pipeline creation and
 * driver-side validation still need a browser (covered by the smoke test).
 */
import * as THREE from 'three/webgpu';
import { mrt, output, velocity } from 'three/tsl';
import { installSingleBranchBuilds } from '../../src/webgpu/core/branchBuilds';

export interface CompiledShaders {
  vertex: string;
  fragment: string;
}

const stubCanvas = {
  style: {},
  width: 1,
  height: 1,
  addEventListener() {},
  removeEventListener() {},
  getContext() {
    return null;
  },
};

/**
 * One renderer per target language, as at runtime (a renderer has one backend): TSL `Fn().setLayout()` functions
 * cache their generated code in the renderer's global node cache, so one renderer shared by both builders hands
 * GLSL to the WGSL parser (or vice versa) for the second backend.
 */
const renderers = new Map<'wgsl' | 'glsl', THREE.WebGPURenderer>();
function getRenderer(backend: 'wgsl' | 'glsl'): THREE.WebGPURenderer {
  let renderer = renderers.get(backend);
  if (!renderer) {
    installSingleBranchBuilds();
    renderer = new THREE.WebGPURenderer({ canvas: stubCanvas as unknown as HTMLCanvasElement });
    renderers.set(backend, renderer);
    renderer.shadowMap.enabled = true;
    // No device: answer the capability queries the builders make (instance-matrix UBO size) with WebGPU's default.
    (renderer.backend as unknown as { capabilities: { getUniformBufferLimit(): number } }).capabilities.getUniformBufferLimit = () => 65536;
    // ...and the optional-feature query (no `float32-filterable`: float textures bind as unfilterable, as on most GPUs).
    (renderer as unknown as { hasFeature(name: string): boolean }).hasFeature = () => false;
    // ...and that depth textures can be compared, which a shadow asks.
    (renderer as unknown as { hasCompatibility(name: string): boolean }).hasCompatibility = () => true;
    // r188 NodeBuilder.js checks `renderer._bindings !== undefined`, crashing when uninitialized `_bindings` is `null`.
    (renderer as unknown as { _bindings: { getSharedBindGroup(g: unknown): unknown } })._bindings = { getSharedBindGroup: (g) => g };
  }
  return renderer;
}

/** A built node material: the generated shaders plus the nodes the renderer would run after each object update. */
export interface BuiltNodeMaterial extends CompiledShaders {
  /** `OnAfterObjectUpdate` / `updateAfter` nodes (e.g. three's previous-instance-matrix copy on the velocity path). */
  updateAfterNodes: Array<{ updateAfter(frame: unknown): unknown }>;
  /** three's builder, as the renderer reads it (bindings, attributes, update nodes). */
  builder: THREE.NodeBuilder;
}

/** Build `object`'s material (or `material`) for `backend` the way the renderer would. Throws on node errors. */
export function compileNodeMaterial(
  object: THREE.Object3D,
  scene: THREE.Scene,
  camera: THREE.Camera,
  backend: 'wgsl' | 'glsl',
  material?: THREE.Material,
): CompiledShaders {
  const { vertex, fragment } = buildNodeMaterial(object, scene, camera, backend, { material });
  return { vertex, fragment };
}

/**
 * As {@link compileNodeMaterial}, optionally with an MRT bound (`mrt`: e.g. a pre-pass's) or a velocity MRT (motion blur / TRAA: `builder.needsPreviousData()`
 * is true, so instancing and skinning build their previous-frame paths), lit by `lights`, returning the after-update
 * nodes too.
 */
export function buildNodeMaterial(
  object: THREE.Object3D,
  scene: THREE.Scene,
  camera: THREE.Camera,
  backend: 'wgsl' | 'glsl',
  opts: { material?: THREE.Material; velocity?: boolean; mrt?: THREE.MRTNode | Record<string, THREE.Node>; lights?: THREE.Light[]; lighting?: THREE.Lighting } = {},
): BuiltNodeMaterial {
  const r = getRenderer(backend);
  const prevLighting = r.lighting;
  // A pass's own (`PassNode.lighting`), and the lights a render would have found in the scene.
  if (opts.lighting) r.lighting = opts.lighting;
  if (opts.lights) r.lighting.getNode(scene).setLights(r.lighting.enabled ? opts.lights : []);
  const prevMrt = r.getMRT();
  const prevTarget = r.getRenderTarget();
  let target: THREE.RenderTarget | null = null;
  if (opts.velocity) r.setMRT(mrt({ output, velocity }));
  if (opts.mrt) {
    // A pass's MRT (e.g. the post chain's pre-pass): the outputs are only built into a render target with those
    // textures. Takes a built `mrt(...)` node or its name -> node map.
    const outputs = (opts.mrt as THREE.MRTNode).isMRTNode
      ? (opts.mrt as THREE.MRTNode).outputNodes as Record<string, THREE.Node>
      : opts.mrt as Record<string, THREE.Node>;
    const names = Object.keys(outputs);
    target = new THREE.RenderTarget(1, 1, { count: names.length });
    names.forEach((n, i) => { target!.textures[i].name = n; });
    const builtMrt = mrt(outputs);
    const ud = (opts.mrt as { isMRTNode?: boolean; userData?: Record<string, unknown> });
    if (ud.isMRTNode && ud.userData) (builtMrt as { userData?: Record<string, unknown> }).userData = ud.userData;
    r.setMRT(builtMrt);
    r.setRenderTarget(target);
  }
  try {
    return buildWith(r, object, scene, camera, backend, opts.material);
  } finally {
    r.lighting = prevLighting;
    r.setMRT(prevMrt);
    if (target) {
      r.setRenderTarget(prevTarget);
      target.dispose();
    }
  }
}

function buildWith(
  r: THREE.WebGPURenderer,
  object: THREE.Object3D,
  scene: THREE.Scene,
  camera: THREE.Camera,
  backend: 'wgsl' | 'glsl',
  material?: THREE.Material,
): BuiltNodeMaterial {
  const Builder = backend === 'wgsl' ? THREE.WGSLNodeBuilder : THREE.GLSLNodeBuilder;
  const b = new Builder(object, r) as THREE.NodeBuilder & {
    scene: THREE.Scene;
    camera: THREE.Camera;
    material: THREE.Material;
    lightsNode: unknown;
    vertexShader: string;
    fragmentShader: string;
    updateAfterNodes: BuiltNodeMaterial['updateAfterNodes'];
    build(): unknown;
  };
  b.scene = scene;
  b.camera = camera;
  b.material = material ?? ((object as THREE.Mesh).material as THREE.Material);
  b.lightsNode = (r as unknown as { lighting: { getNode(s: THREE.Scene, c: THREE.Camera): unknown } }).lighting.getNode(scene, camera);
  b.build();
  // three names a WebGPU sampler of its own for a `sampler2D` parameter too; GLSL has none, so the shader can't compile.
  const stray = backend === 'glsl' ? /\bnodeUniform\d+_sampler\b/.exec(b.vertexShader + b.fragmentShader) : null;
  if (stray) throw new Error(`GLSL with a sampler WebGL 2 does not have: ${stray[0]}`);
  return { vertex: b.vertexShader, fragment: b.fragmentShader, updateAfterNodes: b.updateAfterNodes, builder: b };
}

/** Number of `@location(n)` vertex inputs of a WGSL vertex shader (WebGPU caps vertex buffers at 8; attributes too). */
export function wgslVertexInputs(vertex: string): number {
  const m = vertex.match(/fn main\(([\s\S]*?)\)/);
  return m ? (m[1].match(/@location\(/g) ?? []).length : 0;
}

/** Sampled textures bound by a WGSL shader stage (`texture_*` bindings; WebGPU's default per-stage limit is 16). */
export function wgslTextureBindings(code: string): number {
  return (code.match(/var\s+\w+\s*:\s*texture_/g) ?? []).length;
}

/** Does a vertex shader built with `velocity` say where its corners stood in the last frame, or leave the template's own? */
export function previousIsPlaced(vertex: string): boolean {
  const last = [...vertex.matchAll(/^\s*positionPrevious = (.*);$/gm)].at(-1)?.[1];
  return last !== undefined && last !== 'position' && !last.includes('positionPrevious');
}
