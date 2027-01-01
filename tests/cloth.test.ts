/** Cloth: how it hangs, waves, sleeps, touches and is drawn (`src/experimental/cloth/`). */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CLOTH_STEP, ClothSim, ClothView, type ClothSimOptions, type ClothSpec } from '../src/experimental/index';
import { CAB, CARGO, Waving } from '../examples/features/cloth/scene';

type P = [number, number, number];
const tableOf = (view: ClothView): THREE.DataTexture => (view as unknown as { table: THREE.DataTexture }).table;
const FLAG: ClothSpec = { kind: 'flag', size: [2.4, 1.5], pins: 'left', place: (u, v) => [0.06 + u * 2.4, 6 - v * 1.5, 0] };
const SHEET: ClothSpec = { kind: 'washing', size: [1.8, 1.5], pins: 'top', place: (u, v) => [u * 1.8, 3 - v * 1.5, 0] };
const point = (s: ClothSim, id: number, i: number, j: number): P => { const o = (id * s.columns * s.rows + j * s.columns + i) * 3; return [s.now[o], s.now[o + 1], s.now[o + 2]]; };
const all = (s: ClothSim, id: number): P[] => Array.from({ length: s.columns * s.rows }, (_, k) => point(s, id, k % s.columns, Math.floor(k / s.columns)));
const run = (s: { update(dt: number): void }, seconds: number, each?: (t: number) => void): void => { for (let i = 0; i < Math.round(seconds * 60); i++) { each?.(i / 60); s.update(CLOTH_STEP); } };
const far = (a: P, b: P): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mean = (list: P[], c: number): number => list.reduce((sum, p) => sum + p[c], 0) / list.length;
/** How long its threads are against what they should be: the longest, and all together. */
const stretch = (s: ClothSim, id: number, w: number, h: number): [number, number] => {
  let most = 0, sum = 0, n = 0;
  for (let j = 0; j < s.rows; j++) for (let i = 0; i < s.columns; i++) {
    if (i + 1 < s.columns) { const r = far(point(s, id, i, j), point(s, id, i + 1, j)) / (w / (s.columns - 1)); most = Math.max(most, r); sum += r; n++; }
    if (j + 1 < s.rows) { const r = far(point(s, id, i, j), point(s, id, i, j + 1)) / (h / (s.rows - 1)); most = Math.max(most, r); sum += r; n++; }
  }
  return [most, sum / n];
};

describe('a cloth in the wind', () => {
  it.each([[12, 8], [24, 16]])('hangs down in still air and stands out in a wind (%d x %d)', (columns, rows) => {
    const tip = (wind: number): P => { const s = new ClothSim({ columns, rows }), id = s.add(FLAG); s.setWind(0, wind); run(s, 8); const e = all(s, id).filter((_, k) => k % columns === columns - 1); return [mean(e, 0), mean(e, 1), mean(e, 2)]; };
    const calm = tip(0), breeze = tip(3), storm = tip(14);
    expect(Math.hypot(calm[0], calm[2])).toBeLessThan(1);
    expect(calm[1]).toBeLessThan(4);
    expect(breeze[2]).toBeGreaterThan(0.8);
    expect(storm[2]).toBeGreaterThan(1.7);
    expect(storm[1]).toBeGreaterThan(breeze[1]);
    expect(breeze[1]).toBeGreaterThan(calm[1] + 0.3);
  });

  it('flaps: the loose edge goes to and fro, the held one stays', () => {
    const s = new ClothSim(), id = s.add(FLAG);
    s.setWind(8, 0);
    run(s, 4);
    let low = Infinity, high = -Infinity, turns = 0, was = 0, way = 0;
    run(s, 6, () => {
      const z = point(s, id, 11, 4)[2], now = Math.sign(z - was);
      low = Math.min(low, z); high = Math.max(high, z);
      if (now && way && now !== way) turns++;
      if (now) way = now;
      was = z;
      expect(point(s, id, 0, 4)).toEqual([0.06, 6 - (4 / 7) * 1.5, 0]);
    });
    expect(high - low).toBeGreaterThan(0.25);
    expect(turns).toBeGreaterThan(5);
  });

  it.each([[4, 1.03], [15, 1.05], [30, 1.09]])('keeps its size at %d m/s', (wind, whole) => {
    const s = new ClothSim(), id = s.add(FLAG);
    s.setWind(wind, wind / 3);
    let worst = 0;
    run(s, 10, (t) => { if (t > 2) worst = Math.max(worst, stretch(s, id, 2.4, 1.5)[1]); });
    expect(worst).toBeLessThan(whole);
    // And no spot is further from the pole than there is cloth between.
    for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) expect(far(point(s, id, i, j), point(s, id, 0, j))).toBeLessThan((2.4 * i) / 11 + 0.02);
  });

  it('is lifted less when it is heavier, and hardly where the air cannot get at it', () => {
    const lift = (more: Partial<ClothSpec>): number => { const s = new ClothSim(), id = s.add({ ...SHEET, ...more }); s.setWind(0, 4); run(s, 3); let z = 0; run(s, 5, () => { z += mean(all(s, id), 2) / 300; }); return z; };
    const light = lift({ weight: 0.2 }), heavy = lift({ weight: 1.2 });
    expect(light).toBeGreaterThan(heavy * 1.5);
    expect(heavy).toBeGreaterThan(0.1);
    expect(lift({ weight: 0.2, open: 0 })).toBeLessThan(0.03);
  });

  it('takes the wind of the place it hangs at', () => {
    const s = new ClothSim({ wind: (x, _y, _z, out) => { out.x = 0; out.y = 0; out.z = x > 5 ? 6 : 0; } }), here = s.add(SHEET), there = s.add({ ...SHEET, place: (u, v) => [10 + u * 1.8, 3 - v * 1.5, 0] });
    run(s, 4);
    expect(Math.abs(mean(all(s, here), 2))).toBeLessThan(0.02);
    expect(mean(all(s, there), 2)).toBeGreaterThan(0.3);
  });

  it('fills a sail that is cut fuller than its frame', () => {
    const s = new ClothSim(), id = s.add({ kind: 'sail', size: [1, 1], cut: (u, v) => [u * v * 2.2, v * 3], pins: (u, v) => u === 0 || v === 0 || (u === 1 && v === 1), place: (u, v) => [u * v * 2, 4 - v * 3, 0] });
    s.setWind(0, 6);
    run(s, 5);
    expect(point(s, id, 6, 5)[2]).toBeGreaterThan(0.2);
    expect(point(s, id, 11, 7)).toEqual([2, 1, 0]);
  });
});

describe('a cloth against things', () => {
  it('never goes through its own pole, whichever way the wind turns', () => {
    const s = new ClothSim(), id = s.add(FLAG);
    s.addBody({ kind: 'post', from: [0, 0, 0], to: [0, 6.3, 0], radius: 0.04 });
    let near = Infinity;
    run(s, 40, (t) => {
      // The wind goes round once in ten seconds, now weak, now a storm.
      const a = t * 0.63, w = 3 + 12 * (Math.floor(t / 5) % 2);
      s.setWind(Math.cos(a) * w, Math.sin(a) * w);
      for (let j = 0; j < 8; j++) for (let i = 1; i < 11; i++) {
        const [x0, , z0] = point(s, id, i, j), [x1, , z1] = point(s, id, i + 1, j), dx = x1 - x0, dz = z1 - z0, k = Math.min(1, Math.max(0, -(x0 * dx + z0 * dz) / (dx * dx + dz * dz || 1)));
        near = Math.min(near, Math.hypot(x0 + dx * k, z0 + dz * k));
      }
    });
    expect(near).toBeGreaterThan(0.035);
  });

  it('lies on a box, over its edges and not in it', () => {
    const s = new ClothSim({ ground: () => 0 }), id = s.add({ kind: 'tarp', size: [2.4, 2.4], pins: () => false, place: (u, v) => [u * 2.4 - 1.2, 1.4, v * 2.4 - 1.2] });
    s.addBody({ kind: 'box', size: [1.2, 1, 1.2], at: [0, 0.5, 0] });
    run(s, 6);
    const p = all(s, id);
    for (const [x, y, z] of p) {
      expect(y).toBeGreaterThan(0.01);
      expect(Math.abs(x) < 0.59 && Math.abs(z) < 0.59 && y < 0.995).toBe(false);
    }
    expect(p.filter((q) => q[1] > 0.98).length).toBeGreaterThan(20);
    expect(Math.min(...p.map((q) => q[1]))).toBeLessThan(0.45);
    // It is still there: friction holds it.
    expect(Math.abs(mean(p, 0))).toBeLessThan(0.25);
  });

  it('is pushed by somebody who walks through, and hangs down again', () => {
    const s = new ClothSim(), id = s.add(SHEET), body = { position: { x: 0.9, y: 0, z: -2 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
    s.addBody({ kind: 'post', on: body, from: [0, 0.3, 0], to: [0, 1.6, 0], radius: 0.25 });
    run(s, 2);
    expect(s.asleep(id)).toBe(true);
    let out = 0;
    run(s, 3, () => { body.position.z += 1.4 / 60; out = Math.max(out, ...all(s, id).map((q) => q[2])); });
    expect(out).toBeGreaterThan(0.6);
    run(s, 12);
    expect(Math.abs(mean(all(s, id), 2))).toBeLessThan(0.1);
    expect(s.asleep(id)).toBe(true);
  });

  it('feels a car that passes without touching it', () => {
    const swing = (z: number): number => {
      const s = new ClothSim(), id = s.add(SHEET), car = { position: { x: -20, y: 0, z }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
      s.addBody({ kind: 'box', on: car, size: [4.4, 1.5, 1.8], at: [0, 0.75, 0] });
      run(s, 1);
      let most = 0;
      run(s, 4, () => { car.position.x += 12 / 60; most = Math.max(most, ...all(s, id).map((q) => Math.abs(q[2]))); });
      return most;
    };
    expect(swing(-1.8)).toBeGreaterThan(0.12);
    expect(swing(-14)).toBeLessThan(0.02);
  });

  it('goes with a truck, also round a bend, and what is put somewhere else at once is not dragged there', () => {
    const w = new Waving(false), box = new THREE.Vector3(), back = new THREE.Quaternion();
    const out = (): number => {
      const drawn = new Float32Array(w.cloths.columns * w.cloths.rows * 3);
      w.cloths.drawn(w.tarp, drawn);
      back.copy(w.truck.quaternion).invert();
      let worst = -Infinity;
      for (let k = 0; k < drawn.length; k += 3) { box.fromArray(drawn, k).sub(w.truck.position).applyQuaternion(back); worst = Math.max(worst, Math.abs(box.x - CARGO.at[0]) - CARGO.size[0] / 2 - 0.45, Math.abs(box.z) - CARGO.size[2] / 2 - 0.6, box.y - 2.75); }
      return worst;
    };
    let worst = -Infinity;
    // Longer than it needs from one end of the quay to the other: it is put back to the start once.
    run(w, 14, () => { worst = Math.max(worst, out()); });
    expect(worst).toBeLessThan(0);
  });

  it('starts at the pace of what it hangs on, and keeps it when that is put elsewhere at once', () => {
    // Where no air gets at it, only a jerk would swing it.
    const car = { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } }, s = new ClothSim(), id = s.add({ ...SHEET, on: car, open: 0 });
    let off = 0;
    const drive = (seconds: number): void => { for (let i = 0; i < seconds * 60; i++) { car.position.x += 20 / 60; s.update(CLOTH_STEP); all(s, id).forEach((q, k) => { off = Math.max(off, Math.abs(car.position.x + ((k % 12) / 11) * 1.8 - q[0])); }); } };
    drive(2);
    car.position.x -= 300;
    drive(2);
    expect(off).toBeLessThan(0.05);
  });

  it('can be taken hold of, drawn away and let go', () => {
    const s = new ClothSim(), id = s.add(SHEET);
    run(s, 2);
    const hit = s.pick({ x: 0.9, y: 1.8, z: 5 }, { x: 0, y: 0, z: -1 });
    expect(hit?.id).toBe(id);
    expect(hit!.far).toBeCloseTo(5, 1);
    expect(s.pick({ x: 5, y: 1.8, z: 5 }, { x: 0, y: 0, z: -1 })).toBe(null);
    run(s, 1.5, () => s.hold(id, hit!.point, 0.9, 2.2, 0.8));
    expect(far(point(s, id, hit!.point % 12, Math.floor(hit!.point / 12)), [0.9, 2.2, 0.8])).toBeLessThan(0.15);
    // Further than there is cloth: it goes as far as it can and isn't torn long.
    run(s, 1.5, () => s.hold(id, hit!.point, 0.9, 2.2, 30));
    expect(stretch(s, id, 1.8, 1.5)[1]).toBeLessThan(1.12);
    s.letGo(id);
    run(s, 12);
    expect(s.asleep(id)).toBe(true);
    expect(Math.abs(mean(all(s, id), 2))).toBeLessThan(0.1);
  });

  it('falls when its pegs are gone, and lies on the ground', () => {
    const s = new ClothSim({ ground: () => 0 }), id = s.add(SHEET);
    s.loose(id, (u) => u < 0.5);
    run(s, 1);
    expect(point(s, id, 0, 0)[1]).toBeLessThan(2.5);
    expect(point(s, id, 11, 0)).toEqual([1.8, 3, 0]);
    s.loose(id);
    run(s, 6);
    for (const p of all(s, id)) { expect(p[1]).toBeGreaterThan(0.01); expect(p[1]).toBeLessThan(0.6); }
  });
});

describe('a cloth that need not move', () => {
  it('sleeps in still air, and nothing changes any more; a gust, a hand and a move wake it', () => {
    const frame = { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } }, s = new ClothSim(), id = s.add({ ...SHEET, on: frame }), other = s.add({ ...SHEET, place: (u, v) => [30 + u * 1.8, 3 - v * 1.5, 0] });
    expect(s.settle(20)).toBeLessThan(600);
    expect(s.awake).toBe(0);
    const at = s.changes, was = Array.from(s.now);
    run(s, 2);
    expect(s.changes).toBe(at);
    expect(Array.from(s.now)).toEqual(was);
    frame.position.x = 0.2;
    run(s, 0.1);
    expect([s.asleep(id), s.asleep(other)]).toEqual([false, true]);
    s.settle(20);
    s.setWind(0, 0.3);
    run(s, 0.1);
    expect(s.awake).toBe(0);
    s.setWind(0, 3);
    run(s, 0.1);
    expect(s.awake).toBe(2);
  });

  // Few points over the edge of a load: at the third of these moments the fold went up and down for ever.
  it.each([14.0436, 15.2607, 17.8866, 17.1633, 2.5])('comes to rest over a load, wherever the truck stops (%d s)', (at) => {
    const w = new Waving(false), c = w.cloths;
    c.settle(1);
    for (const id of [...w.flags, ...w.washing, ...w.awnings, ...w.sails]) c.remove(id);
    w.pass();
    run(w, at);
    w.wind = 0;
    w.driving = false;
    // The truck rolls out first, and wakes it once or twice.
    run(w, 13);
    expect(c.awake).toBe(0);
    const lying = c.now.slice();
    run(w, 2);
    expect(c.now).toEqual(lying);
  });

  it('also goes to sleep far off, where it is worked out more coarsely', () => {
    const w = new Waving(true), { cloths } = w, still = [...w.flags, ...w.washing, ...w.awnings, ...w.banners];
    cloths.seen = () => 1;
    run(w, 3);
    expect(still.filter((id) => cloths.asleep(id))).toEqual([]);
    w.wind = 0;
    w.driving = false;
    run(w, 15);
    expect(still.filter((id) => !cloths.asleep(id))).toEqual([]);
  });

  it('is not worked out behind your back or far away, and goes on from there', () => {
    const s = new ClothSim(), here = s.add(FLAG), away = s.add({ ...FLAG, place: (u, v) => [200 + u * 2.4, 6 - v * 1.5, 0] }), view = new ClothView(s, { distance: 50 }), eye = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
    const look = (yaw: number): void => { eye.position.set(1, 5, 12); eye.rotation.y = yaw; eye.updateMatrixWorld(); };
    s.setWind(6, 0);
    look(0);
    const frame = (): void => { s.update(CLOTH_STEP); view.update(CLOTH_STEP, eye); };
    for (let i = 0; i < 60; i++) frame();
    expect([s.asleep(here), s.asleep(away)]).toEqual([false, true]);
    look(Math.PI);
    frame(); frame();
    expect([s.asleep(here), s.awake]).toEqual([true, 0]);
    const was = Array.from(s.now), version = tableOf(view).version;
    for (let i = 0; i < 240; i++) frame();
    expect(Array.from(s.now)).toEqual(was);
    // The far one's ripple in the picture has come to its strength by then; after that nothing is sent.
    const sent = tableOf(view).version;
    for (let i = 0; i < 30; i++) frame();
    expect(tableOf(view).version).toBe(sent);
    expect(sent).toBeGreaterThanOrEqual(version);
    look(0);
    frame(); frame();
    expect(s.asleep(here)).toBe(false);
    view.dispose();
    expect(s.seen).toBe(null);
  });

  it('is found on its boat again when somebody looks', () => {
    const boat = { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } }, s = new ClothSim(), id = s.add({ ...FLAG, on: boat });
    s.setWind(4, 0);
    run(s, 3);
    s.seen = () => 0;
    run(s, 2, () => { boat.position.z += 8 / 60; });
    const drawn = new Float32Array(96 * 3);
    s.drawn(id, drawn);
    expect(drawn[2]).toBeCloseTo(16, 5);
    s.seen = null;
    run(s, 0.05, () => { boat.position.z += 8 / 60; });
    for (const p of all(s, id)) expect(Math.abs(p[2] - boat.position.z)).toBeLessThan(2.5);
    expect(stretch(s, id, 2.4, 1.5)[1]).toBeLessThan(1.1);
  });
});

describe('many cloths', () => {
  /** A row of flags 4 m apart, from the eye away; `eye` is where it stands on that line. */
  const row = (many: number, options: ClothSimOptions = {}): { s: ClothSim; ids: number[]; eye: { x: number } } => {
    const s = new ClothSim({ capacity: many, columns: 24, rows: 16, ...options }), eye = { x: 0 }, ids = Array.from({ length: many }, (_, i) => s.add({ ...FLAG, place: (u, v) => [i * 4 + u * 2.4, 6 - v * 1.5, 0] }));
    s.setWind(6, 2);
    s.seen = (x) => { const far = Math.abs(x - eye.x); return far > 200 ? 0 : far > 18 ? 18 / far : 2 - far / 18; };
    return { s, ids, eye };
  };
  const ALL = 24 * 16;

  it('have all their points near by, few far off, and only so many move', () => {
    const { s, ids, eye } = row(12, { full: 3, most: 8 });
    run(s, 0.5);
    let now = ids.map((id) => s.moving(id));
    expect(now.slice(0, 3)).toEqual([ALL, ALL, ALL]);
    for (const n of now.slice(3, 8)) { expect(n).toBeGreaterThan(60); expect(n).toBeLessThan(ALL * 0.36); }
    expect(now.slice(8)).toEqual([0, 0, 0, 0]);
    // The eye goes to the other end, and they follow.
    eye.x = 46;
    run(s, 0.5);
    now = ids.map((id) => s.moving(id));
    expect(now.slice(9)).toEqual([ALL, ALL, ALL]);
    expect(now.slice(0, 4)).toEqual([0, 0, 0, 0]);
    s.seen = null;
    run(s, 0.1);
    expect(ids.map((id) => s.moving(id))).toEqual(ids.map(() => ALL));
  });

  it('do not change places in every frame when the eye sways between two', () => {
    const { s, ids, eye } = row(8, { full: 3 });
    run(s, 1);
    let turns = 0, was = ids.map((id) => s.moving(id)).join();
    for (let i = 0; i < 240; i++) {
      eye.x = 0.3 * Math.sin(i * 0.4);
      s.update(CLOTH_STEP);
      const now = ids.map((id) => s.moving(id)).join();
      if (now !== was) turns++;
      was = now;
    }
    expect(turns).toBeLessThanOrEqual(1);
  });

  it('go from many points to few and back without a jump, held where they were', () => {
    const s = new ClothSim({ columns: 24, rows: 16 }), id = s.add(FLAG), a = new Float32Array(ALL * 3), b = new Float32Array(ALL * 3);
    let close = 2;
    s.seen = () => close;
    s.setWind(7, 2);
    run(s, 3);
    for (const next of [0.6, 2]) {
      s.drawn(id, a);
      close = next;
      s.update(CLOTH_STEP);
      s.drawn(id, b);
      let far = 0;
      for (let k = 0; k < ALL * 3; k += 3) far = Math.max(far, Math.hypot(a[k] - b[k], a[k + 1] - b[k + 1], a[k + 2] - b[k + 2]));
      // In one step it flies some centimetres anyway.
      expect(far).toBeLessThan(0.15);
      run(s, 2);
      expect(s.moving(id)).toBe(next === 2 ? ALL : 13 * 9);
      s.drawn(id, b);
      for (let j = 0; j < 16; j++) expect(Math.hypot(b[j * 72] - 0.06, b[j * 72 + 1] - (6 - (j / 15) * 1.5), b[j * 72 + 2])).toBeLessThan(1e-3);
    }
  });

  it('with few points stand as they do with all, and are as long', () => {
    const middle = (close: number): number[] => {
      const s = new ClothSim({ columns: 24, rows: 16 }), id = s.add(FLAG), p = new Float32Array(ALL * 3), sum = [0, 0, 0];
      s.seen = () => close;
      s.setWind(6, 0);
      run(s, 2);
      for (let i = 0; i < 240; i++) { s.update(CLOTH_STEP); s.drawn(id, p); for (let k = 0; k < p.length; k++) sum[k % 3] += p[k] / ALL / 240; }
      return sum;
    }, all = middle(2), few = middle(0.9);
    for (let r = 0; r < 3; r++) expect(Math.abs(all[r] - few[r])).toBeLessThan(0.12);
  });

  it('are saved and let go of with few points too, and a finger gives one all of them', () => {
    const make = (): [ClothSim, number] => { const s = new ClothSim({ columns: 24, rows: 16 }), id = s.add(FLAG); s.seen = () => 0.5; s.setWind(6, 1); return [s, id]; }, [a, id] = make(), [b] = make();
    run(a, 2);
    b.restore(JSON.parse(JSON.stringify(a.save())));
    run(a, 1); run(b, 1);
    const p = new Float64Array(ALL * 3), q = new Float64Array(ALL * 3);
    a.drawn(id, p); b.drawn(id, q);
    expect(Array.from(q)).toEqual(Array.from(p));
    const hit = a.pick({ x: p[600], y: p[601], z: 5 }, { x: 0, y: 0, z: -1 })!;
    expect(hit.point).toBeLessThan(ALL);
    a.hold(id, hit.point, 1, 5, 1);
    expect(a.moving(id)).toBe(ALL);
    b.loose(id);
    run(b, 2);
    b.drawn(id, q);
    expect(q[1]).toBeLessThan(3);
  });
});

describe('the same steps', () => {
  const world = (options: ClothSimOptions = {}): [ClothSim, number] => { const s = new ClothSim(options), id = s.add(FLAG); s.add(SHEET); s.addBody({ kind: 'post', from: [0, 0, 0], to: [0, 6.3, 0], radius: 0.04 }); s.setWind(7, 3); return [s, id]; };

  it('give the same numbers, also from a save in the middle', () => {
    const [a] = world(), [b] = world(), [c] = world();
    run(a, 5); run(b, 5);
    expect(Array.from(b.now)).toEqual(Array.from(a.now));
    c.restore(JSON.parse(JSON.stringify(a.save())));
    run(a, 3); run(c, 3);
    expect(Array.from(c.now)).toEqual(Array.from(a.now));
  });

  it('do not depend on how a second is cut into frames', () => {
    const [a] = world(), [b] = world();
    for (let i = 0; i < 120; i++) a.update(1 / 60);
    for (let i = 0; i < 60; i++) b.update(1 / 30);
    expect(Array.from(b.now)).toEqual(Array.from(a.now));
  });

  it('refuse a save of other cloths, and what is no number', () => {
    const [a, id] = world(), other = new ClothSim();
    other.add(FLAG);
    expect(() => other.restore(a.save())).toThrow(/other cloths/);
    expect(() => a.update(NaN)).toThrow(/time step/);
    expect(() => a.setWind(NaN, 0)).toThrow(/wind/);
    expect(() => a.hold(id, 5, NaN, 0, 0)).toThrow(/hand/);
    expect(() => a.hold(id, 5000, 0, 0, 0)).toThrow(/point/);
    expect(() => a.add({ ...FLAG, weight: 0 })).toThrow(/weight/);
    expect(() => a.add({ ...FLAG, size: [0, 1] })).toThrow(/size/);
    expect(() => a.add({ ...FLAG, place: () => [NaN, 0, 0] })).toThrow(/place/);
    expect(() => a.info(7)).toThrow(/no cloth 7/);
  });

  it('stay whole after a long frame and in a storm that never was', () => {
    const [a, id] = world({ ground: () => 0 });
    a.update(3);
    a.setWind(90, -60, 20);
    run(a, 5);
    for (const p of all(a, id)) for (const c of p) expect(Math.abs(c)).toBeLessThan(10);
  });
});

describe('the picture', () => {
  it('is one draw for all of them, follows those that come and go, and ends where they are held', () => {
    const s = new ClothSim(), a = s.add(FLAG), view = new ClothView(s), eye = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
    eye.position.set(1, 5, 12);
    view.dress(a, { colours: [0xff0000, 0x00ff00], pattern: 'bands', count: 7 });
    s.setWind(5, 0);
    const frame = (): void => { s.update(CLOTH_STEP); view.update(CLOTH_STEP, eye); };
    frame();
    expect([view.mesh.count, view.mesh.visible]).toEqual([1, true]);
    const b = s.add(SHEET);
    frame();
    expect(view.mesh.count).toBe(2);
    s.remove(a);
    frame();
    expect(view.mesh.count).toBe(1);
    // A new one in the old one's place looks like itself.
    expect(s.add({ ...SHEET, place: (u, v) => [u, 9 - v, 0] })).toBe(a);
    frame();
    const row = tableOf(view).image.data as Float32Array;
    expect(row[3]).toBe(0);
    expect([row[24], row[25]]).toEqual([0, 9]);
    s.remove(a);
    s.remove(b);
    frame();
    expect(view.mesh.visible).toBe(false);
    view.dispose();
  });

  it('is sent again whole after a lost device', () => {
    const w = new Waving(false), view = new ClothView(w.cloths), eye = new THREE.PerspectiveCamera(50, 1.5, 0.1, 500);
    eye.position.set(0, 5, 20);
    run(w, 1);
    view.update(CLOTH_STEP, eye);
    // All there is on the graphics chip is this table and the fixed net: both are kept here, and three sends them anew.
    const data = tableOf(view).image.data as Float32Array;
    expect(data.length).toBe(6 * (6 + 96) * 4);
    expect(data.some((v) => !Number.isFinite(v))).toBe(false);
    expect(view.mesh.geometry.getAttribute('position').array.length).toBeGreaterThan(0);
    view.dispose();
  });
});

describe('parked tarpaulin always comes to rest', () => {
  it('sleeps after braking in still air for the k=108 and k=129 Waving sequences', () => {
    for (const k of [108, 129]) {
      const w = new Waving(false);
      w.wind = 7;
      w.cloths.settle(3);
      run(w, 0.5 + 0.137 * k);
      w.pass();
      run(w, 0.6 + 0.11 * (k % 7));
      w.driving = false;
      run(w, 0.3 + 0.09 * (k % 5));
      w.driving = true;
      run(w, 1.9);
      const flag = w.flags[0], pt = w.cloths.columns * 3 - 1;
      for (let i = 0; i < 60; i++) { w.cloths.hold(flag, pt, -9, 6, 0); w.update(CLOTH_STEP); }
      w.cloths.letGo(flag);
      w.wind = 0;
      w.driving = false;
      run(w, 15);
      expect(w.cloths.asleep(w.tarp)).toBe(true);
    }
  });

  it('sleeps in still air across 300 varied tarpaulin starts', () => {
    const [cx, cy] = CARGO.at, [long, high, wide] = CARGO.size, rail = 1.02, top = cy + high / 2 + 0.03, side = wide / 2 + 0.05;
    const over = [[-side - 0.04, rail], [-side, top], [side, top], [side + 0.04, rail]] as const;
    const segs = over.slice(1).map((q, i) => Math.hypot(q[0] - over[i][0], q[1] - over[i][1]));
    const whole = segs.reduce((a, b) => a + b, 0);
    const along = (t: number): [number, number] => {
      let left = t * whole, i = 0;
      while (i < segs.length - 1 && left > segs[i]) left -= segs[i++];
      const s = left / segs[i];
      return [over[i][0] + (over[i + 1][0] - over[i][0]) * s, over[i][1] + (over[i + 1][1] - over[i][1]) * s];
    };
    const truck = { position: { x: 0, y: 1.2, z: -7.4 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
    const turn = new THREE.Euler();
    const awake: number[] = [];
    for (let k = 0; k < 300; k++) {
      const s = new ClothSim({ capacity: 1, columns: 12, rows: 8, ground: () => 1.2 });
      s.addBody({ kind: 'box', on: truck, at: CARGO.at, size: CARGO.size });
      s.addBody({ kind: 'box', on: truck, at: CAB.at, size: CAB.size });
      const tarp = s.add({
        kind: 'tarp', on: truck, size: [long + 0.3, whole * 1.003],
        place: (u, v) => { const [z, y] = along(v); return [cx + (u - 0.5) * (long + 0.3), y, z]; },
        pins: (u, v) => (v === 0 || v === 1) && [1, 4, 7, 10].some((p) => Math.abs(u - p / 11) <= 0.5 / 11 - 1e-9 || Math.abs(u - p / 11) < 1e-9),
      });
      // Kick with varied wind gusts + truck rocking/braking phases, then park in still air.
      s.setWind(6 + (k % 5) * 1.2, -2.5 + (k % 7) * 0.8);
      const q = new THREE.Quaternion();
      run(s, 0.35 + (k % 11) * 0.08, (t) => {
        const px = -12 + t * 9;
        truck.position.x = px;
        truck.position.y = 1.2 + 0.012 * Math.sin(px * 2.1 + k * 0.37);
        q.setFromEuler(turn.set(0.008 * Math.sin(px * 1.3 + k * 0.21), 0, 0.006 * Math.sin(px * 1.9 + k * 0.17)));
        truck.quaternion.x = q.x; truck.quaternion.y = q.y; truck.quaternion.z = q.z; truck.quaternion.w = q.w;
      });
      s.setWind(0, 0);
      run(s, 15);
      if (!s.asleep(tarp)) awake.push(k);
    }
    expect(awake).toEqual([]);
  }, 60000);
});
