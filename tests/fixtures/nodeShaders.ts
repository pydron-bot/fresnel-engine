/**
 * Compile three node materials to WGSL and GLSL ES 3.00 in Node (no GPU): a `WebGPURenderer` on a stub canvas
 * provides the node library and lighting, and `WGSLNodeBuilder` / `GLSLNodeBuilder` generate the shaders exactly
 * as the renderer would for that object (instancing, attributes, lights and shadows included). Pipeline creation and
 * driver-side validation still need a browser (covered by the smoke test).
 */
import * as THREE from 'three/webgpu';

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
    renderer = new THREE.WebGPURenderer({ canvas: stubCanvas as unknown as HTMLCanvasElement });
    renderers.set(backend, renderer);
    renderer.shadowMap.enabled = true;
    // No device: answer the capability queries the builders make (instance-matrix UBO size) with WebGPU's default.
    (renderer.backend as unknown as { capabilities: { getUniformBufferLimit(): number } }).capabilities.getUniformBufferLimit = () => 65536;
    // ...and the optional-feature query (no `float32-filterable`: float textures bind as unfilterable, as on most GPUs).
    (renderer as unknown as { hasFeature(name: string): boolean }).hasFeature = () => false;
  }
  return renderer;
}

/** Build `object`'s material (or `material`) for `backend` the way the renderer would. Throws on node errors. */
export function compileNodeMaterial(
  object: THREE.Object3D,
  scene: THREE.Scene,
  camera: THREE.Camera,
  backend: 'wgsl' | 'glsl',
  material?: THREE.Material,
): CompiledShaders {
  const r = getRenderer(backend);
  const Builder = backend === 'wgsl' ? THREE.WGSLNodeBuilder : THREE.GLSLNodeBuilder;
  const b = new Builder(object, r) as THREE.NodeBuilder & {
    scene: THREE.Scene;
    camera: THREE.Camera;
    material: THREE.Material;
    lightsNode: unknown;
    vertexShader: string;
    fragmentShader: string;
    build(): unknown;
  };
  b.scene = scene;
  b.camera = camera;
  b.material = material ?? ((object as THREE.Mesh).material as THREE.Material);
  b.lightsNode = (r as unknown as { lighting: { getNode(s: THREE.Scene, c: THREE.Camera): unknown } }).lighting.getNode(scene, camera);
  b.build();
  return { vertex: b.vertexShader, fragment: b.fragmentShader };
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
