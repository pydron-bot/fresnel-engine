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

function fakeRenderer(webgpu: boolean, firstInstance = false) {
  const drawn: { object: THREE.Object3D; camera: THREE.Camera }[] = [];
  const computed: unknown[][] = [];
  let fn: Fn | null = null;
  const r = {
    backend: webgpu ? { isWebGPUBackend: true, device: { features: new Set(firstInstance ? ['indirect-first-instance'] : []) } } : { isWebGLBackend: true },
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

  it('takes a plain mesh whole (its own geometry, drawn or not); skips skinned and multi-material meshes', () => {
    const f = fakeRenderer(true);
    const occ = new OcclusionCuller(f.r);
    const plain = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial());
    const multi = new THREE.Mesh(new THREE.BoxGeometry(), [new THREE.MeshStandardNodeMaterial(), new THREE.MeshStandardNodeMaterial()]);
    occ.register(plain);
    occ.register(multi);
    occ.active = true;
    occ.beginDepthPass(new THREE.PerspectiveCamera());
    expect(plain.children.length).toBe(2);
    const twin = plain.children[0] as THREE.Mesh;
    expect((twin as THREE.InstancedMesh).isInstancedMesh).toBeFalsy();
    expect(twin.geometry.attributes.position).toBe(plain.geometry.attributes.position);
    expect(twin.geometry.indirect).not.toBeNull();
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

describe('OcclusionCuller pools (7.1, backlog item 9)', () => {
  const cam = () => new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
  const frame = (occ: OcclusionCuller) => { occ.beginDepthPass(cam()); occ.endDepthPass(new THREE.DepthTexture(320, 180)); };

  it('with indirect-first-instance, batches share one pool: dispatches stop growing with the batch count', () => {
    const counts: number[] = [];
    for (const n of [1, 6]) {
      const f = fakeRenderer(true, true);
      const occ = new OcclusionCuller(f.r);
      expect(occ.merged).toBe(true);
      for (let i = 0; i < n; i++) occ.register(batch(20));
      occ.active = true;
      frame(occ);
      expect(occ.stats.pools).toBe(1);
      counts.push(f.computed.flat().length);
    }
    // the same layout: one decision, one set of gathers and one previous-matrix copy, whatever the batch count
    expect(counts[1]).toBe(counts[0]);
  });

  it('without it, every batch is a pool of its own (6.16\'s dispatches)', () => {
    const f = fakeRenderer(true, false);
    const occ = new OcclusionCuller(f.r);
    expect(occ.merged).toBe(false);
    for (let i = 0; i < 3; i++) occ.register(batch(20));
    occ.active = true;
    frame(occ);
    expect(occ.stats.pools).toBe(3);
  });

  it('twins of one layout share output buffers and start at their own first instance', () => {
    const f = fakeRenderer(true, true);
    const occ = new OcclusionCuller(f.r);
    const a = batch(20), b = batch(30);
    occ.register(a);
    occ.register(b);
    occ.active = true;
    occ.beginDepthPass(cam());
    const ta = a.children[0] as THREE.InstancedMesh, tb = b.children[0] as THREE.InstancedMesh;
    expect(ta.instanceMatrix).toBe(tb.instanceMatrix);
    expect(ta.geometry.attributes.aMeta).toBe(tb.geometry.attributes.aMeta);
    expect(ta.geometry.indirect).toBe(tb.geometry.indirect);
    const args = ta.geometry.indirect!.array as Uint32Array;
    const offA = (ta.geometry.indirectOffset as number) / 4, offB = (tb.geometry.indirectOffset as number) / 4;
    expect(offA).not.toBe(offB);
    // indexed draw: [count, instances, first index, base vertex, first instance]
    expect(args[offA + 4]).toBe(0);
    expect(args[offB + 4]).toBe(20);
    expect(args[offA]).toBe(a.geometry.index!.count);
  });

  it('a different per-instance layout gets its own gathers but the same decision dispatch', () => {
    const f = fakeRenderer(true, true);
    const occ = new OcclusionCuller(f.r);
    const plainLayout = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial(), 10);
    occ.register(batch(20));
    occ.register(plainLayout);
    occ.active = true;
    frame(occ);
    expect(occ.stats.pools).toBe(1);
    const one = fakeRenderer(true, true);
    const occ1 = new OcclusionCuller(one.r);
    occ1.register(batch(20));
    occ1.active = true;
    frame(occ1);
    expect(f.computed.flat().length).toBeGreaterThan(one.computed.flat().length);
  });

  it('registering after the first frame rebuilds the pool once', () => {
    const f = fakeRenderer(true, true);
    const occ = new OcclusionCuller(f.r);
    const a = batch(8);
    occ.register(a);
    occ.active = true;
    frame(occ);
    const first = a.children[0];
    frame(occ);
    expect(a.children[0]).toBe(first);
    occ.register(batch(8));
    frame(occ);
    expect(a.children[0]).not.toBe(first);
    expect(a.children.length).toBe(2);
    occ.unregister(a);
    expect(a.children.length).toBe(0);
  });
  it('a rebuild never disposes a twin\'s geometry (it holds the original\'s buffers)', () => {
    const f = fakeRenderer(true, true);
    const occ = new OcclusionCuller(f.r);
    const a = batch(8);
    const whole = batch(8);
    occ.register(a);
    occ.register(whole, { whole: true });
    occ.active = true;
    frame(occ);
    let disposed = 0;
    for (const m of [a, whole]) for (const c of m.children) (c as THREE.Mesh).geometry.addEventListener('dispose', () => { disposed++; });
    occ.register(batch(8)); // rebuilds the pool
    frame(occ);
    occ.unregister(a);
    occ.dispose();
    expect(disposed).toBe(0);
  });
});

describe('OcclusionCuller bounds (7.1, backlog item 10)', () => {
  it('whole: the twin draws the batch\'s own instance data, all of it or none; an index swap needs no rebuild', () => {
    const f = fakeRenderer(true, true);
    const occ = new OcclusionCuller(f.r);
    const m = batch(50);
    const near = m.geometry.index!;
    occ.register(m, { whole: true, pad: 0.5 });
    occ.active = true;
    occ.beginDepthPass(new THREE.PerspectiveCamera());
    const twin = m.children[0] as THREE.InstancedMesh;
    expect(twin.instanceMatrix).toBe(m.instanceMatrix);
    expect(twin.geometry.attributes.aMeta).toBe(m.geometry.attributes.aMeta); // no compacted copy
    const far = new THREE.Uint16BufferAttribute([0, 1, 2], 1);
    m.geometry.setIndex(far);
    occ.beginDepthPass(new THREE.PerspectiveCamera());
    expect(m.children[0]).toBe(twin);
    expect(twin.geometry.index).toBe(far);
    const args = twin.geometry.indirect!.array as Uint32Array;
    expect(args[(twin.geometry.indirectOffset as number) / 4]).toBe(3);
    m.geometry.setIndex(near);
  });

  it('whole batches add no gather dispatches', () => {
    const f = fakeRenderer(true, true);
    const occ = new OcclusionCuller(f.r);
    for (let i = 0; i < 20; i++) occ.register(batch(100), { whole: true });
    occ.active = true;
    occ.beginDepthPass(new THREE.PerspectiveCamera());
    expect(f.computed[0].length).toBe(1); // step 1: the decision alone
  });

  it('instanceBounds: takes the game\'s boxes (6 floats an instance) and compacts its per-instance data', () => {
    const f = fakeRenderer(true, true);
    const occ = new OcclusionCuller(f.r);
    const m = batch(16);
    const bounds = new THREE.BufferAttribute(new Float32Array(16 * 6), 6);
    occ.register(m, { instanceBounds: bounds });
    occ.active = true;
    occ.beginDepthPass(new THREE.PerspectiveCamera());
    const twin = m.children[0] as THREE.InstancedMesh;
    expect(twin.geometry.attributes.aMeta).not.toBe(m.geometry.attributes.aMeta);
    // the wrong shape is refused (no twin) rather than read out of bounds
    const g = new OcclusionCuller(fakeRenderer(true, true).r);
    const m2 = batch(16);
    g.register(m2, { instanceBounds: new THREE.BufferAttribute(new Float32Array(16 * 3), 3) });
    g.active = true;
    g.beginDepthPass(new THREE.PerspectiveCamera());
    expect(m2.children.length).toBe(0);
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
