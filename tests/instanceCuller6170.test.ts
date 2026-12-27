/**
 * 6.17.0 per-instance view culling (src/webgpu/core/instanceCuller.ts), on the CPU: which instances the twin holds,
 * every per-instance stream compacted (matrices, colours, attributes, interleaved buffers), each instance's own
 * previous matrix for motion vectors, no copy when nothing changed, who draws what (the culled camera the twin, every
 * other render the original), the prewarm, `watch`, and rebuilds when the game replaces its data. The images are
 * checked on a real GPU by scripts/view-cull-check.mjs (culling on and off: same pixels).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { InstanceCuller } from '../src/webgpu/core/instanceCuller';
import { GroundRibbons } from '../src/vfx/groundRibbons';

type Fn = (...a: unknown[]) => void;

function fakeRenderer() {
  const drawn: { object: THREE.Object3D; camera: THREE.Camera }[] = [];
  let fn: Fn | null = null;
  const r = {
    backend: { isWebGLBackend: true },
    getRenderObjectFunction: () => fn,
    setRenderObjectFunction: (f: Fn | null) => { fn = f; },
    renderObject: (object: THREE.Object3D, _scene: unknown, camera: THREE.Camera) => { drawn.push({ object, camera }); },
  };
  return { r: r as unknown as THREE.WebGPURenderer, drawn, draw: (o: THREE.Object3D, cam: THREE.Camera) => fn!(o, null, cam, null, null, null, null, null, null) };
}

/** `count` unit boxes along +x at z = -20 (x = 0, 3, 6 …), with a colour, a vec2 attribute and an interleaved one. */
function batch(count = 40): THREE.InstancedMesh {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const meta = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2);
  const state = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 4), 4, 1);
  geo.setAttribute('aMeta', meta);
  geo.setAttribute('aState', new THREE.InterleavedBufferAttribute(state, 2, 0));
  geo.setAttribute('aWear', new THREE.InterleavedBufferAttribute(state, 2, 2));
  const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardNodeMaterial(), count);
  for (let i = 0; i < count; i++) {
    m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 3, 0, -20));
    m.setColorAt(i, new THREE.Color(i / count, 0, 0));
    meta.setXY(i, i, -i);
    state.array[i * 4] = i;
    state.array[i * 4 + 3] = 100 + i;
  }
  return m;
}

/** Looking down -z from the origin: x within about ±11.5 at z = -20 (60° fov, aspect 1). */
function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  c.updateMatrixWorld();
  return c;
}

function setup(count = 40) {
  const f = fakeRenderer();
  const cull = new InstanceCuller(f.r);
  const scene = new THREE.Scene();
  const m = batch(count);
  scene.add(m);
  const cam = camera();
  return { f, cull, scene, m, cam };
}

const twinOf = (m: THREE.InstancedMesh) => m.children[0] as THREE.InstancedMesh;
const xs = (t: THREE.InstancedMesh) => Array.from({ length: t.count }, (_, j) => (t.instanceMatrix.array as Float32Array)[j * 16 + 12]);

describe('InstanceCuller', () => {
  it('sends only what changed in the list, and the graphics chip ends up with all of it', () => {
    const { cull, scene, m, cam } = setup();
    cull.watch(scene);
    const step = (x: number) => { cam.position.x = x; cam.updateMatrixWorld(); cull.begin(cam); cull.end(); };
    step(30);
    const t = m.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
    const streams = () => [t.instanceMatrix, t.instanceColor!, t.geometry.attributes.aMeta, (t.geometry.attributes.aState as THREE.InterleavedBufferAttribute).data] as THREE.BufferAttribute[];
    const gpu = new Map(streams().map((a) => [a, (a.array as Float32Array).slice()] as const));
    streams().forEach((a) => a.clearUpdateRanges());
    const send = () => streams().reduce((n, a) => {
      for (const { start, count } of a.updateRanges) { gpu.get(a)!.set((a.array as Float32Array).subarray(start, start + count), start); n += count; }
      a.clearUpdateRanges();
      return n;
    }, 0);
    const right = () => { for (const a of streams()) { const k = t.count * (a.array.length / 40); expect(Array.from(gpu.get(a)!.slice(0, k))).toEqual(Array.from(a.array.slice(0, k))); } };
    step(30.01);
    // The matrices always go with one instance at least, so that last frame's go too.
    expect(send()).toBe(16);
    // One more comes into view at the end.
    m.setMatrixAt(12, new THREE.Matrix4().makeTranslation(36, 0, -21));
    m.instanceMatrix.needsUpdate = true;
    step(30.01);
    expect(send()).toBeLessThan(20);
    right();
    // Two frames that nobody drew, then one that somebody does.
    step(36);
    step(42);
    step(44);
    send();
    right();
  });

  it('keeps only the instances in the view, every per-instance stream compacted alike', () => {
    const { cull, m, cam } = setup();
    expect(cull.register(m)).toBe(true);
    cull.begin(cam);
    const t = twinOf(m);
    expect(t).toBeInstanceOf(THREE.InstancedMesh);
    // x = 0, 3, 6, 9, 12 (the box's half-diagonal and the pad reach past the edge at ~11.5).
    expect(xs(t)).toEqual([0, 3, 6, 9, 12]);
    expect(t.count).toBe(5);
    expect(t.material).toBe(m.material);
    expect(t.geometry.attributes.position).toBe(m.geometry.attributes.position);
    const meta = t.geometry.attributes.aMeta as THREE.InstancedBufferAttribute;
    expect(Array.from(meta.array.slice(0, 10))).toEqual([0, -0, 1, -1, 2, -2, 3, -3, 4, -4]);
    const st = (t.geometry.attributes.aState as THREE.InterleavedBufferAttribute).data;
    expect(st).toBe((t.geometry.attributes.aWear as THREE.InterleavedBufferAttribute).data); // one buffer, as the game's
    expect(Array.from(st.array.slice(16, 20))).toEqual([4, 0, 0, 104]);
    expect(t.instanceColor!.getX(4)).toBeCloseTo(4 / 40);
    expect(cull.stats).toMatchObject({ batches: 1, instances: 40, drawn: 5, culled: 35, trianglesCulled: 35 * 12 });
    cull.end();
  });

  it('tells what a pass over what moves can leave out: the batch its copies stand in for, and copies of a few pixels', () => {
    const { cull, m, cam } = setup();
    expect(cull.spare(m)).toBe(false);
    cull.register(m, { lod: { autoLevels: [{ maxPx: 36, proxy: true }, { maxPx: 14, proxy: true }] } });
    expect(cull.spare(m)).toBe(false); // Nothing to draw in its place yet.
    cull.begin(cam);
    expect([m, ...m.children].map((o) => cull.spare(o))).toEqual([true, false, false, true]);
    cull.enabled = false;
    expect([m, ...m.children].map((o) => cull.spare(o))).toEqual([false, false, false, false]);
  });

  it('draws the twin for the culled camera inside the frame, the original for every other render and after it', () => {
    const { f, cull, m, cam } = setup();
    cull.register(m);
    cull.begin(cam);
    const t = twinOf(m);
    const shadowCam = new THREE.OrthographicCamera();
    f.draw(m, cam); f.draw(t, cam); f.draw(m, shadowCam); f.draw(t, shadowCam);
    expect(f.drawn.map((d) => [d.object === t ? 'twin' : 'orig', d.camera === cam ? 'cam' : 'shadow'])).toEqual([['twin', 'cam'], ['orig', 'shadow']]);
    expect(t.castShadow).toBe(false);
    cull.end();
    f.drawn.length = 0;
    f.draw(m, cam); f.draw(t, cam);
    expect(f.drawn.map((d) => d.object)).toEqual([m]);
  });

  it('gives a coarser level its own draw only when it saves enough triangles', () => {
    const levels = () => [{ maxPx: 1e5, geometry: new THREE.PlaneGeometry(1, 1) }]; // 2 triangles for the box's 12
    const drawn = (minSavedTriangles: number) => {
      const { cull, m, cam } = setup();
      cull.register(m, { lod: { levels: levels(), minSavedTriangles } });
      cull.begin(cam);
      const twins = m.children.map((t) => ((t as THREE.InstancedMesh).visible ? xs(t as THREE.InstancedMesh) : []));
      return { twins, stats: cull.stats };
    };
    // Five boxes in view: the plane saves 50 triangles.
    expect(drawn(50)).toMatchObject({ twins: [[], [0, 3, 6, 9, 12]], stats: { drawn: 5, lodSwapped: 5, lodTrianglesSaved: 50 } });
    expect(drawn(51)).toMatchObject({ twins: [[0, 3, 6, 9, 12], []], stats: { drawn: 5, lodSwapped: 0, lodTrianglesSaved: 0 } });
  });

  it('tells its followers what the camera sees each frame, and everything while culling is off', () => {
    const { cull, cam } = setup();
    const seen: (boolean | null)[] = [];
    const stop = cull.follow({ view: (f, eye) => { seen.push(f && f.containsPoint(new THREE.Vector3(eye.x, eye.y, eye.z - 5))); } });
    cam.position.set(100, 0, 0);
    cull.begin(cam);
    cull.enabled = false;
    cull.begin(cam);
    stop();
    cull.begin(cam);
    expect(seen).toEqual([true, null]);
  });

  it('disabled: the originals everywhere', () => {
    const { f, cull, m, cam } = setup();
    cull.register(m);
    cull.enabled = false;
    cull.begin(cam);
    f.draw(m, cam);
    expect(f.drawn.map((d) => d.object)).toEqual([m]);
  });

  it('copies only when the visible set or the data changed (and once more after, for the previous matrices)', () => {
    const { cull, m, cam } = setup();
    cull.register(m);
    cull.begin(cam); cull.end();
    expect(cull.stats.uploads).toBe(1);
    cull.begin(cam); cull.end();
    expect(cull.stats.uploads).toBe(1); // settling frame
    cull.begin(cam); cull.end();
    expect(cull.stats.uploads).toBe(0);
    (m.geometry.attributes.aMeta as THREE.InstancedBufferAttribute).needsUpdate = true;
    cull.begin(cam); cull.end();
    expect(cull.stats.uploads).toBe(1);
    cam.position.x = 30; cam.updateMatrixWorld();
    cull.begin(cam); cull.end();
    cull.begin(cam); cull.end();
    cull.begin(cam); cull.end();
    expect(cull.stats.uploads).toBe(0);
    expect(xs(twinOf(m))).toEqual([18, 21, 24, 27, 30, 33, 36, 39, 42]);
  });

  it('hands each visible instance its own previous matrix when the visible set shifts', () => {
    const { cull, m, cam } = setup();
    cull.register(m);
    cull.begin(cam); cull.end();
    // Every instance moves up 1 m and the camera pans right: the slots now hold other instances.
    for (let i = 0; i < m.count; i++) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 3, 1, -20));
    m.instanceMatrix.needsUpdate = true;
    cam.position.x = 6; cam.updateMatrixWorld();
    cull.begin(cam);
    const t = twinOf(m);
    const prev = (t.instanceMatrix.clone() as THREE.InstancedBufferAttribute).array as Float32Array;
    const cur = t.instanceMatrix.array as Float32Array;
    expect(prev).not.toBe(cur);
    for (let j = 0; j < t.count; j++) {
      expect(prev[j * 16 + 12]).toBe(cur[j * 16 + 12]); // same instance
      expect(prev[j * 16 + 13]).toBe(0); // where it was
      expect(cur[j * 16 + 13]).toBe(1);
    }
    expect(xs(t)[0]).toBe(0);
    cull.end();
  });

  it('culls in the batch\'s world space and skips hidden batches', () => {
    const { cull, m, cam } = setup();
    cull.register(m);
    m.position.x = -30; // instances now at world x = -30 … 87: local 18 … 42 in view
    cull.begin(cam);
    expect(xs(twinOf(m))).toEqual([18, 21, 24, 27, 30, 33, 36, 39, 42]);
    cull.end();
    m.visible = false;
    cull.begin(cam);
    expect(cull.stats.batches).toBe(0);
    cull.end();
  });

  it('the prewarm draws twins and originals, the twins drawable', () => {
    const { f, cull, m, cam } = setup();
    cull.register(m);
    cam.position.z = 1000; cam.updateMatrixWorld(); // nothing in view
    cull.begin(cam); cull.end();
    const t = twinOf(m);
    expect(t.visible).toBe(false);
    const undo = cull.prewarm();
    expect(t.visible).toBe(true);
    expect(t.count).toBeGreaterThanOrEqual(1);
    f.draw(m, cam); f.draw(t, cam);
    expect(f.drawn.length).toBe(2);
    undo();
    expect(t.visible).toBe(false);
  });

  it('rebuilds the twin when the game replaces an attribute or the matrices', () => {
    const { cull, m, cam } = setup();
    cull.register(m);
    cull.begin(cam); cull.end();
    const t0 = twinOf(m);
    m.geometry.setAttribute('aMeta', new THREE.InstancedBufferAttribute(new Float32Array(40 * 2).fill(7), 2));
    cull.begin(cam); cull.end();
    expect(m.children.length).toBe(1);
    const t1 = twinOf(m);
    expect(t1).not.toBe(t0);
    expect((t1.geometry.attributes.aMeta as THREE.InstancedBufferAttribute).getX(0)).toBe(7);
  });

  it('refuses skinned, morphing and already-registered batches; twins are never picked', () => {
    const { cull, m, cam } = setup();
    const morph = batch(4);
    morph.geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(new Float32Array(24 * 3), 3)];
    expect(cull.register(morph)).toBe(false);
    expect(cull.register(m)).toBe(true);
    expect(cull.register(m)).toBe(true);
    cull.begin(cam);
    const hits: THREE.Intersection[] = [];
    twinOf(m).raycast(new THREE.Raycaster(), hits);
    expect(hits.length).toBe(0);
    cull.end();
  });

  it('watch registers the batches under a root as they come and drops those removed', () => {
    const f = fakeRenderer();
    const cull = new InstanceCuller(f.r);
    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group);
    const a = batch(4), b = batch(4), skip = batch(4);
    skip.name = 'fx';
    group.add(a);
    cull.watch(group, (mm) => mm.name !== 'fx', { every: 2 });
    expect(cull.registered).toEqual([a]);
    group.add(b, skip);
    const cam = camera();
    cull.begin(cam); cull.end();
    cull.begin(cam); cull.end(); // 2nd frame: scan
    expect(new Set(cull.registered)).toEqual(new Set([a, b]));
    group.remove(a);
    cull.begin(cam); cull.end();
    cull.begin(cam); cull.end();
    expect(cull.registered).toEqual([b]);
    expect(a.children.length).toBe(0); // its twin removed
  });
});

describe('GroundRibbons bounds (6.17)', () => {
  it('fits a sphere round the live marks, so three culls the layer when they are out of view', () => {
    const r = new GroundRibbons(16);
    expect(r.mesh.frustumCulled).toBe(true);
    r.segment(100, 0, 101, 0, 101, 4, 100, 4, 0, 4, 1, 2);
    r.update(0.1);
    const s = r.mesh.geometry.boundingSphere!;
    expect(s.center.x).toBeCloseTo(100.5);
    expect(s.center.z).toBeCloseTo(2);
    expect(s.radius).toBeGreaterThan(2);
    expect(s.radius).toBeLessThan(3);
    // A second mark far away stretches it; once the first expires, the refit drops it.
    r.update(1);
    r.segment(-50, 0, -49, 0, -49, 4, -50, 4, 0, 4, 1, 10);
    r.update(0.1);
    expect(s.radius).toBeGreaterThan(70);
    r.update(2);
    r.update(0.1);
    expect(s.center.x).toBeCloseTo(-49.5);
    expect(s.radius).toBeLessThan(3);
    r.dispose();
  });
});
