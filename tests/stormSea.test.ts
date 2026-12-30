import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { TerrainSystem, WeatherSystem } from 'fresnel-engine';
import { offlineApp } from 'fresnel-engine/vite';
import { BuoyantHull, LIFEBOAT_HULL } from 'fresnel-engine/vehicles';
import { CloudSheet, cloudSheetTexture, FoamField, ringGrid, seaDamping, StormSea } from 'fresnel-engine/webgpu';
import { DEFAULTS, PRESETS } from '../src/webgpu/core/features';
import { hash2, tileFbm, tileFbmGrid } from '../src/webgpu/core/tex';
import { CHAIN_KEYS } from '../src/webgpu/post/post';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const DT = 1 / 60;
const flat = { heightAt: () => 0 };

function heights(sea: StormSea, x = 0, z = 0): { max: number; min: number } {
  let max = -Infinity, min = Infinity;
  for (let t = 0; t < 120; t += 0.25) {
    const h = sea.sample(x, z, undefined, t).height;
    max = Math.max(max, h);
    min = Math.min(min, h);
  }
  return { max, min };
}

describe('StormSea', () => {
  it('builds from a calm evening to a full storm, and a rogue swell on top', () => {
    const sea = new StormSea();
    const calm = heights(sea);
    sea.state = 1;
    const storm = heights(sea);
    sea.swell = 2;
    const rogue = heights(sea);
    expect(calm.max).toBeLessThan(0.6);
    expect(storm.max).toBeGreaterThan(calm.max * 3);
    expect(rogue.max).toBeGreaterThan(storm.max + 0.5);
  });

  it('is flat in the shallows and behind a breakwater, and full height outside', () => {
    const sea = new StormSea({ depthAt: (x) => (x < 0 ? 0 : 20), shelterAt: (_x, z) => (z > 100 ? 0 : 1), coastSize: 800 });
    sea.state = 1;
    expect(heights(sea, -100, 0).max).toBeCloseTo(0, 5);
    expect(heights(sea, 100, 200).max).toBeCloseTo(0, 5);
    expect(heights(sea, 100, 0).max).toBeGreaterThan(1);
    // Beyond the coast map it is open sea.
    expect(heights(sea, 2000, 0).max).toBeGreaterThan(1);
  });

  it('says how much of the swell shallow and sheltered water leave', () => {
    expect(seaDamping({ depth: 0, shelter: 1 })).toBe(0);
    expect(seaDamping({ depth: 24, shelter: 1 })).toBe(1);
    expect(seaDamping({ depth: 24, shelter: 0.4 })).toBeCloseTo(0.4);
    const half = seaDamping({ depth: 3, shelter: 1 });
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(seaDamping({ depth: 5, shelter: 1 }));
  });

  it('gives a normal that matches the surface it reports', () => {
    const sea = new StormSea();
    sea.state = 0.8;
    const e = 0.05;
    for (let i = 0; i < 40; i++) {
      const x = i * 7.3 - 90, z = i * -4.1 + 40, t = i * 1.7;
      const s = sea.sample(x, z, { height: 0, normal: new THREE.Vector3(), foam: 0 }, t);
      const dx = (sea.heightAt(x + e, z, t) - sea.heightAt(x - e, z, t)) / (2 * e);
      const dz = (sea.heightAt(x, z + e, t) - sea.heightAt(x, z - e, t)) / (2 * e);
      expect(Math.abs(-s.normal.x / s.normal.y - dx)).toBeLessThan(0.05);
      expect(Math.abs(-s.normal.z / s.normal.y - dz)).toBeLessThan(0.05);
    }
  });

  it('compiles for both renderers, with every option on and off', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    for (const backend of ['wgsl', 'glsl'] as const) {
      for (const full of [true, false]) {
        const mesh = new StormSea().createMesh({ around: 32, rings: 8, detail: full, lamps: full ? 6 : 0, foam: full ? new FoamField({ resolution: 16 }) : null });
        const { vertex, fragment } = compileNodeMaterial(mesh, scene, camera, backend);
        expect(vertex).toContain('vSeaOffset');
        expect(fragment.length).toBeGreaterThan(2000);
      }
    }
  });

  it('writes one shader for the seas of two towns, and another for one built differently', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const plain = (code: string) => code.replace(/\b(NodeBuffer_|buffer)\d+/g, '$1');
    for (const backend of ['wgsl', 'glsl'] as const) {
      const code = (o: ConstructorParameters<typeof StormSea>[0]) => {
        const { vertex, fragment } = compileNodeMaterial(new StormSea({ coastResolution: 16, ...o }).createMesh({ around: 32, rings: 8, detail: false, lamps: 0 }), scene, camera, backend);
        return plain(vertex + fragment);
      };
      const harbour = code({ coastSize: 1088, surfScale: 0.78 });
      expect(code({ coastSize: 1600, surfScale: 0.62 }), backend).toBe(harbour);
      expect(code({ coastSize: 1088, surfScale: 0.78, softShore: true }), backend).not.toBe(harbour);
    }
  });

  it('draws every piece of water a camera sees, and leaves out much of what it does not', () => {
    const around = 48, sea = new StormSea(), mesh = sea.createMesh({ radius: 300, around, rings: 20, detail: false, lamps: 0 });
    sea.state = 0.2;
    const g = mesh.geometry, p = g.attributes.position, idx = g.index!, all = idx.count / 2, v = new THREE.Vector3();
    const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 1000);
    const draw = (x: number, y: number, z: number, tx: number, ty: number, tz: number) => {
      camera.position.set(x, y, z);
      camera.lookAt(tx, ty, tz);
      camera.updateMatrixWorld();
      sea.update(0.1, camera.position);
      mesh.updateMatrixWorld();
      mesh.onBeforeRender(null as never, null as never, camera, g, mesh.material as THREE.Material, null as never);
      const { start, count } = g.drawRange, drawn = new Set<number>();
      expect(start + count).toBeLessThanOrEqual(idx.count);
      for (let i = start; i < start + count; i++) drawn.add(idx.getX(i));
      for (let i = 1; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).project(camera);
        if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1) expect(drawn.has(i)).toBe(true);
      }
      return count / all;
    };
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      expect(draw(40, 6, -30, 40 + Math.cos(a) * 20, 3, -30 + Math.sin(a) * 20)).toBeLessThan(0.6);
    }
    // Straight down, and at the surface of a storm, all of it.
    expect(draw(0, 40, 0, 0.001, 0, 0)).toBe(1);
    sea.state = 1;
    expect(draw(0, 2, 0, 20, 1, 0)).toBe(1);
  });

  it('covers the disc to its radius with upward faces', () => {
    const g = ringGrid(100, 24, 10);
    const p = g.attributes.position, idx = g.index!;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let area = 0;
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(p, idx.getX(i));
      b.fromBufferAttribute(p, idx.getX(i + 1)).sub(a);
      c.fromBufferAttribute(p, idx.getX(i + 2)).sub(a);
      const y = b.cross(c).y / 2;
      expect(y).toBeGreaterThan(0);
      area += y;
    }
    expect(area).toBeGreaterThan(Math.PI * 100 * 100 * 0.97);
    expect(area).toBeLessThan(Math.PI * 100 * 100);
  });
});

describe('FoamField', () => {
  const run = (field: FoamField, speed: number, seconds: number): number => {
    let z = 0;
    for (let t = 0; t < seconds; t += DT) {
      z += speed * DT;
      field.wake({ x: 0, z, yaw: 0, speed, length: 9, beam: 3 }, DT);
      field.update(DT, 0, z);
    }
    return z;
  };

  it('draws wash astern and arms that spread, and nothing ahead', () => {
    const field = new FoamField({ span: 160, resolution: 128 });
    const z = run(field, 14, 6);
    expect(field.at(0, z - 8)).toBeGreaterThan(0.4);
    expect(field.at(0, z + 15)).toBe(0);
    const width = (behind: number): number => {
      let w = 0;
      for (let x = 0; x < 40; x += 0.6) if (field.at(x, z - behind) > 0.06) w = x;
      return w;
    };
    expect(width(30)).toBeGreaterThan(width(6) + 1.5);
  });

  it('fades to nothing, then stops uploading', () => {
    const field = new FoamField({ span: 80, resolution: 64, life: 2 });
    run(field, 10, 3);
    for (let i = 0; i < 60 * 25; i++) field.update(DT, 0, 30);
    const { version } = field.texture;
    for (let i = 0; i < 60; i++) field.update(DT, 0, 30);
    expect(field.at(0, 25)).toBeLessThan(0.01);
    expect(field.texture.version).toBe(version);
  });

  it('leaves no foam from the far edge on water the square moves over', () => {
    const field = new FoamField({ span: 64, resolution: 64 });
    field.splash(-25, 0, 4, 1);
    for (let i = 0; i < 20; i++) field.update(DT * 2, 0, 0);
    expect(field.at(-25, 0)).toBeGreaterThan(0.3);
    field.update(DT * 2, 20, 0);
    // x = 39 is stored in the same cells x = −25 used.
    expect(field.at(39, 0)).toBe(0);
  });
});

describe('BuoyantHull', () => {
  const settle = (hull: BuoyantHull, seconds: number, throttle = 0, steer = 0, water = flat, boost = false): void => {
    for (let t = 0; t < seconds; t += DT) hull.update(DT, { throttle, steer, boost }, water);
  };

  it('drifts with a gale at rest and still makes way against it', () => {
    const gale = { x: 0, z: -15 };
    const flat = { heightAt: () => 0 };
    const adrift = new BuoyantHull();
    adrift.place(0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 600; i++) adrift.update(1 / 60, { throttle: 0, steer: 0 }, flat, gale);
    expect(adrift.position.z).toBeLessThan(-0.5);
    expect(adrift.position.z).toBeGreaterThan(-12);
    const into = new BuoyantHull();
    into.place(0, 0, 0, 0);
    for (let i = 0; i < 900; i++) into.update(1 / 60, { throttle: 1, steer: 0 }, flat, gale);
    expect(into.speed).toBeGreaterThan(10);
    expect(into.speed).toBeLessThan(into.spec.topSpeed);
  });

  it('floats level at its waterline', () => {
    const hull = new BuoyantHull();
    hull.place(0, 1.5, 0, 0);
    settle(hull, 12);
    expect(Math.abs(hull.position.y)).toBeLessThan(0.12);
    expect(Math.abs(hull.pitch)).toBeLessThan(0.06);
    expect(Math.abs(hull.roll)).toBeLessThan(0.01);
    expect(Math.hypot(hull.velocity.x, hull.velocity.z)).toBeLessThan(0.05);
  });

  it('reaches its rated speeds with the bow up, and coasts to a stop', () => {
    const hull = new BuoyantHull();
    settle(hull, 14, 1);
    expect(hull.speed).toBeGreaterThan(LIFEBOAT_HULL.topSpeed * 0.9);
    expect(hull.speed).toBeLessThan(LIFEBOAT_HULL.topSpeed * 1.05);
    expect(hull.pitch).toBeLessThan(-0.03);
    settle(hull, 14, 1, 0, flat, true);
    expect(hull.speed).toBeGreaterThan(LIFEBOAT_HULL.boostSpeed * 0.88);
    settle(hull, 25);
    expect(Math.abs(hull.speed)).toBeLessThan(0.6);
  });

  it('turns to starboard for positive steer and heels into the turn', () => {
    const hull = new BuoyantHull();
    settle(hull, 6, 1);
    settle(hull, 0.8, 1, 1);
    expect(hull.yaw).toBeLessThan(-0.2); // The bow points along (sin yaw, cos yaw): starboard is −X from there.
    expect(hull.roll).toBeGreaterThan(0.03); // Port side up.
  });

  it('leaves a steep crest at speed, loses the propeller, and slams', () => {
    const hull = new BuoyantHull();
    const waves = { heightAt: (_x: number, z: number) => 2.2 * Math.sin(z * 0.13) };
    let air = 0, slam = 0, dry = false;
    for (let t = 0; t < 40; t += DT) {
      hull.update(DT, { throttle: 1, steer: 0, boost: true }, waves);
      air = Math.max(air, hull.airborne);
      dry ||= !hull.propWet;
      if (hull.slam) slam = Math.max(slam, hull.slam.speed);
      expect(Math.abs(hull.position.y)).toBeLessThan(9);
      expect(Math.abs(hull.pitch)).toBeLessThan(0.75);
    }
    expect(air).toBeGreaterThan(0.15);
    expect(dry).toBe(true);
    expect(slam).toBeGreaterThan(3);
  });

  it('stays upright and stable for ten minutes of storm, at 60 and at 30 steps a second', () => {
    for (const dt of [1 / 60, 1 / 30]) {
      const sea = new StormSea();
      sea.state = 1;
      sea.swell = 1.5;
      const hull = new BuoyantHull();
      for (let t = 0; t < 600; t += dt) {
        sea.time = t;
        hull.update(dt, { throttle: Math.sin(t * 0.2), steer: Math.sin(t * 0.37) }, sea);
        expect(Math.abs(hull.roll)).toBeLessThan(0.84);
        expect(Math.abs(hull.position.y - sea.heightAt(hull.position.x, hull.position.z))).toBeLessThan(5);
      }
    }
  });

  it('is stopped by a contact and reports how hard it hit', () => {
    const hull = new BuoyantHull();
    settle(hull, 5, 1);
    const speed = hull.speed;
    expect(hull.push(0, -1, 0.2)).toBeCloseTo(speed, 1);
    expect(hull.speed).toBeLessThan(0);
    expect(hull.push(0, -1, 0)).toBe(0);
  });
});

describe('TerrainSystem options', () => {
  const heightAt = (x: number): number => (x < 0 ? -20 : 25);

  it('leaves out seabed below the floor, and only that', () => {
    const build = (floor?: number): number => {
      const t = new TerrainSystem(new THREE.Scene(), { size: 64, segments: 32, waterLevel: 0, heightAt, floor });
      const n = t.mesh.geometry.index!.count / 3;
      t.dispose();
      return n;
    };
    expect(build()).toBe(2048);
    expect(build(-6)).toBe(17 * 32 * 2);
  });

  it('takes a palette and a snow line', () => {
    const color = (opts: object): number => {
      const t = new TerrainSystem(new THREE.Scene(), { size: 64, segments: 8, waterLevel: 0, heightAt: () => 25, ...opts });
      const r = t.mesh.geometry.attributes.color.getX(0);
      t.dispose();
      return r;
    };
    const plain = color({ snowLine: null });
    expect(color({})).toBeGreaterThan(plain + 0.2);
    expect(color({ snowLine: null, palette: { grass: 0xff0000, meadow: 0xff0000 } })).toBeGreaterThan(plain + 0.5);
  });
});

describe('looks only Storm Rescue asks for', () => {
  // A game that doesn't ask gets the shader it had, not the new one with a zero in it.
  const fragments = (mesh: THREE.Mesh): string[] => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    return (['wgsl', 'glsl'] as const).map((b) => { const s = compileNodeMaterial(mesh, scene, camera, b); return s.vertex + s.fragment; });
  };

  it('puts waves on the shore only with `swash`', () => {
    const build = (swash?: boolean): TerrainSystem => new TerrainSystem(new THREE.Scene(), { size: 64, segments: 8, heightAt: () => 1, swash });
    const plain = fragments(build().mesh), wet = fragments(build(true).mesh);
    // 5.4 is in nothing but the wave's phase.
    for (const s of plain) expect(s).not.toMatch(/\b5\.4\b/);
    wet.forEach((s, i) => {
      expect(s).toMatch(/\b5\.4\b/);
      expect(s.length).toBeGreaterThan(plain[i].length);
    });
  });

  it('gives each drop its own look only with fine rain, and takes no random numbers for it', () => {
    const made = (rainStyle?: 'classic' | 'fine'): { shader: string[]; mesh: THREE.InstancedMesh; asked: number } => {
      const real = Math.random;
      let asked = 0;
      Math.random = () => { asked++; return 0.5; };
      try {
        const { rainMesh } = new WeatherSystem(new THREE.Scene(), 64, 8, { rainStyle });
        return { shader: fragments(rainMesh), mesh: rainMesh, asked };
      } finally {
        Math.random = real;
      }
    };
    const plain = made(), fine = made('fine');
    expect(plain.mesh.geometry.hasAttribute('aRainVar')).toBe(false);
    for (const s of plain.shader) expect(s).not.toContain('aRainVar');
    for (const s of fine.shader) expect(s).toContain('aRainVar');
    expect(fine.asked).toBe(plain.asked);
    const { array } = fine.mesh.geometry.getAttribute('aRainVar');
    expect(new Set(array).size).toBeGreaterThan(100);
    expect(Math.min(...array)).toBeGreaterThan(0.15);
    expect(Math.max(...array)).toBeLessThan(1.11);
  });

  it('has the horizon mist in the chain only by a setting', () => {
    expect(CHAIN_KEYS).toContain('horizonHaze');
    for (const preset of [DEFAULTS, ...Object.values(PRESETS)]) expect(preset.horizonHaze).toBeFalsy();
  });
});

describe('offlineApp (fresnel-engine/vite)', () => {
  it('stores every built file, and a changed file gets a new cache name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'offline-app-'));
    try {
      mkdirSync(join(dir, 'assets'));
      writeFileSync(join(dir, 'index.html'), 'one');
      writeFileSync(join(dir, 'assets/a.js'), 'x');
      writeFileSync(join(dir, 'assets/a.js.map'), '{}');
      const plugin = offlineApp({ id: 'test', version: '1.2.3', manifest: { name: 'Test' }, exclude: (p) => p.endsWith('.map') });
      const build = (): string => {
        plugin.writeBundle({ dir });
        return readFileSync(join(dir, 'sw.js'), 'utf8');
      };
      const first = build();
      expect(first).toContain('["assets/a.js","index.html"]');
      expect(first).toContain('1.2.3-');
      expect(build()).toBe(first);
      writeFileSync(join(dir, 'index.html'), 'two');
      expect(build()).not.toBe(first);
      const emitted: { fileName: string; source: string }[] = [];
      plugin.generateBundle.call({ emitFile: (f) => (emitted.push(f), '') });
      expect(JSON.parse(emitted[0].source)).toEqual({ name: 'Test' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('CloudSheet', () => {
  it('has banks to cover the sky with at any coverage, and tiles without a seam', () => {
    const { data, width } = cloudSheetTexture().image as { data: Uint8Array; width: number };
    const bank = (x: number, y: number) => data[(y * width + x) * 4];
    let min = 255, max = 0, inside = 0, seam = 0;
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        min = Math.min(min, bank(x, y));
        max = Math.max(max, bank(x, y));
        if (x) inside = Math.max(inside, Math.abs(bank(x, y) - bank(x - 1, y)));
      }
      seam = Math.max(seam, Math.abs(bank(0, y) - bank(width - 1, y)));
    }
    expect(min).toBeLessThan(90);
    expect(max).toBeGreaterThan(165);
    expect(seam).toBeLessThanOrEqual(inside);
  });

  it('stays over the camera, inside its far plane, and compiles', () => {
    const sheet = new CloudSheet({ radius: 2000, coverage: 0.6 });
    const eye = new THREE.Vector3(300, 6, -40);
    sheet.update(0.1, eye, 12, 0);
    expect(sheet.mesh.position).toEqual(eye);
    const p = sheet.mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) expect(Math.hypot(p.getX(i), p.getY(i), p.getZ(i))).toBeLessThan(2001);
    const scene = new THREE.Scene();
    for (const backend of ['wgsl', 'glsl'] as const) {
      const { fragment } = compileNodeMaterial(sheet.mesh, scene, new THREE.PerspectiveCamera(), backend);
      expect(fragment.match(backend === 'wgsl' ? /textureSample/g : /texture\(/g)!.length).toBe(3);
    }
    sheet.dispose();
  });

  it('keeps cached tileFbm output identical to direct uncached lattice hashing', () => {
    const refNoise = (x: number, y: number, p: number, seed: number): number => {
      const xi = Math.floor(x), yi = Math.floor(y);
      const fx = x - xi, fy = y - yi;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const w = (v: number) => ((v % p) + p) % p;
      const a = hash2(w(xi) + seed * 131, w(yi));
      const b = hash2(w(xi + 1) + seed * 131, w(yi));
      const c = hash2(w(xi) + seed * 131, w(yi + 1));
      const d = hash2(w(xi + 1) + seed * 131, w(yi + 1));
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
    const refFbm = (u: number, v: number, base: number, oct: number, seed: number): number => {
      let s = 0, amp = 0.5, f = base;
      for (let o = 0; o < oct; o++) {
        s += amp * refNoise(u * f, v * f, f, seed + o);
        amp *= 0.5;
        f *= 2;
      }
      return s;
    };
    for (const [u, v, base, oct, seed] of [
      [0, 0, 4, 3, 19],
      [-0.17, 1.43, 7, 4, 31],
      [0.33, 0.78, 18, 3, 61],
      [0.999, 0.001, 36, 2, 79],
    ] as const) {
      expect(tileFbm(u, v, base, oct, seed)).toBe(refFbm(u, v, base, oct, seed));
    }
    // Far more grids than are kept, so that it starts over, and lattices no grid fits.
    for (let seed = -50; seed < 50; seed++) for (const base of [32, 2.5, 200]) expect(tileFbm(0.31, 0.77, base, 3, seed)).toBe(refFbm(0.31, 0.77, base, 3, seed));
  });

  it('fills a whole picture with the same noise as one point at a time', () => {
    for (const base of [5, 2.5, 100]) {
      const plain = tileFbmGrid(16, base, 3, 11), stretched = tileFbmGrid(16, base, 3, 11, 3, 0.5, true, true);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        expect(plain[y * 16 + x]).toBe(tileFbm(x / 16, y / 16, base, 3, 11));
        expect(stretched[y * 16 + x]).toBe(tileFbm(((x / 16) * 3) % 1, ((y / 16) * 0.5) % 1, base, 3, 11));
      }
    }
  });
});

describe('a wind that turns', () => {
  /** How fast the surface rises at most, m/s, at a place near an eye far from the world's origin. */
  const fastest = (sea: StormSea, x: number, z: number, seconds: number): number => {
    const eye = new THREE.Vector3(x - 8, 3, z + 5), dt = 1 / 60;
    let most = 0, was = NaN;
    for (let t = 0; t < seconds; t += dt) {
      sea.update(dt, eye);
      const now = sea.heightAt(x, z);
      if (was === was) most = Math.max(most, Math.abs(now - was) / dt);
      was = now;
    }
    return most;
  };

  it('turns the waves about the camera, wherever it is', () => {
    for (const [x, z] of [[0, 0], [300, 0], [-600, 800]]) {
      const sea = new StormSea({ windAngle: 20 });
      sea.state = 0.5;
      const steady = fastest(sea, x, z, 40);
      sea.setEnvironment({ windAngle: 80 }, 10);
      expect(fastest(sea, x, z, 25)).toBeLessThan(steady * 1.8 + 0.6);
      expect(sea.windAngle).toBeCloseTo(80, 0);
      sea.dispose();
    }
  });

  it('keeps the wave under the eye when it turns at once', () => {
    const sea = new StormSea({ windAngle: 20 }), eye = new THREE.Vector3(420, 3, -310);
    sea.state = 0.7;
    for (let i = 0; i < 60; i++) sea.update(1 / 60, eye);
    // Its crests lean elsewhere now, so what is compared is the grid's point under the eye, a metre or so off.
    const phase = (): number[] => sea.waves.map((w) => (w.k * (w.dx * (eye.x + sea.windShift.x) + w.dz * (eye.z + sea.windShift.y))) % (2 * Math.PI)), before = phase();
    sea.setEnvironment({ windAngle: 140 });
    expect(sea.windAngle).toBe(140);
    phase().forEach((p, i) => expect(Math.cos(p - before[i])).toBeCloseTo(1, 6));
    sea.dispose();
  });
});
