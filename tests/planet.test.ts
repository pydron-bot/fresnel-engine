import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { airTables } from '../src/experimental/planet/air';
import { peopleAt, townNear } from '../src/experimental/planet/cities';
import { direction, EYE, FAR_OUT, hourFor, latitude, localHour, longitude, PlanetJourney, sunAt, tangent } from '../src/experimental/planet/journey';
import { berg, boughPicture, boulder, spruce, SPRUCE, tuft } from '../src/experimental/planet/growth';
import { planetFor } from '../src/experimental/planet/planet';
import { FIRST_LEVEL, LAST_LEVEL, sideOf, squareAt, SquarePicker, type Eye } from '../src/experimental/planet/quadtree';
import { baseOf } from '../src/experimental/planet/tiles';
import { FREQUENCY, heightAt, landAt, latticeBases, LATTICES, newPlace, PLANET_RADIUS, smooth } from '../src/experimental/planet/shape';

const spots = Array.from({ length: 60 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 60, a = i * 2.39996, r = Math.sqrt(1 - y * y);
  return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
});

describe('the land', () => {
  it('is the same each time, and nowhere out of bounds', () => {
    for (const p of spots) {
      const h = heightAt(p.x, p.y, p.z);
      expect(heightAt(p.x, p.y, p.z)).toBe(h);
      expect(h).toBeGreaterThan(-9000);
      expect(h).toBeLessThan(9000);
    }
    const land = spots.filter((p) => heightAt(p.x, p.y, p.z, 5000) > 0).length / spots.length;
    expect(land).toBeGreaterThan(0.2);
    expect(land).toBeLessThan(0.7);
  });

  it('has the slope that its heights have', () => {
    const at = newPlace(), step = 0.5 / PLANET_RADIUS;
    let tried = 0;
    for (const p of spots) {
      // Finer than 40 m left out: the difference over a metre is then the slope.
      landAt(p.x, p.y, p.z, 40, at);
      if (Math.abs(at.height) < 20) continue;
      const along = tangent(p, 40), q = p.clone().addScaledVector(along, step).normalize(), o = p.clone().addScaledVector(along, -step).normalize();
      const seen = heightAt(q.x, q.y, q.z, 40) - heightAt(o.x, o.y, o.z, 40), said = at.slope[0] * along.x + at.slope[1] * along.y + at.slope[2] * along.z;
      expect(Math.abs(seen - said)).toBeLessThan(0.02 + Math.abs(said) * 0.12);
      tried++;
    }
    expect(tried).toBeGreaterThan(40);
  });

  it('changes softly as finer relief comes in', () => {
    for (const p of spots.slice(0, 20)) {
      for (let f = 4; f < 4000; f *= 1.6) expect(Math.abs(heightAt(p.x, p.y, p.z, f) - heightAt(p.x, p.y, p.z, f * 1.01))).toBeLessThan(0.2 + f * 0.03);
    }
  });

  it('splits a place for the shader without losing millimetres', () => {
    const cells = new Float32Array(LATTICES * 4), parts = new Float32Array(LATTICES * 4), next = new Float32Array(LATTICES * 4), nextParts = new Float32Array(LATTICES * 4);
    const x = 0.61 * PLANET_RADIUS, y = -0.45 * PLANET_RADIUS, z = 0.65 * PLANET_RADIUS;
    latticeBases(x, y, z, cells, parts);
    latticeBases(x + 0.004, y, z, next, nextParts);
    for (let i = 0; i < LATTICES; i++) {
      const moved = next[i * 4] - cells[i * 4] + nextParts[i * 4] - parts[i * 4];
      expect(Math.abs(moved / FREQUENCY[i * 3] - 0.004)).toBeLessThan(1e-3 + 1.5e-7 / FREQUENCY[i * 3]);
      expect(parts[i * 4]).toBeGreaterThanOrEqual(0);
      expect(parts[i * 4]).toBeLessThanOrEqual(1);
    }
  });
});

describe('the squares', () => {
  const looking = (picker: SquarePicker, eye: Eye): void => {
    // All round: planes that everything lies inside of.
    picker.planes.fill(0);
    picker.pick(eye, 1);
  };
  const beach = direction(16.9392, 148.2157);

  it('meet their neighbours at most one level apart, and only where both have slid together', () => {
    for (const altitude of [1.7, 300, 12_000, 400_000, 20_000_000]) {
      const picker = new SquarePicker(4.8, 5000), eye: Eye = { x: beach.x, y: beach.y, z: beach.z, altitude, ground: 0 };
      looking(picker, eye);
      expect(picker.count).toBeGreaterThan(10);
      const picked = new Set(picker.picked.slice(0, picker.count));
      const R = PLANET_RADIUS, away = (p: THREE.Vector3): number => Math.hypot(p.x * R - eye.x * (R + altitude), p.y * R - eye.y * (R + altitude), p.z * R - eye.z * (R + altitude));
      for (const s of picked) {
        for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          // Just over the middle of a side.
          const t = squareUv(s.face, s.u + i * s.half * 1.001, s.v + j * s.half * 1.001);
          if (!t) continue;
          let other = squareAt(picker.roots, t.x, t.y, t.z, s.level);
          while (!picked.has(other) && other.parent) other = other.parent;
          if (!picked.has(other)) continue;
          expect(s.level - other.level).toBeLessThanOrEqual(1);
          // A wider neighbour: this side has to have slid into its shape, all of it, and the neighbour must not have begun to.
          if (other.level === s.level - 1) {
            expect(away(t)).toBeGreaterThan(picker.range(s.level) * 0.98);
            expect(away(t)).toBeLessThan(picker.range(other.level) * 0.8);
          }
        }
      }
    }
  });

  it('are few enough from everywhere on the way up', () => {
    const picker = new SquarePicker(4.8, 5000);
    for (let h = 2; h < 2e7; h *= 2.2) {
      looking(picker, { x: beach.x, y: beach.y, z: beach.z, altitude: h, ground: 0 });
      expect(picker.count).toBeLessThan(1800);
      for (let i = 0; i < picker.count; i++) expect(picker.picked[i].level).toBeGreaterThanOrEqual(FIRST_LEVEL);
    }
  });

  it('are halved from level to level', () => {
    expect(sideOf(4) / sideOf(5)).toBeCloseTo(2, 12);
    const p = squareAt(new SquarePicker(6, 10).roots, 0.3, 0.8, -0.52, 9);
    expect(p.level).toBe(9);
    expect(Math.acos(new THREE.Vector3(0.3, 0.8, -0.52).normalize().dot(new THREE.Vector3(p.x, p.y, p.z)))).toBeLessThan(p.half * 1.5);
  });

  it('keep high ground smooth in a picture of half floats', () => {
    const { toHalfFloat, fromHalfFloat } = THREE.DataUtils, roots = new SquarePicker(6, 10).roots;
    let raised = 0;
    // By the sea, in the desert at 560 m, on meadows at 2,510 and 3,040 m, and anywhere.
    for (const p of [beach, direction(30.621, -49.32), direction(21.94399, 133.17373), direction(-3.75786, -135.80209), ...spots]) {
      for (let level = 5; level <= LAST_LEVEL; level++) {
        const s = squareAt(roots, p.x, p.y, p.z, level), base = baseOf(s);
        if (base) raised++;
        for (const i of [-1, -0.5, 0, 0.5, 1]) {
          const q = squareUv(s.face, s.u + i * s.half * 0.99, s.v + i * i * s.half * 0.99), h = q ? heightAt(q.x, q.y, q.z) : 0;
          // The sea's floor is not seen as a shape.
          if (h < 0) continue;
          // A square is no nearer than about its own side, but for the finest: there it is centimetres.
          expect(Math.abs(fromHalfFloat(toHalfFloat(h - base)) + base - h)).toBeLessThan(sideOf(level) * 0.0012);
          // Where the shore is in it, heights count from the sea.
          if (h < 3 && level > 8) expect(base).toBeLessThan(sideOf(level));
        }
      }
    }
    expect(raised).toBeGreaterThan(100);
  });

  it('let go of what has not been seen for long', () => {
    const picker = new SquarePicker(4.8, 5000), eye: Eye = { x: beach.x, y: beach.y, z: beach.z, altitude: 2, ground: 0 };
    looking(picker, eye);
    let gone = 0;
    picker.prune(100, () => gone++);
    expect(gone).toBeGreaterThan(100);
    expect(picker.roots.every((r) => r.children === null)).toBe(true);
  });
});

/** A direction from a place on a face, or null over its edge. */
function squareUv(face: number, u: number, v: number): THREE.Vector3 | null {
  if (Math.abs(u) > Math.PI / 4 || Math.abs(v) > Math.PI / 4) return null;
  const axes = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]][face];
  const [f, a, b] = axes, p = Math.tan(u), q = Math.tan(v);
  return new THREE.Vector3(f[0] + a[0] * p + b[0] * q, f[1] + a[1] * p + b[1] * q, f[2] + a[2] * p + b[2] * q).normalize();
}

describe('the way up and down', () => {
  it('starts at eye height, ends far out, and each step multiplies', () => {
    const j = new PlanetJourney();
    j.stand({ lat: 16.9392, lon: 148.2157, heading: 90 });
    expect(j.height).toBeCloseTo(EYE, 9);
    expect(j.altitude - j.ground).toBeCloseTo(EYE, 6);
    expect(j.heightOf(1)).toBeCloseTo(FAR_OUT, 3);
    expect(j.heightOf(0.4) / j.heightOf(0.3)).toBeCloseTo(j.heightOf(0.8) / j.heightOf(0.7), 6);
    expect(j.climbTo(j.heightOf(0.37))).toBeCloseTo(0.37, 9);
  });

  it('dives to where it was sent, without a jump', () => {
    const j = new PlanetJourney(), was = new THREE.Vector3();
    j.stand({ lat: 10, lon: 20, heading: 0 }, 1);
    j.goTo({ lat: -40, lon: 95, heading: 200 }, 8);
    was.copy(j.place);
    let climb = j.climb, steps = 0;
    while (j.diving && steps++ < 2000) {
      j.update(1 / 60);
      expect(was.angleTo(j.place)).toBeLessThan(0.03);
      expect(Math.abs(j.climb - climb)).toBeLessThan(0.012);
      expect(Math.abs(j.place.length() - 1)).toBeLessThan(1e-9);
      expect(Math.abs(j.along.dot(j.place))).toBeLessThan(1e-6);
      was.copy(j.place);
      climb = j.climb;
    }
    expect(latitude(j.place)).toBeCloseTo(-40, 6);
    expect(longitude(j.place)).toBeCloseTo(95, 6);
    expect(j.climb).toBeCloseTo(0, 6);
    expect(j.along.dot(tangent(j.place, 200))).toBeGreaterThan(0.999);
  });

  it('is over the place it goes to before it is low', () => {
    const j = new PlanetJourney(), to = new THREE.Vector3(), places = [[17, -6.7, 0], [-5, -150.8, 120], [-61.2, 142.4, 3], [17.5, -6.2, 0], [80.8, -47.6, 6]];
    for (const [lat, lon, up] of places) {
      for (const from of places) {
        if (from[0] === lat) continue;
        for (const climb of [0, 0.4, 1]) {
          j.stand({ lat: from[0], lon: from[1], heading: 0 }, climb);
          to.copy(direction(lat, lon));
          j.goTo({ lat, lon, heading: 30, up }, 9);
          const angle = j.place.angleTo(to);
          while (j.diving) {
            j.update(1 / 60);
            const left = j.place.angleTo(to), way = Math.min(left, angle - left) * PLANET_RADIUS;
            expect(way).toBeLessThan(8 * Math.max(j.height, 60) + 5);
          }
        }
      }
    }
  });
  it('goes up first when the place is far and one stands on the ground', () => {
    const j = new PlanetJourney();
    j.stand({ lat: 0, lon: 0, heading: 0 });
    j.goTo({ lat: 0, lon: 90, heading: 0, up: 100 }, 6);
    let top = 0;
    for (let i = 0; i < 2000 && j.diving; i++) {
      j.update(1 / 30);
      top = Math.max(top, j.height);
    }
    expect(top).toBeGreaterThan(1_000_000);
    expect(j.height).toBeCloseTo(100, 3);
  });

  it('knows the hour at a place', () => {
    expect(localHour(hourFor(17.5, 148), 148)).toBeCloseTo(17.5, 9);
    // At noon the sun is over that meridian, at six it is on the horizon.
    const p = direction(0, 60), sun = new THREE.Vector3();
    expect(sunAt(hourFor(12, 60), 0, sun).dot(p)).toBeCloseTo(1, 9);
    expect(sunAt(hourFor(18, 60), 0, sun).dot(p)).toBeCloseTo(0, 9);
    expect(sun.dot(tangent(p, 270))).toBeCloseTo(1, 9);
  });
});

describe('the air', () => {
  it('is white at noon, orange at sunset, dark at night', () => {
    const work = airTables();
    let r = work.next();
    while (!r.done) r = work.next();
    const t = r.value, c = new Float64Array(3), s = new Float64Array(3);
    t.sun(0, 1, c);
    expect(c[2]).toBeGreaterThan(0.6);
    expect(c[0]).toBeLessThan(1);
    t.sun(0, Math.sin((3 * Math.PI) / 180), c);
    expect(c[0]).toBeGreaterThan(c[2] * 4);
    t.sun(0, -0.05, c);
    expect(c[0] + c[1] + c[2]).toBeLessThan(1e-3);
    t.sky(1, s);
    expect(s[2]).toBeGreaterThan(s[0]);
    const noon = s[1];
    t.sky(-0.3, s);
    expect(s[1]).toBeLessThan(noon * 0.01);
  });
});

describe('the towns', () => {
  it('lie where the pattern has them, and nobody lives in the sea or on ice', () => {
    let found = 0;
    for (const p of spots) {
      const t = townNear(p.x, p.y, p.z, 'cities');
      if (!t) continue;
      found++;
      expect(Math.hypot(t.x, t.y, t.z)).toBeCloseTo(1, 9);
      expect(t.radius).toBeGreaterThanOrEqual(7000);
      expect(t.radius).toBeLessThanOrEqual(26000);
      // From its own middle it is the nearest.
      expect(townNear(t.x, t.y, t.z, 'cities')!.x).toBeCloseTo(t.x, 7);
      const land = landAt(p.x, p.y, p.z);
      if (land.height < 0 || land.warmth < 0) expect(peopleAt(land)).toBe(0);
    }
    expect(found).toBeGreaterThan(20);
  });
});

describe('what grows', () => {
  const all = { near: spruce(0), middle: spruce(1), far: spruce(2), stone: boulder(0.8, 2), ice: berg(6), grass: tuft(40, 5) };

  it('is made of whole numbers of triangles and unit normals, and little of it far off', () => {
    for (const g of Object.values(all)) {
      const at = g.attributes.position.array, out = g.attributes.normal.array, n = g.attributes.position.count;
      expect(at.every(Number.isFinite)).toBe(true);
      expect(g.index!.count % 3).toBe(0);
      expect(Math.max(...g.index!.array)).toBeLessThan(n);
      for (let i = 0; i < n; i++) expect(Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2])).toBeCloseTo(1, 4);
      for (const name of ['uv', 'color', 'aFoliage']) expect(g.attributes[name].count).toBe(n);
    }
    const count = (g: THREE.BufferGeometry): number => g.index!.count / 3;
    expect(count(all.near)).toBeLessThan(1300);
    expect(count(all.middle)).toBeLessThan(260);
    expect(count(all.far)).toBeLessThan(50);
    all.near.computeBoundingBox();
    all.far.computeBoundingBox();
    // The same tree from near and far.
    expect(Math.abs(all.near.boundingBox!.max.y - SPRUCE)).toBeLessThan(1);
    expect(Math.abs(all.far.boundingBox!.max.y - SPRUCE)).toBeLessThan(1);
    expect(Math.abs(all.near.boundingBox!.max.x - all.far.boundingBox!.max.x)).toBeLessThan(1);
  });

  it('wears a bough with needles and gaps between them', () => {
    const steps = boughPicture(128);
    let r = steps.next();
    while (!r.done) r = steps.next();
    const data = r.value.image.data as Uint8Array;
    let full = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 97) full++;
    expect(full / (128 * 128)).toBeGreaterThan(0.15);
    expect(full / (128 * 128)).toBeLessThan(0.7);
  });
});

describe('the budgets', () => {
  it('hold every picture a view can ask for, on every tier', () => {
    const camera = new THREE.PerspectiveCamera(54, 1, 0.05, 1000), m = new THREE.Matrix4(), t = new THREE.Matrix4(), j = new PlanetJourney();
    for (const [tier, aspects] of [['phone', [0.46, 2.17]], ['high', [1.6, 2.4]], ['ultra', [2.4]]] as const) {
      const b = planetFor(tier), picker = new SquarePicker(4.8, 5000);
      for (const aspect of aspects) {
        for (const [lat, lon, heading] of [[44.71, -138.55, 235], [30.62, -49.32, 250], [16.99, -6.72, 98]]) {
          for (const height of [2, 60, 2000, 60_000, 2e7]) {
            j.stand({ lat, lon, heading }, j.climbTo(height));
            j.aim(camera);
            camera.aspect = aspect;
            // The page's lens on a screen held level.
            camera.fov = aspect > 2 ? 43 : 54;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            const e = m.multiplyMatrices(camera.projectionMatrix, t.copy(camera.matrixWorld).invert()).elements;
            for (let i = 0; i < 4; i++) {
              const row = i >> 1, s = i & 1 ? 1 : -1, x = e[3] + s * e[row], y = e[7] + s * e[4 + row], z = e[11] + s * e[8 + row], l = 1 / Math.hypot(x, y, z);
              picker.planes.set([x * l, y * l, z * l, 0], i * 4);
            }
            picker.spread = 4.8 + (b.spread - 4.8) * smooth(200, 8000, height);
            // The heights of new squares are looked up a few a frame: until then a few more are drawn than need be.
            for (let i = 0; i < 40; i++) picker.pick({ x: j.place.x, y: j.place.y, z: j.place.z, altitude: j.altitude, ground: j.ground }, 1);
            const shown = picker.picked.slice(0, picker.count);
            expect(picker.count).toBeLessThanOrEqual(b.squares);
            // Each wears its own picture, and slides over into that of the square round it.
            expect(new Set([...shown, ...shown.map((s) => s.parent!)]).size).toBeLessThan(b.across ** 2);
          }
        }
      }
    }
  });
});
