import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { emptyCloud, pickSplats, shCoefficients, splatBounds, thinSplats, type SplatCloud, type SplatDegree } from '../src/experimental/splats/cloud';
import { packSpz, readPly, readSplats, readSpz, writePly, writePoints, writeSplat, writeSpz } from '../src/experimental/splats/formats';
import { splatsFromMeshes } from '../src/experimental/splats/fromMeshes';
import { findGround, guessPose, SplatGround, turnBy, turnUp, type ScanPose } from '../src/experimental/splats/ground';
import { ORDER_STEPS, orderSplats, SplatSorter } from '../src/experimental/splats/order';
import { half, packSplats } from '../src/experimental/splats/pack';
import { solidSplats } from '../src/experimental/splats/solid';
import { openScan, ScanOpener, serveScans, type WorkerScope } from '../src/experimental/splats/scan';
import { SplatShadows } from '../src/experimental/splats/shadows';

function dice(seed: number): () => number {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}
/** Splats of all sizes and colours, made here. */
function some(count: number, degree: SplatDegree = 0, seed = 1): SplatCloud {
  const r = dice(seed), c = emptyCloud(count, degree), q = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    c.position.set([r() * 8 - 4, r() * 3, r() * 8 - 4], i * 3);
    c.scale.set([0.004 + r() * 0.2, 0.004 + r() * 0.2, 0.002 + r() * 0.05], i * 3);
    q.set(r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    c.rotation.set([q.x, q.y, q.z, q.w], i * 4);
    c.color.set([r() * 255, r() * 255, r() * 255, 40 + r() * 210], i * 4);
  }
  for (let i = 0; i < c.sh.length; i++) c.sh[i] = Math.round((r() - 0.5) * 120);
  return c;
}
/** A room: a floor of 6 by 6 metres, a wall, a table, and stray splats in the air. */
function room(turn: THREE.Quaternion | null = null, size = 1): SplatCloud {
  const r = dice(5), spots: [number, number, number, number, number, number][] = [];
  const lay = (n: number, f: () => [number, number, number], flat: [number, number, number]): void => { for (let i = 0; i < n; i++) spots.push([...f(), ...flat]); };
  lay(22000, () => [r() * 6 - 3, (r() - 0.5) * 0.02, r() * 6 - 3], [0.04, 0.004, 0.04]);
  lay(9000, () => [r() * 6 - 3, r() * 2, -3], [0.04, 0.04, 0.004]);
  lay(5000, () => [1 + r() * 1, r() * 0.7, 1 + r() * 1], [0.03, 0.03, 0.03]);
  lay(300, () => [r() * 6 - 3, r() * 2.4 - 0.7, r() * 6 - 3], [0.01, 0.01, 0.01]);
  const c = emptyCloud(spots.length, 0), v = new THREE.Vector3(), q = turn ?? new THREE.Quaternion();
  spots.forEach(([x, y, z, a, b, d], i) => {
    v.set(x, y, z).multiplyScalar(size).applyQuaternion(q);
    c.position.set([v.x, v.y, v.z], i * 3);
    c.scale.set([a * size, b * size, d * size], i * 3);
    c.rotation.set([q.x, q.y, q.z, q.w], i * 4);
    c.color.set([128, 128, 128, 240], i * 4);
  });
  return c;
}
const spread = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  expect(a.length).toBe(b.length);
  let most = 0;
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
  return most;
};
/** The same turn may be written with all signs changed. */
const turned = (a: Float32Array, b: Float32Array): number => {
  let most = 0;
  for (let i = 0; i < a.length; i += 4) most = Math.max(most, 1 - Math.abs(a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3]));
  return most;
};

/** The harmonics of a cloud up to a lower degree. */
const pickFirst = (c: SplatCloud, degree: SplatDegree): Int8Array => {
  const all = shCoefficients(c.degree) * 3, k = shCoefficients(degree) * 3;
  return Int8Array.from({ length: c.count * k }, (_, i) => c.sh[Math.floor(i / k) * all + (i % k)]);
};

describe('splat files', () => {
  for (const degree of [0, 1, 2, 3] as SplatDegree[]) {
    it(`reads back a trained .ply with harmonics of degree ${degree}`, async () => {
      const c = some(300, degree), { cloud, format } = await readSplats(writePly(c), 'a.ply');
      expect(format).toBe('ply');
      expect(cloud.degree).toBe(degree);
      expect(cloud.sh.length).toBe(300 * 3 * shCoefficients(degree));
      expect(spread(cloud.position, c.position)).toBeLessThan(1e-6);
      expect(spread(cloud.scale, c.scale)).toBeLessThan(1e-5);
      expect(turned(cloud.rotation, c.rotation)).toBeLessThan(1e-5);
      expect(spread(cloud.color, c.color)).toBeLessThanOrEqual(1);
      expect(spread(cloud.sh, c.sh)).toBeLessThanOrEqual(1);
    });
    for (const version of [2, 3] as const) {
      it(`reads back .spz version ${version} with degree ${degree}`, async () => {
        // Version 2 has 8 bits for each of three parts of a turn: up to some 5 degrees off where the fourth is small.
        const c = some(300, degree), { cloud, format } = await readSplats(await packSpz(c, { version, shBits: 8 }), 'a.spz');
        expect(format).toBe('spz');
        expect(cloud.degree).toBe(degree);
        expect(spread(cloud.position, c.position)).toBeLessThan(1 / 4096);
        for (let i = 0; i < c.scale.length; i++) expect(Math.abs(Math.log(cloud.scale[i] / c.scale[i]))).toBeLessThan(0.035);
        expect(turned(cloud.rotation, c.rotation)).toBeLessThan(version === 2 ? 5e-3 : 1e-4);
        expect(spread(cloud.color, c.color)).toBeLessThanOrEqual(2);
        expect(spread(cloud.sh, c.sh)).toBeLessThanOrEqual(1);
      });
    }
  }
  it('reads back .splat', async () => {
    const c = some(200), { cloud, format } = await readSplats(writeSplat(c), 'a.splat');
    expect(format).toBe('splat');
    expect(spread(cloud.position, c.position)).toBeLessThan(1e-6);
    expect(spread(cloud.scale, c.scale)).toBeLessThan(1e-6);
    expect(turned(cloud.rotation, c.rotation)).toBeLessThan(1e-3);
    expect(spread(cloud.color, c.color)).toBe(0);
  });
  for (const ascii of [false, true]) {
    it(`gives plain points a size from how close they lie, ${ascii ? 'as text' : 'as bytes'}`, async () => {
      const c = room(), { cloud, format } = await readSplats(writePoints(c, ascii), 'a.ply');
      expect(format).toBe('points');
      expect(cloud.count).toBe(c.count);
      expect(spread(cloud.position, c.position)).toBeLessThan(1e-3);
      const wide = [...cloud.scale].sort((a, b) => a - b)[cloud.scale.length >> 1];
      expect(wide).toBeGreaterThan(0.005);
      expect(wide).toBeLessThan(0.2);
    });
  }
  it('knows a file by what is in it, not by its name', async () => {
    expect((await readSplats(writePly(some(5)), 'photo.bin')).format).toBe('ply');
    expect((await readSplats(await packSpz(some(5)), '')).format).toBe('spz');
  });
  it('says what is wrong with a broken file', async () => {
    await expect(readSplats(new ArrayBuffer(0), 'a.ply')).rejects.toThrow();
    await expect(readSplats(new TextEncoder().encode('hello there, this is no scan').buffer as ArrayBuffer, 'a.ply')).rejects.toThrow();
    const short = writeSpz(some(50));
    expect(() => readSpz(short.slice(0, short.byteLength - 40))).toThrow();
    await expect(readSplats(writeSplat(some(5)).slice(0, 70), 'a.splat')).rejects.toThrow();
  });
  it('shows what there is of a .ply that broke off, and says so', () => {
    const all = writePly(some(50)), short = readPly(all.slice(0, all.byteLength - 400));
    expect(readPly(all).cut).toBe(false);
    expect(short.cut).toBe(true);
    expect(short.cloud.count).toBeGreaterThan(35);
    expect(short.cloud.count).toBeLessThan(50);
  });
  it('reads a file from the disk in pieces, with the same result', async () => {
    for (const degree of [0, 2, 3] as SplatDegree[]) {
      // Some 170 bytes and more each: over the 8 MB that are read at once.
      const data = writePly(some(degree ? 40_000 : 3000, degree)), told: number[] = [], [a, b] = [readPly(data), await readSplats(new Blob([data]), 'a.ply', (p) => told.push(p))];
      expect(b.format).toBe('ply');
      expect(b.cut).toBe(false);
      for (const k of ['position', 'scale', 'rotation', 'color', 'sh'] as const) expect(spread(b.cloud[k], a.cloud[k])).toBe(0);
      if (degree === 3) expect(told.length).toBeGreaterThan(1);
    }
    const all = writePly(some(50)), short = await readSplats(new Blob([all.slice(0, all.byteLength - 400)]), 'a.ply');
    expect(short.cut).toBe(true);
    expect((await readSplats(new Blob([await packSpz(some(5))]), 'a.spz')).format).toBe('spz');
    expect((await readSplats(new Blob([writePoints(some(500), true)]), 'a.ply')).cloud.count).toBe(500);
    // A header and nothing behind it.
    expect((await readSplats(new Blob([all.slice(0, all.byteLength - 50 * 17 * 4)]), 'a.ply')).cloud.count).toBe(0);
  });
  it('leaves out harmonics that the device will not use', async () => {
    const c = some(100, 3);
    for (const file of [writePly(c), new Blob([writePly(c)]), await packSpz(c, { shBits: 8 })]) {
      const { cloud } = await readSplats(file, 'a', undefined, 1);
      expect(cloud.degree).toBe(1);
      expect(spread(cloud.sh, pickFirst(c, 1))).toBeLessThanOrEqual(1);
      expect((await readSplats(file instanceof ArrayBuffer ? file.slice(0) : file, 'a', undefined, 0)).cloud.sh.length).toBe(0);
    }
  });
  it('drops splats that are not numbers and still draws the rest', async () => {
    const c = some(20);
    c.position[3] = NaN;
    const { cloud } = await readSplats(writePly(c), 'a.ply');
    expect(cloud.count).toBe(19);
    for (const v of cloud.position) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('thinning', () => {
  it('keeps the limit, prefers what covers much, and keeps harmonics with their splat', () => {
    const c = some(20000, 1), few = thinSplats(c, 5000);
    expect(few.count).toBeLessThanOrEqual(5000);
    expect(few.count).toBeGreaterThan(4500);
    expect(few.sh.length).toBe(few.count * 9);
    const mean = (x: SplatCloud): number => x.color.reduce((s, v, i) => s + (i % 4 === 3 ? v : 0), 0) / x.count;
    expect(mean(few)).toBeGreaterThan(mean(c));
  });
  it('keeps more where the place is seen from', () => {
    const c = some(6000), near = (x: SplatCloud): number => {
      let n = 0;
      for (let i = 0; i < x.count; i++) if (Math.hypot(x.position[i * 3] - 3, x.position[i * 3 + 1] - 1, x.position[i * 3 + 2] - 3) < 1.5) n++;
      return n;
    };
    const plain = thinSplats(c, 1500), focused = thinSplats(c, 1500, { at: [3, 1, 3], reach: 1 });
    expect(focused.count).toBeGreaterThan(1450);
    expect(focused.count).toBeLessThanOrEqual(1500);
    expect(near(focused)).toBeGreaterThan(near(plain) * 1.3);
  });
  it('leaves a small cloud alone, and an empty one', () => {
    const c = some(10);
    expect(thinSplats(c, 10)).toBe(c);
    expect(thinSplats(emptyCloud(0), 10).count).toBe(0);
  });
  it('picks by number', () => {
    const c = some(10, 2), p = pickSplats(c, [7, 2]);
    expect([...p.position]).toEqual([...c.position.slice(21, 24), ...c.position.slice(6, 9)]);
    expect([...p.sh.slice(0, 24)]).toEqual([...c.sh.slice(7 * 24, 8 * 24)]);
  });
  it('finds the middle despite strays', () => {
    const c = some(1000);
    c.position.set([9000, 9000, 9000], 0);
    const { center, radius } = splatBounds(c);
    expect(Math.hypot(center[0], center[1] - 1.5, center[2])).toBeLessThan(0.5);
    expect(radius).toBeLessThan(8);
  });
});

describe('order', () => {
  it('puts the farthest first, within one step, and each once', () => {
    const c = some(5000), out = new Uint32Array(5000), eye = [1, 1, 6];
    orderSplats(c.position, 5000, eye[0], eye[1], eye[2], 3, out, new Uint16Array(5000), new Uint32Array(ORDER_STEPS));
    expect(new Set(out).size).toBe(5000);
    const d = [...out].map((i) => Math.hypot(c.position[i * 3] - eye[0], c.position[i * 3 + 1] - eye[1], c.position[i * 3 + 2] - eye[2]));
    for (let i = 1; i < d.length; i++) expect(d[i]).toBeLessThanOrEqual(d[i - 1] + 0.001);
  });
  it('still tells far things apart: a line of trees 20 times as far as the place is big', () => {
    // Backwards in the file, half a metre apart, 100 to 200 m away, in a place of 10 m.
    const n = 200, p = new Float32Array(n * 3), out = new Uint32Array(n);
    for (let i = 0; i < n; i++) p[i * 3] = 100 + i * 0.5;
    orderSplats(p, n, 0, 0, 0, 5, out, new Uint16Array(n), new Uint32Array(ORDER_STEPS));
    expect([...out]).toEqual(Array.from({ length: n }, (_, i) => n - 1 - i));
  });
  it('asks again only when the eye has moved, not when it turns', () => {
    let orders = 0;
    const s = new SplatSorter(some(100).position, 3, () => orders++, false);
    expect(s.look(0, 0, 0, 0.01)).toBe(true);
    expect(s.look(0, 0, 0.005, 0.01)).toBe(false);
    expect(s.look(0, 0, 0.02, 0.01)).toBe(true);
    expect(orders).toBe(2);
    expect(s.inWorker).toBe(false);
    s.dispose();
  });
  it('sorts for the last place when the eye moved while the worker was busy, and then rests', () => {
    type Sent = { id: number; x: number; out: Uint32Array };
    const sent: Sent[] = [], real = globalThis.Worker;
    let worker!: { onmessage: ((e: object) => void) | null };
    globalThis.Worker = class { onmessage = null; constructor() { worker = this; } postMessage(m: Sent): void { if (m.id) sent.push({ ...m }); } terminate(): void {} } as never;
    const answer = (): void => worker.onmessage!({ data: { out: sent.at(-1)!.out, ms: 5 } });
    try {
      let orders = 0;
      const s = new SplatSorter(new Float32Array([0, 0, 1, 0, 0, 3]), 1, () => orders++, true);
      expect(s.busy).toBe(false);
      expect(s.look(0, 0, 0, 0.01)).toBe(true);
      for (let x = 1; x <= 5; x++) expect(s.look(x, 0, 0, 0.01)).toBe(false);
      expect(sent.map((m) => m.x)).toEqual([0]);
      // Nobody looks again from here on, as on a page that stopped drawing: one more order, for the last place, and no other.
      answer();
      expect(sent.map((m) => m.x)).toEqual([0, 5]);
      expect(s.busy).toBe(true);
      answer();
      expect(s.busy).toBe(false);
      for (let i = 0; i < 100; i++) expect(s.look(5, 0, 0, 0.01)).toBe(false);
      expect([sent.length, orders, s.sorts]).toEqual([2, 2, 2]);
      // There and back again while it sorts: the order on its way is the right one.
      s.look(7, 0, 0, 0.01);
      s.look(8, 0, 0, 0.01);
      s.look(7, 0, 0, 0.01);
      answer();
      expect([s.busy, sent.at(-1)!.x, sent.length]).toEqual([false, 7, 3]);
      // Asked for at any rate, as before a jump is shown, even while another one is on its way.
      s.look(9, 0, 0, 0.01);
      s.look(9, 0, 0, -1);
      answer();
      expect(s.busy).toBe(true);
      s.look(20, 0, 0, 0.01);
      s.dispose();
      expect([worker.onmessage, s.busy, sent.length]).toEqual([null, false, 5]);
    } finally {
      globalThis.Worker = real;
    }
  });
  it('goes on by itself when the worker is not allowed to start', () => {
    const made: { onerror?: (e: object) => void; terminate(): void }[] = [], real = globalThis.Worker;
    globalThis.Worker = class { onerror?: (e: object) => void; constructor() { made.push(this); } postMessage(): void {} terminate(): void {} } as never;
    try {
      const orders: number[][] = [], s = new SplatSorter(new Float32Array([0, 0, 1, 0, 0, 3, 0, 0, 2]), 1, (o) => orders.push([...o]), true);
      expect(s.look(0, 0, 0, 0.01)).toBe(true);
      expect(s.inWorker).toBe(true);
      made[0].onerror!({});
      expect(s.inWorker).toBe(false);
      expect(s.look(0, 0, 0, 0.01)).toBe(true);
      expect(orders).toEqual([[1, 2, 0]]);
      s.dispose();
    } finally {
      globalThis.Worker = real;
    }
  });
});

describe('shadows of solid things', () => {
  it('are looked up in the same spot on WebGPU and WebGL', () => {
    const on = (coordinateSystem: number): number[] => {
      const shadows = new SplatShadows(64, 2), splats = { shadowMatrix: { value: new THREE.Matrix4() } };
      shadows.render({ coordinateSystem, getRenderTarget: () => null, setRenderTarget() {}, render() {} } as never, new THREE.Vector3(1, 0, 2), splats as never);
      // Half a meter up in the picture that the sun sees is fewer rows from its top.
      return new THREE.Vector3(1, 0.5, 2).applyMatrix4(splats.shadowMatrix.value).toArray();
    };
    const gpu = on(THREE.WebGPUCoordinateSystem), gl = on(THREE.WebGLCoordinateSystem);
    expect(gpu[1]).toBeLessThan(0.5);
    gpu.forEach((v, i) => expect(gl[i]).toBeCloseTo(v, 6));
  });
});

describe('closed surfaces', () => {
  it('are found in floors and walls, not in strays or in what moves', () => {
    const c = room(), solid = solidSplats(c), at = { floor: 0, wall: 0, stray: 0 };
    for (const i of solid) at[i < 22000 ? 'floor' : i < 31000 ? 'wall' : i >= 36000 ? 'stray' : 'floor']++;
    expect(at.floor + at.wall).toBeGreaterThan(5000);
    expect(at.wall).toBeGreaterThan(500);
    expect(at.stray).toBeLessThan(solid.length * 0.01);
    c.sway = new Uint8Array(c.count).fill(1);
    expect(solidSplats(c).length).toBe(0);
  });
  it('end before the rim, where a surface gets thin', () => {
    // A square of 2 m in the middle of nothing: splats of 2 cm, 2.5 cm apart.
    const side = 80, c = emptyCloud(side * side);
    for (let i = 0; i < c.count; i++) {
      c.position.set([(i % side) / 40 - 1, 0, Math.floor(i / side) / 40 - 1], i * 3);
      c.scale.set([0.02, 0.0005, 0.02], i * 3);
      c.rotation.set([0, 0, 0, 1], i * 4);
      c.color.set([128, 128, 128, 250], i * 4);
    }
    const solid = solidSplats(c);
    expect(solid.length).toBeGreaterThan(1500);
    for (const i of solid) for (const v of [i % side, Math.floor(i / side)]) expect(Math.min(v, side - 1 - v)).toBeGreaterThan(0);
  });
  it('do not come out of a thin veil, of nothing, or in too great a number', () => {
    const veil = room();
    for (let i = 3; i < veil.color.length; i += 4) veil.color[i] = 90;
    expect(solidSplats(veil).length).toBe(0);
    expect(solidSplats(emptyCloud(0)).length).toBe(0);
    expect(solidSplats(room(), { most: 100 }).length).toBeCloseTo(100, -1);
    // Any size of place gives the same ones.
    expect(solidSplats(room(null, 50)).length / solidSplats(room()).length).toBeCloseTo(1, 1);
  });
});

describe('packing', () => {
  it('writes half floats that read back', () => {
    for (const v of [0, 1, -1, 0.5, 0.1, -0.333, 3.75, 6e-5, 1000, 65504]) expect(Math.abs(THREE.DataUtils.fromHalfFloat(half(v)) - v)).toBeLessThanOrEqual(Math.max(6e-8, Math.abs(v) * 5e-4));
    expect(THREE.DataUtils.fromHalfFloat(half(1e9))).toBeGreaterThan(60000);
  });
  it('keeps the shape: turned widths come back from the packed numbers', () => {
    const c = some(50), p = packSplats(c), h = (w: number, up: number): number => THREE.DataUtils.fromHalfFloat((w >>> (up * 16)) & 65535);
    for (let i = 0; i < 50; i++) {
      const o = i * 8 + 4, d = p.data, size = h(d[o + 3], 0) ** 2, m = [h(d[o], 0), h(d[o], 1), h(d[o + 1], 0), h(d[o + 1], 1), h(d[o + 2], 0), h(d[o + 2], 1)].map((v) => v * size);
      const R = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(...c.rotation.slice(i * 4, i * 4 + 4))), col = [0, 1, 2].map((k) => new THREE.Vector3().setFromMatrixColumn(R, k));
      const want = (a: 'x' | 'y' | 'z', b: 'x' | 'y' | 'z'): number => col.reduce((s, v, k) => s + v[a] * v[b] * c.scale[i * 3 + k] ** 2, 0), most = Math.max(...c.scale.slice(i * 3, i * 3 + 3)) ** 2;
      const all = [want('x', 'x'), want('x', 'y'), want('x', 'z'), want('y', 'y'), want('y', 'z'), want('z', 'z')];
      for (let k = 0; k < 6; k++) expect(Math.abs(m[k] - all[k])).toBeLessThan(most * 0.004);
    }
  });
});

describe('the floor of a scan', () => {
  const straight: ScanPose = { rotation: [0, 0, 0, 1], scale: 1, floor: 0, middle: [0, 0] };
  it('is found with its walls and what stands on it, despite strays', () => {
    const g = new SplatGround(findGround(room(), straight, { reach: 4 }));
    expect(Math.abs(g.heightAt(0, 0))).toBeLessThan(0.05);
    expect(g.fits(0, 0, 0.15)).toBe(true);
    expect(g.isOpen(1.5, 1.5)).toBe(false);
    expect(g.isOpen(0, -3)).toBe(false);
    expect(g.isOpen(3.6, 0)).toBe(false);
    const [x, z] = g.nearestFit(1.5, 1.5, 0.12)!;
    expect(Math.hypot(x - 1.5, z - 1.5)).toBeLessThan(1);
    expect(g.fits(x, z, 0.12)).toBe(true);
    const all = findGround(room(), straight, { reach: 4 }).open.reduce((s, v) => s + v, 0) * 0.08 * 0.08;
    expect(all).toBeGreaterThan(29);
    expect(all).toBeLessThan(36);
  });
  it('gives shade behind a wall and none in the open', () => {
    const g = new SplatGround(findGround(room(), straight, { reach: 4 })), s = Math.SQRT1_2;
    expect(g.lightFrom(-1.5, 0.3, -2.4, 0, s, -s)).toBeLessThan(0.45);
    expect(g.lightFrom(-1.5, 0.3, 0, 0, s, s)).toBeGreaterThan(0.75);
  });
  it('is hit by a ray, and not beside it', () => {
    const g = new SplatGround(findGround(room(), straight, { reach: 4 })), h = g.hit(0, 1, 2, 0, -Math.SQRT1_2, -Math.SQRT1_2)!;
    expect(h[2]).toBeCloseTo(1, 1);
    expect(g.hit(0, 1, 0, 0, 1, 0)).toBeNull();
  });
  it('turns a scan upright that lies on its side or on its head', () => {
    for (const q of [new THREE.Quaternion(), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0.2).normalize(), 1.45), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0.3, 0.2, 1).normalize(), 0.35)]) {
      const c = room(q), p = guessPose(c), up = new THREE.Vector3(0, 1, 0).applyQuaternion(q), now = turnBy(p.rotation, up.x, up.y, up.z);
      expect(now[1]).toBeGreaterThan(0.995);
      expect(p.scale).toBe(1);
      const g = new SplatGround(findGround(c, p, { reach: 4 })), at = turnBy(p.rotation, 0, 0, 0);
      expect(g.fits(at[0], at[2], 0.12)).toBe(true);
    }
  });
  it('makes a scan without a scale about as large as a room', () => {
    const p = guessPose(room(null, 0.05));
    expect(p.scale * 0.05).toBeGreaterThan(0.6);
    expect(p.scale * 0.05).toBeLessThan(2.5);
  });
  it('does not fail on nothing', () => {
    const p = guessPose(emptyCloud(0)), g = new SplatGround(findGround(emptyCloud(0), p, { reach: 1 }));
    expect(g.fits(0, 0, 0.1)).toBe(false);
    expect(g.nearestFit(0, 0, 0.1)).toBeNull();
    expect(Number.isFinite(g.heightAt(0, 0))).toBe(true);
  });
  it('turns any way up, straight down too', () => {
    for (const v of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0.3, -0.9, 0.2]] as [number, number, number][]) {
      const l = Math.hypot(...v), up = turnBy(turnUp(v), v[0] / l, v[1] / l, v[2] / l);
      expect(up[1]).toBeCloseTo(1, 5);
    }
  });
});

describe('opening', () => {
  const options = { splats: 3000, degree: 1 as SplatDegree };
  it('reads, thins, stands up and packs', async () => {
    const steps: string[] = [], s = await openScan(writePly(some(9000, 2)), 'a.ply', options, (step) => { if (steps.at(-1) !== step) steps.push(step); });
    expect(steps).toEqual(['read', 'floor', 'sort out', 'pack']);
    expect(s.given).toBe(9000);
    expect(s.cloud.count).toBeLessThanOrEqual(3000);
    expect(s.packed.degree).toBe(1);
  });
  it('says how far back one can stand before a wall is in the way', () => {
    const c = room(), g = new SplatGround(findGround(c, guessPose(c), { reach: 4 })), back = g.standBack(0, 1, 0, 5, 0.1);
    // The wall is at z = -3; the other sides are open.
    expect(back[24]).toBeGreaterThan(1.8);
    expect(back[24]).toBeLessThan(3.2);
    expect(back[0]).toBe(5);
    expect(back[36]).toBe(5);
  });
  it('finds the same floor however few splats are kept', async () => {
    const few = new SplatGround((await openScan(writePly(room()), 'room.ply', { splats: 900, degree: 0, ground: { reach: 4 } })).ground);
    expect(few.fits(0, 0, 0.3)).toBe(true);
    expect(few.fits(-2, 2, 0.3)).toBe(true);
  });
  it('works the same through a worker, and finds the floor again when it is turned', async () => {
    // A worker's two ends, without the worker.
    const page = { onmessage: null as ((e: MessageEvent) => void) | null, onerror: null, postMessage: (m: unknown) => queueMicrotask(() => scope.onmessage!({ data: m } as MessageEvent)), terminate: () => {} };
    const scope: WorkerScope = { onmessage: null, postMessage: (m) => queueMicrotask(() => page.onmessage!({ data: m } as MessageEvent)) };
    serveScans(scope);
    const opener = new ScanOpener(page as unknown as Worker), s = await opener.open(writePly(room()), 'room.ply', { splats: 1e6, degree: 0 });
    expect(s.cloud.count).toBe(room().count);
    expect(s.cloud.position.length).toBe(s.cloud.count * 3);
    expect(new SplatGround(s.ground).fits(0, 0, 0.12)).toBe(true);
    const over = await opener.ground({ ...s.pose, rotation: [1, 0, 0, 0] }, { reach: 4 });
    expect(over.open.length).toBeGreaterThan(0);
    await expect(opener.open(new ArrayBuffer(3), 'x.ply', options)).rejects.toThrow();
  });
});

describe('from triangles', () => {
  it('covers each face by its area, in its colour', () => {
    const g = new THREE.Group(), red = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff0000 })), blue = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x0000ff }));
    blue.position.x = 5;
    g.add(red, blue);
    const c = splatsFromMeshes(g, { splats: 11000, light: (_a, _n, out) => out.setRGB(1, 1, 1) });
    let blues = 0;
    for (let i = 0; i < c.count; i++) {
      const x = c.position[i * 3];
      if (c.color[i * 4 + 2] > 200) {
        blues++;
        expect(x).toBeGreaterThan(4.4);
      } else expect(Math.max(Math.abs(x), Math.abs(c.position[i * 3 + 1]) * 2, Math.abs(c.position[i * 3 + 2]) * 2)).toBeCloseTo(1, 4);
    }
    expect(blues).toBeGreaterThan(960);
    expect(blues).toBeLessThan(1040);
  });
  it('lies flat on the surface and reads pictures', () => {
    const map = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]), 2, 1);
    map.needsUpdate = true;
    const c = splatsFromMeshes(new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map })), { splats: 500, light: (_a, _n, out) => out.setRGB(1, 1, 1) });
    for (let i = 0; i < c.count; i++) {
      const n = turnBy(c.rotation.slice(i * 4, i * 4 + 4), 0, 0, 1);
      expect(Math.abs(n[1])).toBeCloseTo(1, 4);
      expect(c.scale[i * 3 + 2]).toBeLessThan(c.scale[i * 3] * 0.2);
      expect(c.color[i * 4 + (c.position[i * 3] < 0 ? 0 : 1)]).toBe(255);
    }
  });
  it('makes nothing of nothing', () => {
    expect(splatsFromMeshes(new THREE.Group()).count).toBe(0);
  });
});
