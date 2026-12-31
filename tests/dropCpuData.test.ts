import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { releaseDeadSceneCpuArrays, releaseUploadedCpuAttributes, trackUploadedCpuTextures } from '../src/webgpu/core/dropCpuData';

/** A renderer as far as the module asks: what is on the graphics chip, and the two hooks it counts textures with. */
function renderer() {
  const there = new Set<unknown>();
  const info = { createTexture: (t: unknown) => void there.add(t), destroyTexture: (t: unknown) => void there.delete(t) };
  return { there, info, backend: { has: (o: unknown) => there.has(o) } };
}
const asRenderer = (r: ReturnType<typeof renderer>) => r as unknown as THREE.WebGPURenderer;
const N = 128;
const picture = (type: THREE.TextureDataType = THREE.UnsignedByteType) => {
  const data = type === THREE.FloatType ? new Float32Array(N * N * 4) : type === THREE.HalfFloatType ? new Uint16Array(N * N * 4) : new Uint8Array(N * N * 4);
  return new THREE.DataTexture(data, N, N, THREE.RGBAFormat, type);
};
const pixels = (t: THREE.DataTexture) => (t.source.data as { data: ArrayBufferView | null }).data;
const shape = () => new THREE.PlaneGeometry(1, 1, 60, 60);

describe('letting go of what the graphics chip already has', () => {
  it('drops an uploaded picture and keeps its size', () => {
    const r = renderer(), track = trackUploadedCpuTextures(asRenderer(r)), t = picture();
    r.info.createTexture(t);
    expect(track.release()).toBe(N * N * 4);
    expect(pixels(t)).toBeNull();
    expect([t.image.width, t.image.height]).toEqual([N, N]);
    expect(track.release()).toBe(0);
  });

  it('puts the pixels back when their owner changes them after all', () => {
    const r = renderer(), track = trackUploadedCpuTextures(asRenderer(r)), t = picture(), mine = pixels(t) as Uint8Array;
    r.info.createTexture(t);
    track.release();
    const { version } = t;
    mine[0] = 7;
    t.needsUpdate = true;
    expect(pixels(t)).toBe(mine);
    expect([t.image.width, t.image.height, t.version]).toEqual([N, N, version + 1]);
    // From now on it is a picture that changes: it keeps them.
    expect(track.release()).toBe(0);
    t.needsUpdate = true;
    expect(t.version).toBe(version + 2);
  });

  it('keeps a picture that may be sent again', () => {
    const r = renderer(), track = trackUploadedCpuTextures(asRenderer(r));
    const flagged = picture(), changed = picture(), table = picture(THREE.FloatType), sky = picture(THREE.HalfFloatType), rows = picture(), small = new THREE.DataTexture(new Uint8Array(16), 2, 2), gone = picture();
    flagged.userData.keepCpuData = true;
    rows.updateRanges.push({ start: 0, count: 4 });
    const all = [flagged, changed, table, sky, rows, small, gone];
    for (const t of all) r.info.createTexture(t);
    changed.needsUpdate = true;
    r.info.destroyTexture(gone);
    expect(track.release()).toBe(0);
    for (const t of all) expect(pixels(t)).not.toBeNull();
  });

  it('drops a half-float picture only when it is said never to change', () => {
    const r = renderer(), track = trackUploadedCpuTextures(asRenderer(r)), t = picture(THREE.HalfFloatType);
    t.userData.staticCpuData = true;
    r.info.createTexture(t);
    expect(track.release()).toBe(N * N * 8);
  });

  it('drops the shapes that never change, and only those', () => {
    const r = renderer(), scene = new THREE.Scene(), kerbs = shape(), marked = shape(), car = shape(), waiting = shape(), moving = shape();
    const add = (g: THREE.BufferGeometry, name: string) => { const m = new THREE.Mesh(g); m.name = name; scene.add(m); return m; };
    add(kerbs, 'kerb-stones'); add(marked, '').userData.staticVisualOnly = true; add(car, 'car'); add(waiting, 'kerb-stones'); add(moving, 'kerb-stones');
    (moving.attributes.normal as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    for (const x of [kerbs, marked, car, moving]) for (const a of [x.index, ...Object.values(x.attributes)]) r.there.add(a);
    const count = kerbs.attributes.normal.count, length = (g: THREE.BufferGeometry) => [g.index!.array.length, ...['position', 'normal', 'uv'].map((n) => g.attributes[n].array.length)];
    const whole = length(car);
    expect(releaseUploadedCpuAttributes(scene, asRenderer(r))).toBeGreaterThan(0);
    expect([length(kerbs), length(marked)]).toEqual([[0, 0, 0, 0], [0, 0, 0, 0]]);
    expect(kerbs.attributes.normal.count).toBe(count);
    // A car's normals and colours are written again when it is dented or gets dirty.
    expect(length(car)).toEqual(whole);
    expect(length(waiting)).toEqual(whole);
    expect(moving.attributes.normal.array.length).toBe(count * 3);
  });

  it('empties a world that is over, but not what it says it shares', () => {
    const scene = new THREE.Scene(), own = shape(), shared = shape(), t = picture(), kept = picture();
    shared.userData.keepCpuData = kept.userData.keepCpuData = true;
    scene.add(new THREE.Mesh(own, new THREE.MeshBasicNodeMaterial({ map: t })), new THREE.Mesh(shared, new THREE.MeshBasicNodeMaterial({ map: kept })));
    expect(releaseDeadSceneCpuArrays(scene)).toBeGreaterThan(N * N * 4);
    expect([own.index!.array.length, own.attributes.position.array.length]).toEqual([0, 0]);
    expect(pixels(t)).toBeNull();
    expect(shared.attributes.position.array.length).toBe(61 * 61 * 3);
    expect(pixels(kept)).not.toBeNull();
  });
});
