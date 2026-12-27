import { describe, expect, it } from 'vitest';
import { Bone, BufferAttribute, BufferGeometry, Color, InstancedBufferGeometry, Mesh, PerspectiveCamera, PlaneGeometry, Ray, Scene, Skeleton, SkinnedMesh, SphereGeometry, Vector3 } from 'three';
import { BrushField, FUR_LOOKS, FurCoat, furDetail, furLimitsFor } from '../src/experimental/fur';
import { mixLooks, readyLook } from '../src/experimental/fur/coat';
import { growRoots, type GroomedMesh } from '../src/experimental/fur/roots';
import { buildNodeMaterial, previousIsPlaced } from './fixtures/nodeShaders';

/** A flat square metre with fur that lies along x. */
function lawn(n = 8, long = (_x: number): number => 0.03): GroomedMesh {
  const g = new PlaneGeometry(1, 1, n, n), p = g.getAttribute('position'), comb: number[] = [], tone: number[] = [];
  for (let i = 0; i < p.count; i++) { comb.push(0.7, 0, 0, long(p.getX(i))); tone.push(0, 0, 1, 1); }
  return { position: p.array, normal: g.getAttribute('normal').array, index: g.index!.array, comb, tone };
}

describe('growRoots', () => {
  it('spreads strands evenly, on the surface, the same for the same seed', () => {
    const mesh = lawn(), r = growRoots(mesh, 4000, { seed: 3 }), again = growRoots(mesh, 4000, { seed: 3 }), quarter = [0, 0, 0, 0];
    expect(r.count).toBe(4000);
    expect(r.area).toBeCloseTo(1, 6);
    expect(again.place).toEqual(r.place);
    expect(again.lie).toEqual(r.lie);
    for (let i = 0; i < r.count; i++) {
      expect(r.place[i * 4 + 2]).toBeCloseTo(0, 6);
      quarter[(r.place[i * 4] > 0 ? 1 : 0) + (r.place[i * 4 + 1] > 0 ? 2 : 0)]++;
    }
    for (const q of quarter) expect(q).toBeGreaterThan(985), expect(q).toBeLessThan(1015);
  });

  it('is in random order, so that a first part covers the whole mesh', () => {
    const r = growRoots(lawn(), 4000), left = Array.from({ length: 400 }, (_, i) => r.place[i * 4]).filter((x) => x < 0).length;
    expect(left).toBeGreaterThan(160);
    expect(left).toBeLessThan(240);
  });

  it('leaves bare skin bare and grows short fur closer', () => {
    const bare = growRoots(lawn(8, (x) => (x > 0.01 ? 0 : 0.03)), 1000);
    // (Up to the next row of points, over which the length falls to nothing.)
    for (let i = 0; i < bare.count; i++) expect(bare.place[i * 4]).toBeLessThan(0.126);
    const mixed = growRoots(lawn(8, (x) => (x > 0 ? 0.01 : 0.03)), 4000), short = Array.from({ length: 4000 }, (_, i) => mixed.place[i * 4]).filter((x) => x > 0.125).length;
    expect(short).toBeGreaterThan(1500 * 1.2);
  });

  it('points every strand to a middle no further than its reach', () => {
    const r = growRoots(lawn(), 3000), of = new Set<number>();
    for (let i = 0; i < r.count; i++) {
      const x = r.place[i * 4] + (r.lie[i * 12 + 8] / 127) * r.reach, y = r.place[i * 4 + 1] + (r.lie[i * 12 + 9] / 127) * r.reach;
      expect(Math.hypot(x - r.place[i * 4], y - r.place[i * 4 + 1])).toBeLessThanOrEqual(r.reach * 1.01);
      of.add(r.lie[i * 12 + 11]);
    }
    expect(of.size).toBeGreaterThan(80);
  });

  it('refuses what it cannot do', () => {
    expect(() => growRoots(lawn(8, () => 0), 10)).toThrow(/no fur/);
    expect(() => growRoots(lawn(), 1.5)).toThrow(RangeError);
    expect(() => growRoots(lawn(), -1)).toThrow(RangeError);
    expect(() => growRoots({ ...lawn(), position: new Float32Array(65_536 * 3) }, 1)).toThrow(/65535/);
    expect(growRoots(lawn(), 0).count).toBe(0);
  });
});

describe('BrushField', () => {
  it('keeps a stroke, then lets it rise', () => {
    const f = new BrushField(10), out: [number, number, number] = [0, 0, 0];
    f.push(4, 1, 0, 0, 1, 5);
    expect(f.read(4, 5 + f.hold, out)[0]).toBeCloseTo(1, 6);
    const half = f.read(4, 5 + f.hold + f.rise / 2, out)[0];
    expect(half).toBeCloseTo(0.5, 6);
    expect(f.read(4, 5 + f.hold + f.rise + 0.1, out)[0]).toBe(0);
    expect(f.read(3, 5, out)).toEqual([0, 0, 0]);
  });

  it('never presses past flat, and a stroke the other way turns the fur', () => {
    const f = new BrushField(1), out: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 20; i++) f.push(0, 1, 0, 0, 0.6, i * 0.01);
    expect(Math.hypot(...f.read(0, 0.2, out))).toBeLessThanOrEqual(1);
    for (let i = 0; i < 20; i++) f.push(0, -1, 0, 0, 0.6, 0.3 + i * 0.01);
    expect(f.read(0, 0.5, out)[0]).toBeLessThan(-0.95);
  });

  it('is light at its edge without keeping old strokes alive', () => {
    const f = new BrushField(1), out: [number, number, number] = [0, 0, 0];
    f.push(0, 1, 0, 0, 1, 0);
    // Feather-light touches for a long time: the old stroke must still go.
    for (let t = 0.1; t < 12; t += 0.1) f.push(0, 0, 1, 0, 0.01, t);
    expect(f.read(0, 12, out)[0]).toBeLessThan(0.05);
    f.clear();
    expect(f.read(0, 12, out).every((v) => v === 0)).toBe(true);
  });
});

describe('looks and levels', () => {
  it('mixes two coats without making anything', () => {
    const a = readyLook(FUR_LOOKS.fox), b = readyLook(FUR_LOOKS.winter), out = readyLook(FUR_LOOKS.lamb), main = out.main;
    mixLooks(a, b, 0.5, out);
    expect(out.length).toBeCloseTo((a.length + b.length) / 2, 9);
    expect(out.main).toBe(main);
    expect(out.main.g).toBeCloseTo((a.main.g + b.main.g) / 2, 9);
    mixLooks(a, b, 1, out);
    for (const k in b) {
      const x = out[k as keyof typeof out], y = b[k as keyof typeof b];
      if (y instanceof Color) expect((x as Color).getHex()).toBe(y.getHex());
      else expect(x).toBe(y);
    }
    expect(() => readyLook({ ...FUR_LOOKS.fox, length: 0 })).toThrow(RangeError);
    expect(() => readyLook({ ...FUR_LOOKS.fox, curl: Number.NaN })).toThrow(/curl/);
  });

  it('changes level without a step and ends with the skin alone', () => {
    let last = furDetail(0, 2);
    expect(last).toEqual({ strands: 1, shells: 0, skin: 0 });
    for (let d = 0; d <= 40; d += 0.02) {
      const now = furDetail(d, 2);
      for (const k of ['strands', 'shells', 'skin'] as const) expect(Math.abs(now[k] - last[k])).toBeLessThan(0.025);
      // Something of the coat is always there.
      expect(now.strands * 3 + now.shells + now.skin).toBeGreaterThan(0.3);
      last = now;
    }
    expect(last).toEqual({ strands: 0, shells: 0, skin: 1 });
  });

  it('gives phones layers and strong machines strands', () => {
    const phone = furLimitsFor('phone'), high = furLimitsFor('high'), ultra = furLimitsFor('ultra');
    expect(phone.shells).toBeGreaterThan(0);
    expect([high.shells, ultra.shells]).toEqual([0, 0]);
    expect(high.strands * (high.segments * 2 - 1) + high.under * 5).toBeLessThan(1_300_000);
    expect(high.strands + high.under).toBeGreaterThan(150_000);
    expect(ultra.strands).toBeGreaterThan(high.strands);
  });
});

describe('FurCoat', () => {
  const ball = (): Mesh => new Mesh(new SphereGeometry(0.2, 24, 16)), camera = new PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0, 1.5);
  camera.updateMatrixWorld();
  const groom = (_p: Vector3, _n: Vector3, out: { length: number }): void => { out.length = 0.03; };

  it('needs a groom', () => {
    expect(() => new FurCoat(ball(), { tier: 'phone' })).toThrow(/groom/);
  });

  it('is brushed where a ray meets it, along the skin, and rises again', () => {
    const mesh = ball(), fur = new FurCoat(mesh, { groom, tier: 'phone' });
    fur.update(0.016, camera);
    const hit = fur.hit(new Ray(new Vector3(0, 0, 2), new Vector3(0, 0, -1)))!;
    // A little up in the fur.
    expect(hit.point.z).toBeGreaterThan(0.2);
    expect(hit.point.z).toBeLessThan(0.235);
    expect(hit.normal.z).toBeGreaterThan(0.98);
    expect(fur.hit(new Ray(new Vector3(1, 0, 2), new Vector3(0, 0, -1)))).toBeNull();
    const touched = fur.brush(hit.point, new Vector3(0.01, 0, 0), { radius: 0.06, pressure: 1 });
    expect(touched).toBeGreaterThan(3);
    const p = mesh.geometry.getAttribute('position');
    let near = 0;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) > p.getZ(near)) near = i;
    const [x, y, z] = fur.brushed(near), n = new Vector3().fromBufferAttribute(mesh.geometry.getAttribute('normal') as BufferAttribute, near);
    expect(x).toBeGreaterThan(0.3);
    expect(Math.abs(x * n.x + y * n.y + z * n.z)).toBeLessThan(1e-5);
    for (let i = 0; i < 80; i++) fur.update(0.1, camera);
    expect(Math.hypot(...fur.brushed(near))).toBe(0);
    // No way, no size: nothing.
    expect(fur.brush(hit.point, new Vector3(), { radius: 0.06 })).toBe(0);
    expect(fur.brush(hit.point, new Vector3(1, 0, 0), { radius: 0 })).toBe(0);
  });

  it('meets a skinned mesh where its bones have put it', () => {
    const g = new SphereGeometry(0.2, 24, 16), count = g.getAttribute('position').count, index = new Uint16Array(count * 4), weight = new Float32Array(count * 4), bone = new Bone();
    for (let i = 0; i < count; i++) weight[i * 4] = 1;
    g.setAttribute('skinIndex', new BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new BufferAttribute(weight, 4));
    const mesh = new SkinnedMesh(g);
    mesh.add(bone);
    mesh.updateMatrixWorld(true);
    mesh.bind(new Skeleton([bone]));
    const fur = new FurCoat(mesh, { groom, tier: 'high', limits: { strands: 500 } }), ray = new Ray(new Vector3(1, 0, 2), new Vector3(0, 0, -1));
    fur.update(0.016, camera);
    expect(fur.hit(ray)).toBeNull();
    bone.position.x = 1;
    mesh.updateMatrixWorld(true);
    fur.update(0.016, camera);
    expect(fur.hit(ray)!.point.x).toBeCloseTo(1, 5);
    // What is drawn is looked for there too, or it would vanish at the edge of the picture.
    const round = fur.strands!.geometry.boundingSphere!;
    expect(round.center.x).toBeCloseTo(1, 5);
    expect(round.radius).toBeLessThan(0.4);
    // Turned half round, a push to the right in the world is one to the left at rest.
    bone.rotation.y = Math.PI;
    mesh.updateMatrixWorld(true);
    fur.update(0.016, camera);
    const hit = fur.hit(ray)!;
    fur.brush(hit.point, new Vector3(1, 0, 0), { radius: 0.06, pressure: 1 });
    let most = 0;
    for (let i = 0; i < count; i++) { const v = fur.brushed(i)[0]; if (Math.abs(v) > Math.abs(most)) most = v; }
    expect(most).toBeLessThan(-0.3);
  });

  it('grows one coat into another from wherever it had got to', () => {
    const fur = new FurCoat(ball(), { groom, tier: 'phone', coat: 'fox' }), look = (fur as unknown as { look: { length: number; main: Color } }).look;
    fur.grow('silky', 1);
    for (let i = 0; i < 5; i++) fur.update(0.1, camera);
    const half = look.length;
    expect(half).toBeGreaterThan(FUR_LOOKS.fox.length);
    expect(half).toBeLessThan(FUR_LOOKS.silky.length);
    fur.grow('lamb', 1);
    fur.update(0.001, camera);
    expect(look.length).toBeCloseTo(half, 2);
    for (let i = 0; i < 12; i++) fur.update(0.1, camera);
    expect(look.length).toBeCloseTo(FUR_LOOKS.lamb.length, 9);
    fur.grow('velvet', 0);
    expect(look.length).toBeCloseTo(FUR_LOOKS.velvet.length, 9);
    expect(look.main.getHex()).toBe(new Color(FUR_LOOKS.velvet.main).getHex());
  });

  it('draws less from further away and gives the mesh back its material', () => {
    const mesh = ball(), before = mesh.material, fur = new FurCoat(mesh, { groom, tier: 'high', limits: { strands: 1000 }, near: 1 }), far = new PerspectiveCamera(30, 1, 0.1, 500);
    fur.update(0.016, camera);
    const close = fur.triangles;
    far.position.z = 4;
    far.updateMatrixWorld();
    fur.update(0.016, far);
    expect(fur.triangles).toBeLessThan(close / 4);
    far.position.z = 40;
    far.updateMatrixWorld();
    fur.update(0.016, far);
    expect(fur.triangles).toBe(mesh.geometry.index!.count / 3);
    expect(mesh.children.length).toBeGreaterThan(0);
    fur.dispose();
    expect(mesh.material).toBe(before);
    expect(mesh.children.length).toBe(0);
    expect(mesh.geometry.getAttribute('position').count).toBeGreaterThan(0);
  });

  it('grows an undercoat of its own on strong machines, and shares the strands out', () => {
    const fur = new FurCoat(ball(), { groom, tier: 'high', limits: { strands: 300, under: 700 }, near: 2 }), far = new PerspectiveCamera(30, 1, 0.1, 50);
    fur.update(0.016, camera);
    const count = (m: Mesh | null): number => (m!.geometry as InstancedBufferGeometry).instanceCount;
    expect([count(fur.strands), count(fur.undercoat)]).toEqual([300, 700]);
    // Each its own part of the roots, none twice.
    const of = (m: Mesh | null): Float32Array => m!.geometry.getAttribute('furPlace').array as Float32Array;
    expect(of(fur.strands).length + of(fur.undercoat).length).toBe(fur.roots.place.length);
    expect(of(fur.undercoat)[0]).toBe(fur.roots.place[1200]);
    far.position.z = 5;
    far.updateMatrixWorld();
    fur.update(0.016, far);
    expect(count(fur.strands) / count(fur.undercoat)).toBeCloseTo(3 / 7, 1);
    expect(count(fur.undercoat)).toBeLessThan(300);
    // A number of strands of one's own is that number.
    expect(new FurCoat(ball(), { groom, tier: 'high', limits: { strands: 500 } }).undercoat).toBeNull();
  });

  it('takes no harm from numbers that are none', () => {
    const fur = new FurCoat(ball(), { groom, tier: 'phone', limits: { strands: 100 } }), at = new Vector3(0, 0, 0.2);
    fur.wet = Number.NaN;
    fur.update(Number.NaN, camera);
    fur.update(-1, camera);
    expect(fur.time).toBe(0);
    expect(fur.brush(new Vector3(Number.NaN, 0, 0), new Vector3(1, 0, 0), { radius: 0.1 })).toBe(0);
    expect(fur.brush(at, new Vector3(Number.NaN, 0, 0), { radius: 0.1 })).toBe(0);
    expect(fur.brush(at, new Vector3(Infinity, 0, 0), { radius: 0.1 })).toBe(0);
    expect(fur.brush(at, new Vector3(1, 0, 0), { radius: 0.1, pressure: Number.NaN })).toBe(0);
    for (let i = 0; i < fur.field.points; i++) expect(fur.brushed(i).every((v) => v === 0)).toBe(true);
  });

  it('says so when there are more bones than a uniform buffer holds', () => {
    const g = new SphereGeometry(0.2, 8, 6), count = g.getAttribute('position').count, bones = Array.from({ length: 129 }, () => new Bone()), weight = new Float32Array(count * 4).map((_, i) => (i % 4 ? 0 : 1));
    g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(count * 4), 4));
    g.setAttribute('skinWeight', new BufferAttribute(weight, 4));
    const mesh = new SkinnedMesh(g);
    mesh.bind(new Skeleton(bones));
    expect(() => new FurCoat(mesh, { groom, tier: 'phone' })).toThrow(/bones/);
  });

  it('takes a mesh without an index', () => {
    const g = new BufferGeometry().copy(new SphereGeometry(0.2, 12, 8).toNonIndexed()), fur = new FurCoat(new Mesh(g), { groom, tier: 'phone', limits: { strands: 100 } });
    fur.update(0.016, camera);
    expect(fur.roots.count).toBe(100);
    expect(fur.hit(new Ray(new Vector3(0.01, 0.01, 2), new Vector3(0, 0, -1)))).not.toBeNull();
  });
});

describe('motion vectors', () => {
  it('know where strands, layers and drops stood in the last frame', () => {
    for (const tier of ['phone', 'ultra'] as const) {
      const mesh = new Mesh(new SphereGeometry(0.2, 12, 8)), coat = new FurCoat(mesh, { tier, limits: { strands: 60, under: 20 }, groom: (_p, _n, o) => { o.length = 0.03; } });
      const parts = [coat.strands, coat.undercoat, coat.shells, coat.drops].filter((m) => m !== null), scene = new Scene().add(mesh);
      expect(parts.length).toBe(tier === 'phone' ? 4 : 3);
      for (const part of parts) for (const backend of ['wgsl', 'glsl'] as const) {
        expect(previousIsPlaced(buildNodeMaterial(part, scene, new PerspectiveCamera(), backend, { velocity: true }).vertex), `${part.name} ${backend}`).toBe(true);
      }
      coat.dispose();
    }
  });
});
