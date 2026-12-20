import * as T from 'three/webgpu';
import type { Surface } from '../../src/experimental/scene';
import { createStudioMaterial, disposeSurfaceMaterial } from './materials';

// Three r186 can resolve compileAsync after WebGPU pipeline rejection or a WebGL link error.
// Keep this version-specific inspection local to the detached Studio preview.
interface Candidate {
  object?: T.Object3D;
  pipeline?: object;
}
interface PreviewBackend {
  get(key: object): { error?: boolean; pipeline?: object };
  gl?: WebGL2RenderingContext;
}
const pending = new WeakSet<T.WebGPURenderer>();

/** Validate one candidate against the active renderer, leaving the visible mesh untouched. */
export async function checkShaderPreview(
  renderer: T.WebGPURenderer,
  scene: T.Scene,
  camera: T.Camera,
  geometry: T.BufferGeometry,
  surface: Surface,
) {
  if (!surface.shader) return;
  if (pending.has(renderer)) throw Error('A shader check is already running');
  const material = createStudioMaterial(surface);
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  // A new builder ensures the diagnostic callback runs even when a shader pipeline can be reused.
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-studio-check-' + material.uuid;
  let candidate: Candidate | undefined,
    fallback = false;
  const debug = renderer.debug,
    prior = debug.onNodeBuilderCreated;
  const observe: NonNullable<typeof prior> = (builder, object) => {
    prior?.(builder, object);
    const current = object as Candidate;
    if (current?.object !== mesh) return;
    // NodeManager builds a fallback material on the same render object after a TSL failure.
    if (candidate) fallback = true;
    candidate = current;
  };
  pending.add(renderer);
  debug.onNodeBuilderCreated = observe;
  try {
    await renderer.compileAsync(mesh, camera, scene);
    if (fallback) throw Error('Shader graph failed to compile');
    if (!candidate?.pipeline) throw Error('The preview pipeline could not be verified');
    const backend = renderer.backend as unknown as PreviewBackend;
    const result = backend.get(candidate.pipeline);
    if (result.error || !result.pipeline) throw Error('The GPU rejected the shader pipeline');
    const gl = backend.gl;
    if (gl && !gl.getProgramParameter(result.pipeline, gl.LINK_STATUS))
      throw Error('WebGL rejected the shader program');
  } finally {
    if (debug.onNodeBuilderCreated === observe) debug.onNodeBuilderCreated = prior;
    pending.delete(renderer);
    // Mesh geometry is borrowed from the inspector. Only the candidate owns these map references.
    disposeSurfaceMaterial(material);
  }
}
