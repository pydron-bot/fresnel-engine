import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  FOLIAGE_BUDGETS, FOLIAGE_KINDS, FOLIAGE_KIND_IDS, FOLIAGE_TILES, FoliageField, bakeFoliageTiles, buildWind, isSolidTile,
  type FoliageBudget, type FoliageFieldOptions, type FoliagePlant,
} from '../src/webgpu/index';
import { addWorldLight } from '../src/kits/urban/index';
import { installFlatSwizzles } from '../src/webgpu/core/flatSwizzles';
import { buildNodeMaterial, compileNodeMaterial, wgslTextureBindings } from './fixtures/nodeShaders';

const small: Partial<FoliageBudget> = { tile: 16, picture: 16, relief: false, triangles: 1e9 };
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function forest(n: number, kinds: readonly FoliagePlant['kind'][], half = 300): FoliagePlant[] {
  const r = dice(7);
  return Array.from({ length: n }, () => ({ kind: kinds[Math.floor(r() * kinds.length)], x: (r() - 0.5) * 2 * half, y: r() * 3, z: (r() - 0.5) * 2 * half, turn: r() * 6, scale: 0.8 + r() * 0.4, seed: r() }));
}
function make(o: Partial<FoliageFieldOptions> & { plants: readonly FoliagePlant[] }, budget: Partial<FoliageBudget> = {}, tier: keyof typeof FOLIAGE_BUDGETS = 'phone') {
  return new FoliageField({ wind: buildWind(), ...o, budget: { ...FOLIAGE_BUDGETS[tier], ...small, ...budget } });
}
function camera(x: number, y: number, z: number, tx: number, ty: number, tz: number) {
  const c = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 900);
  c.position.set(x, y, z);
  c.lookAt(tx, ty, tz);
  c.updateMatrixWorld();
  return c;
}
/** What each draw would show: its name and the x, z of its instances. */
function shown(f: FoliageField): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>();
  for (const m of f.group.children as THREE.Mesh[]) {
    if (!m.visible) continue;
    const g = m.geometry as THREE.InstancedBufferGeometry, pose = g.getAttribute('aPose');
    out.set(m.name, Array.from({ length: g.instanceCount }, (_, i) => [pose.getX(i), pose.getZ(i)] as [number, number]));
  }
  return out;
}

describe('foliage kinds', () => {
  it('build at every level in one small layout, lighter further off', () => {
    for (const id of FOLIAGE_KIND_IDS) {
      const kind = FOLIAGE_KINDS[id];
      const tris = ([0, 1, 2] as const).map((lod) => {
        const g = kind.build(lod);
        expect(Object.keys(g.attributes).sort(), id).toEqual(['aLeaf', 'aSkin', 'position', 'uv']);
        for (const v of g.getAttribute('position').array) if (!Number.isFinite(v)) throw new Error(`${id}: a corner is nowhere`);
        for (const t of g.userData.tiles) expect(kind.tiles, `${id} uses ${t}`).toContain(t);
        g.computeBoundingBox();
        expect(g.boundingBox!.max.y, id).toBeGreaterThan(kind.height * 0.4);
        expect(g.boundingBox!.max.y, id).toBeLessThan(kind.height * 1.35 + 0.2);
        return g.index!.count / 3;
      });
      expect(tris[1], id).toBeLessThanOrEqual(tris[0]);
      expect(tris[2], id).toBeLessThanOrEqual(tris[1]);
      if (kind.tree) expect(tris[2], id).toBeLessThanOrEqual(160);
    }
  });

  it('paints every tile the same way twice, cut out where it should be', () => {
    const a = bakeFoliageTiles(FOLIAGE_TILES, 32), b = bakeFoliageTiles(['oak', 'rock'], 32);
    expect(b.get('oak')!.color).toEqual(a.get('oak')!.color);
    for (const [t, image] of a) {
      let solid = 0;
      for (let i = 3; i < image.color.length; i += 4) if (image.color[i] > 107) solid++;
      const share = solid / (32 * 32);
      if (isSolidTile(t)) expect(share, t).toBe(1);
      else { expect(share, t).toBeGreaterThan(0.04); expect(share, t).toBeLessThan(0.97); }
    }
  });
});

describe('foliage field', () => {
  it('shows every tree in view at the level its distance asks for, and nothing far behind', () => {
    const plants = forest(3000, ['fir', 'aspen', 'oak']);
    const f = make({ plants });
    const b = FOLIAGE_BUDGETS.phone, eye = [12, 2, -9] as const, cam = camera(...eye, 12, 2, -200);
    f.update(cam, 390);
    const all = shown(f), pictures = new Set(all.get('foliage:pictures')!.map(String));
    const forward = new THREE.Vector2(0, -1);
    let checked = 0;
    for (const p of plants) {
      const to = new THREE.Vector2(p.x - eye[0], p.z - eye[2]), d = to.length();
      const inView = to.normalize().dot(forward) > Math.cos(0.75);
      const at = String([Math.fround(p.x), Math.fround(p.z)]);
      const meshes = (lod: number) => all.get(`foliage:${p.kind}:${lod}`)?.some((q) => String(q) === at) ?? false;
      if (inView && d < b.full) expect(meshes(0), `${p.kind} at ${d}`).toBe(true);
      if (inView && d > b.full && d < b.street) expect(meshes(1), `${p.kind} at ${d}`).toBe(true);
      if (inView && d > b.street && d < b.mesh) expect(meshes(2), `${p.kind} at ${d}`).toBe(true);
      if (inView && d > b.mesh && d < b.far) { expect(pictures.has(at), `${p.kind} at ${d}`).toBe(true); checked++; }
      if (d > b.far + 4) expect(pictures.has(at)).toBe(false);
    }
    expect(checked).toBeGreaterThan(80);
    const behind = [...pictures].filter((s) => Number(s.split(',')[1]) > eye[2] + 90).length;
    expect(behind).toBe(0);
    f.dispose();
  });

  it('goes through its cells only when the camera has moved or turned', () => {
    const f = make({ plants: forest(400, ['fir']) });
    f.update(camera(0, 2, 0, 0, 2, -9), 390);
    const once = f.stats.rebuilds;
    for (let i = 0; i < 20; i++) f.update(camera(0.05 * i, 2, 0, 0.05 * i, 2, -9), 390);
    expect(f.stats.rebuilds).toBe(once);
    f.update(camera(6, 2, 0, 6, 2, -9), 390);
    f.update(camera(6, 2, 0, 12, 2, -9), 390);
    expect(f.stats.rebuilds).toBe(once + 2);
    f.dispose();
  });

  it('draws the bands in until a crowded view fits its triangles, and lets them out again', () => {
    const f = make({ plants: forest(4000, ['oak', 'maple'], 90) }, { triangles: 40_000 });
    const cam = camera(0, 2, 0, 0, 2, -9);
    for (let i = 0; i < 40; i++) f.update(cam, 390);
    expect(f.stats.squeeze).toBeLessThan(1);
    expect(f.stats.triangles).toBeLessThanOrEqual(40_000);
    const settled = f.stats.rebuilds;
    for (let i = 0; i < 40; i++) f.update(cam, 390);
    expect(f.stats.rebuilds - settled).toBeLessThan(6);
    const away = camera(2000, 2, 0, 2100, 2, 0);
    for (let i = 0; i < 60; i++) f.update(away, 390);
    expect(f.stats.squeeze).toBe(1);
    expect(f.stats.draws).toBe(0);
    f.dispose();
  });

  it('grows ground cover near the camera, a few cells at a time, and forgets it behind', () => {
    const asked: string[] = [];
    const f = make({
      plants: [], kinds: ['grass'],
      cover: (x, z, side, density) => {
        asked.push(`${x},${z}`);
        expect(density).toBe(FOLIAGE_BUDGETS.phone.coverDensity);
        return Array.from({ length: 30 }, (_, i) => ({ kind: 'grass' as const, x: x + (i / 30) * side, y: 0, z: z + side / 2, turn: 0, scale: 1, seed: i / 30 }));
      },
    });
    f.update(camera(16, 2, 16, 16, 2, 0), 390);
    expect(asked).toHaveLength(2);
    expect(asked[0]).toBe('0,0');
    for (let i = 0; i < 20; i++) f.update(camera(16, 2, 16, 16, 2, 0), 390);
    const settled = asked.length;
    expect(settled).toBeLessThan(16);
    expect(new Set(asked).size).toBe(settled);
    expect(f.stats.cover).toBe(settled * 30);
    for (let k = 0; k < 30; k++) f.update(camera(16 + k * 12, 2, 16, 400, 2, 16), 390);
    for (let i = 0; i < 20; i++) f.update(camera(376, 2, 16, 400, 2, 16), 390);
    expect(f.stats.cover).toBeLessThan(40 * 30);
    f.dispose();
  });

  it('makes one full cell of cover a frame', () => {
    const asked: number[] = [];
    const f = make({ plants: [], kinds: ['grass'], cover: (x, z, side) => { asked.push(x); return Array.from({ length: 80 }, (_, i) => ({ kind: 'grass' as const, x: x + (i / 80) * side, y: 0, z, turn: 0, scale: 1, seed: i / 80 })); } });
    f.update(camera(16, 2, 16, 16, 2, 0), 390);
    expect(asked).toHaveLength(1);
    f.update(camera(16, 2, 16, 16, 2, 0), 390);
    expect(asked).toHaveLength(2);
    f.dispose();
  });

  it('has tall cover standing before it can be seen', () => {
    const cells = new Set<string>();
    const f = make({ plants: [], kinds: ['grass', 'tallGrass'], cover: (x, z) => { cells.add(`${x},${z}`); return [{ kind: 'tallGrass', x: x + 16, y: 0, z: z + 16, turn: 0, scale: 1, seed: 0 }]; } });
    const sees = FOLIAGE_KINDS.tallGrass.reach * FOLIAGE_BUDGETS.phone.low;
    expect(sees).toBeGreaterThan(FOLIAGE_BUDGETS.phone.cover);
    for (let i = 0; i < 20; i++) f.update(camera(3, 2, 3, 3, 2, 0), 390);
    for (let z = -64; z <= 64; z += 32) for (let x = -64; x <= 64; x += 32) if (Math.hypot(x + 13, z + 13) < sees) expect(cells.has(`${x},${z}`), `${x},${z}`).toBe(true);
    f.dispose();
  });

  it('colours leaves by season, flowers by kind, and drops them in winter', () => {
    const one = (kind: FoliagePlant['kind'], season: 'summer' | 'autumn' | 'winter', extra: Partial<FoliagePlant> = {}) => {
      const f = make({ plants: [{ kind, x: 0, y: 0, z: -12, turn: 0, scale: 1, seed: 0.5, ...extra }], season });
      f.update(camera(0, 2, 0, 0, 2, -9), 390);
      const t = ((f.group.children as THREE.Mesh[]).find((m) => m.visible)!.geometry as THREE.InstancedBufferGeometry).getAttribute('aTint');
      const v = [t.getX(0), t.getY(0), t.getZ(0), t.getW(0)];
      f.dispose();
      return v;
    };
    expect(one('maple', 'summer')[3]).toBe(0);
    const red = one('maple', 'autumn');
    expect(red[3]).toBeGreaterThan(0.5);
    expect(red[0]).toBeGreaterThan(red[2] * 3);
    expect(one('maple', 'winter')[3]).toBe(-1);
    expect(one('fir', 'winter')[3]).toBe(0);
    expect(one('flameTree', 'summer')[3]).toBe(2);
    expect(one('flowers', 'summer', { tint: 0x0000ff })[2]).toBeGreaterThan(0.9);
  });

  it('draws every kind and distance with two materials that build on both renderers', () => {
    installFlatSwizzles();
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xffffff, 40, 400);
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    scene.add(sun, new THREE.HemisphereLight());
    const f = make({ plants: forest(60, ['fir', 'maple', 'hedge', 'boulderFlat']), dress: addWorldLight }, { relief: true });
    scene.add(f.group);
    const meshes = f.group.children as THREE.Mesh[];
    expect(new Set(meshes.map((m) => m.material))).toEqual(new Set(f.materials));
    expect(f.materials).toHaveLength(2);
    for (const material of f.materials) {
      const mesh = meshes.find((m) => m.material === material)!;
      expect((material as THREE.NodeMaterial).maskShadowNode).toBeTruthy();
      expect((material as THREE.NodeMaterial).maskShadowNode).toBe((material as THREE.NodeMaterial).maskNode);
      for (const backend of ['wgsl', 'glsl'] as const) {
        const { vertex, fragment } = compileNodeMaterial(mesh, scene, camera(0, 2, 0, 0, 2, -9), backend);
        expect(vertex.length, backend).toBeGreaterThan(500);
        expect(fragment, backend).toMatch(/discard/);
        if (backend !== 'wgsl') continue;
        expect(wgslTextureBindings(fragment)).toBeLessThanOrEqual(16);
        // Chrome 153 drops a pipeline with `v.xy.x` in it on some GPUs (`flatSwizzles.ts`).
        expect((vertex + fragment).match(/\.[xyzwrgba]{2,4}\.[xyzwrgba]{1,4}\b/g)).toBeNull();
      }
    }
    f.dispose();
  });

  it('frees everything it made', () => {
    const f = make({ plants: forest(60, ['fir', 'boulderFlat', 'palm']) });
    const gone: string[] = [];
    const parts: { addEventListener(t: 'dispose', f: () => void): void }[] = [...f.materials];
    for (const m of f.group.children as THREE.Mesh[]) parts.push(m.geometry);
    parts.forEach((p, i) => p.addEventListener('dispose', () => gone.push(String(i))));
    const scene = new THREE.Scene();
    scene.add(f.group);
    f.dispose();
    expect(new Set(gone).size).toBe(parts.length);
    expect(scene.children).toHaveLength(0);
  });
});

describe("the trees' pictures", () => {
  it('are taken in small steps, each view once on both sheets, and only the first on a sheet wipes it', () => {
    const f = make({ plants: forest(200, ['fir', 'aspen', 'oak']) });
    const shots: { sheet: THREE.RenderTarget; places: string[]; wipes: boolean }[] = [];
    let target: THREE.RenderTarget | null = null;
    const r = {
      autoClear: true,
      getRenderTarget: () => target, setRenderTarget: (t: THREE.RenderTarget | null) => void (target = t),
      getClearAlpha: () => 1, getScissorTest: () => false, setScissorTest: () => {}, getClearColor: (c: THREE.Color) => c, setClearColor: () => {},
      render: (scene: THREE.Scene) => shots.push({ sheet: target!, places: scene.children.map((m) => `${m.matrixWorld.elements[12].toFixed(1)},${m.matrixWorld.elements[13].toFixed(1)}`), wipes: r.autoClear }),
    };
    const steps = f.prepareSteps(r as unknown as THREE.WebGPURenderer);
    expect(steps.length).toBeGreaterThan(18);
    for (const step of steps) {
      const before = shots.length;
      step();
      expect(shots.length - before).toBeLessThanOrEqual(1);
      expect([target, r.autoClear]).toEqual([null, true]);
    }
    const sheets = [...new Set(shots.map((s) => s.sheet))];
    expect(sheets).toHaveLength(2);
    for (const sheet of sheets) {
      const mine = shots.filter((s) => s.sheet === sheet);
      const places = mine.flatMap((s) => s.places);
      // Three trees, from eight sides at three heights.
      expect(places).toHaveLength(3 * 8 * 3);
      expect(new Set(places).size).toBe(places.length);
      expect(mine.map((s) => s.wipes)).toEqual(mine.map((_, i) => i === 0));
      expect(Math.max(...mine.map((s) => s.places.length))).toBe(8);
    }
    expect(f.prepareSteps(r as unknown as THREE.WebGPURenderer)).toHaveLength(0);
    f.dispose();
  });
});

describe('the wind', () => {
  const dir = (w: ReturnType<typeof buildWind>, x: number, z: number, seconds: number) => {
    const eye = new THREE.PerspectiveCamera(), still = new THREE.Vector4();
    w.setDirection!(x, z);
    for (let t = 0; t < seconds; t += 1 / 60) w.update(1 / 60, t, 1, eye, still);
    return w.direction!.clone();
  };

  it('swings round to where it is pointed, even right about', () => {
    const w = buildWind();
    let d = dir(w, 0, 5, 6);
    expect(d.x).toBeCloseTo(0, 2); expect(d.y).toBeCloseTo(1, 2);
    d = dir(w, 0, -2, 0.1);
    expect(d.length()).toBeCloseTo(1, 5);
    expect(d.y).toBeGreaterThan(-0.9);
    d = dir(w, 0, -2, 6);
    expect(d.x).toBeCloseTo(0, 2); expect(d.y).toBeCloseTo(-1, 2);
    w.dispose();
  });
});

describe('how far plants move on screen', () => {
  const eye = camera(0, 2, 30, 0, 3, 0);
  const built = (velocity: boolean, backend: 'wgsl' | 'glsl', name: RegExp) => {
    const f = make({ plants: forest(40, ['oak', 'pine'], 60), dress: addWorldLight });
    f.update(eye, 720);
    const mesh = (f.group.children as THREE.Mesh[]).find((m) => name.test(m.name))!;
    return buildNodeMaterial(mesh, new THREE.Scene(), eye, backend, { velocity }).vertex;
  };
  it.each(['wgsl', 'glsl'] as const)('is told from where they stood in the last frame, not from the model by itself (%s)', (backend) => {
    for (const name of [/foliage:(?!pictures)/, /foliage:pictures/]) {
      const last = [...built(true, backend, name).matchAll(/positionPrevious = ([^;]+);/g)].at(-1)?.[1].trim();
      // By itself three takes the model's own corner, as if every plant had come from the middle of the map in one frame.
      expect(last, name.source).toBeDefined();
      expect(last, name.source).not.toBe('position');
      expect(built(false, backend, name)).not.toMatch(/positionPrevious/);
    }
  });
  it('sways on from the time of the frame before', () => {
    const wind = buildWind(), still = new THREE.Vector4();
    for (const [time, before] of [[5, 5], [5.1, 5], [5.3, 5.1]]) {
      wind.update(0.1, time, 1, eye, still);
      expect([wind.uTime.value, wind.uTimeBefore.value]).toEqual([time, before]);
    }
    wind.dispose();
  });
});
