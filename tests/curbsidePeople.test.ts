/** Curbside's people on the engine's character animation (`examples/curbside-city/people/`). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { allAtOnce } from '../src/index';
import type { CityMapFile } from '../src/kits/urban/index';
import { buildIslandLook, type IslandLook } from '../examples/curbside-city/island/islandLook';

type Id = 'city' | 'northridge' | 'sterling';
const load = (id: Id): CityMapFile => JSON.parse(readFileSync(resolve(__dirname, id === 'city' ? '../examples/curbside-city/maps/city.json' : `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));

describe('the ground underfoot', () => {
  beforeAll(() => {
    vi.stubGlobal('ProgressEvent', class { constructor(readonly type: string) {} });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each(['city', 'northridge', 'sterling'] as Id[])('is as high as the streets, pavements and kerbs of %s are drawn', { timeout: 120_000 }, (id) => {
    const map = load(id);
    const look: IslandLook = buildIslandLook(map, { tier: 'phone', districtAt: () => 'downtown' });
    look.group.updateMatrixWorld(true);
    const drawn = look.group.children.flatMap((o) => { const all: THREE.Object3D[] = []; o.traverse((c) => { if (['island-paving', 'city-zones', 'highway-verge', 'kerb-stones'].includes(c.name)) all.push(c); }); return all; }) as THREE.Mesh[];
    expect(drawn.length).toBeGreaterThan(1);
    for (const m of drawn) for (const mat of [m.material].flat()) mat.side = THREE.DoubleSide;
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 0.99), spawn = map.places.spawn;
    const seen = (x: number, z: number): number => {
      ray.ray.origin.set(x, 1, z);
      return Math.max(0, ...ray.intersectObjects(drawn, false).map((h) => h.point.y));
    };
    let off = 0, laid = 0;
    for (let i = 0; i < 2500; i++) {
      const x = spawn.x + ((i % 50) - 25) * 2.33 + 0.31, z = spawn.z + (Math.floor(i / 50) - 25) * 2.33 + 0.17, y = seen(x, z);
      if (y > 0.05) laid++;
      if (Math.abs(y - look.laid.underfoot(x, z)) > 0.012) off++;
    }
    expect(laid).toBeGreaterThan(500);
    expect(off / laid).toBeLessThan(0.01);
    // On the stones themselves: they are narrower than the squares.
    const kerbs = look.laid['kerbs'] as Float32Array;
    let on = 0, wrong = 0;
    for (let k = 0; k + 6 < kerbs.length; k += 7 * Math.ceil(kerbs.length / 7 / 500)) {
      const l = Math.hypot(kerbs[k + 2], kerbs[k + 3]) / kerbs[k + 6] / 0.1;
      const x = kerbs[k] + kerbs[k + 2] / 2 - kerbs[k + 3] / l, z = kerbs[k + 1] + kerbs[k + 3] / 2 + kerbs[k + 2] / l, y = seen(x, z);
      if (y > 0.1) on++;
      if (Math.abs(y - look.laid.underfoot(x, z)) > 0.012) wrong++;
    }
    expect(on).toBeGreaterThan(20);
    expect(wrong / on).toBeLessThan(0.03);
    look.dispose();
  });
});
