/**
 * 6.16.0 GPU occlusion culling (src/webgpu/core/occlusion.ts): the CPU side. Who draws what (the culled camera draws
 * the twin, every other render — shadows, mirrors, other cameras — the original), the WebGL 2 fallback (off), the
 * per-frame hooks' dispatches, and the setting. The GPU result itself is checked on a real GPU by
 * scripts/occlusion-check.mjs (same image with culling on and off, standing and moving).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { OcclusionCuller } from '../src/webgpu/core/occlusion';
import { DEFAULTS, GROUPS, PRESETS } from '../src/webgpu/core/features';
import { CHAIN_KEYS } from '../src/webgpu/post/post';

type Fn = (...a: unknown[]) => void;

function fakeRenderer(webgpu: boolean) {
  const drawn: { object: THREE.Object3D; camera: THREE.Camera }[] = [];
  const computed: unknown[][] = [];
  let fn: Fn | null = null;
  const r = {
    backend: webgpu ? { isWebGPUBackend: true } : { isWebGLBackend: true },
    getRenderObjectFunction: () => fn,
    setRenderObjectFunction: (f: Fn | null) => { fn = f; },
    renderObject: (object: THREE.Object3D, _scene: unknown, camera: THREE.Camera) => { drawn.push({ object, camera }); },
    compute: (nodes: unknown) => { computed.push(Array.isArray(nodes) ? nodes : [nodes]); },
    getArrayBufferAsync: async () => new Uint32Array(16).buffer,
  };
  return { r: r as unknown as THREE.WebGPURenderer, drawn, computed, draw: (o: THREE.Object3D, cam: THREE.Camera) => fn!(o, null, cam, null, null, null, null, null, null) };
}

function batch(count = 40): THREE.InstancedMesh {
  const geo = new THREE.BoxGeometry(1, 2, 1);
  geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
  const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardNodeMaterial(), count);
  for (let i = 0; i < count; i++) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 3, 0, -20));
  return m;
}

describe('OcclusionCuller', () => {
  it('is off on WebGL 2: nothing registered, no render-object function, no dispatches', () => {
    const f = fakeRenderer(false);
    const occ = new OcclusionCuller(f.r);
    expect(occ.supported).toBe(false);
    const m = batch();
    occ.register(m);
    occ.active = true;
    occ.beginDepthPass(new THREE.PerspectiveCamera());
    expect(m.children.length).toBe(0);
    expect(f.r.getRenderObjectFunction()).toBeNull();
    expect(f.computed.length).toBe(0);
  });

  it('builds a twin (and a debug ghost) on the first culled frame, sharing the material and geometry attributes', () => {
    const f = fakeRenderer(true);
    const occ = new OcclusionCuller(f.r);
    expect(occ.supported).toBe(true);
    const m = batch();
    occ.register(m, { pad: 1 });
    expect(m.children.length).toBe(0); // lazily, when culling first runs
    occ.active = true;
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
    occ.beginDepthPass(cam);
    const [twin, ghost] = m.children as THREE.InstancedMesh[];
    expect(twin.isInstancedMesh && ghost.isInstancedMesh).toBe(true);
    expect(twin.material).toBe(m.material);
    expect(twin.geometry.attributes.position).toBe(m.geometry.attributes.position);
    expect(twin.geometry.attributes.aMeta).not.toBe(m.geometry.attributes.aMeta); // compacted per-instance copy
    expect((twin.geometry.attributes.aMeta as THREE.BufferAttribute).itemSize).toBe(4);
    expect(twin.geometry.indirect).not.toBeNull();
    expect(twin.castShadow).toBe(false);
    expect(twin.frustumCulled).toBe(false);
    // step 1 dispatched; step 2 needs the depth
    expect(f.computed.length).toBe(1);
    const depth = new THREE.DepthTexture(320, 180);
    occ.endDepthPass(depth);
    expect(f.computed.length).toBe(2);
    expect(f.computed[1].length).toBeGreaterThan(f.computed[0].length); // the pyramid levels + the main cull
  });

  it('the culled camera draws the twin, everything else the original; off → the original everywhere', () => {
    const f = fakeRenderer(true);
    const occ = new OcclusionCuller(f.r);
    const m = batch();
    occ.register(m);
    occ.active = true;
    const cam = new THREE.PerspectiveCamera();
    const mirror = new THREE.PerspectiveCamera();
    const sun = new THREE.OrthographicCamera();
    occ.beginDepthPass(cam);
    const [twin, ghost] = m.children;
    const other = new THREE.Mesh();
    const drawnFor = (c: THREE.Camera) => {
      f.drawn.length = 0;
      for (const o of [m, twin, ghost, other]) f.draw(o, c);
      return f.drawn.map((d) => d.object);
    };
    // inside the depth pre-pass: twin, never the debug ghost
    expect(drawnFor(cam)).toEqual([twin, other]);
    occ.endDepthPass(new THREE.DepthTexture(64, 64));
    expect(drawnFor(cam)).toEqual([twin, other]);
    occ.debug = true;
    expect(drawnFor(cam)).toEqual([twin, ghost, other]);
    occ.debug = false;
    expect(drawnFor(mirror)).toEqual([m, other]);
    expect(drawnFor(sun)).toEqual([m, other]);
    occ.active = false;
    expect(drawnFor(cam)).toEqual([m, other]);
    // an orthographic main camera (top-down views) is never culled
    occ.active = true;
    occ.beginDepthPass(new THREE.OrthographicCamera());
    expect(drawnFor(cam)).toEqual([m, other]);
  });

  it('keeps the game\'s render-object function in the chain', () => {
    const f = fakeRenderer(true);
    const seen: THREE.Object3D[] = [];
    f.r.setRenderObjectFunction(((o: THREE.Object3D) => { seen.push(o); }) as never);
    new OcclusionCuller(f.r);
    const o = new THREE.Mesh();
    f.draw(o, new THREE.PerspectiveCamera());
    expect(seen).toEqual([o]);
  });

  it('takes a plain mesh as a batch of one; skips skinned and multi-material meshes', () => {
    const f = fakeRenderer(true);
    const occ = new OcclusionCuller(f.r);
    const plain = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial());
    const multi = new THREE.Mesh(new THREE.BoxGeometry(), [new THREE.MeshStandardNodeMaterial(), new THREE.MeshStandardNodeMaterial()]);
    occ.register(plain);
    occ.register(multi);
    occ.active = true;
    occ.beginDepthPass(new THREE.PerspectiveCamera());
    expect(plain.children.length).toBe(2);
    expect((plain.children[0] as THREE.InstancedMesh).instanceMatrix.count).toBe(1);
    expect(multi.children.length).toBe(0);
  });

  it('rebuilds a batch whose arrays the game replaced', () => {
    const f = fakeRenderer(true);
    const occ = new OcclusionCuller(f.r);
    const m = batch(8);
    occ.register(m);
    occ.active = true;
    const cam = new THREE.PerspectiveCamera();
    occ.beginDepthPass(cam);
    const first = m.children[0];
    m.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16 * 8), 16);
    occ.beginDepthPass(cam);
    expect(m.children.length).toBe(2);
    expect(m.children[0]).not.toBe(first);
  });
});

describe('occlusion setting', () => {
  it('is a toggle, on by default, off on Phone and Low, rebuilds the chain, with a Show view', () => {
    const def = GROUPS.flatMap((g) => g.controls).find((i) => i.key === 'occlusion');
    expect(def?.kind).toBe('toggle');
    expect(DEFAULTS.occlusion).toBe(true);
    expect(PRESETS.Phone.occlusion).toBe(false);
    expect(PRESETS.Low.occlusion).toBe(false);
    expect(PRESETS.High.occlusion).toBe(true);
    expect(CHAIN_KEYS).toContain('occlusion');
    const view = GROUPS.flatMap((g) => g.controls).find((i) => i.key === 'view');
    expect((view as { options?: string[] }).options).toContain('occlusion culling');
  });
});
