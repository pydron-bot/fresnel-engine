/** `shape.ts` in the shader, line by line: the same land from the same numbers. */
import * as THREE from 'three/webgpu';
import {
  abs, asin, Break, clamp, dot, exp, exp2, float, floor, Fn, If, int, log, Loop, max, min, mix, smoothstep, sqrt, uint, uniformArray, vec3, vec4,
} from 'three/tsl';
import { COAST_OCTAVES, CONTINENT_OCTAVES, FREQUENCY, LAND, LATTICES, latticeBases, latticeIndex, OCTAVES, PLANET_RADIUS, SHARE, type LatticeName } from './shape';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** One place split up for the shader (`latticeBases`), or several, one after the other. */
export class Bases {
  readonly cells: N;
  readonly parts: N;
  private readonly cellVecs: THREE.Vector4[];
  private readonly partVecs: THREE.Vector4[];
  private readonly c = new Float32Array(LATTICES * 4);
  private readonly p = new Float32Array(LATTICES * 4);

  constructor(places = 1) {
    this.cellVecs = Array.from({ length: LATTICES * places }, () => new THREE.Vector4());
    this.partVecs = Array.from({ length: LATTICES * places }, () => new THREE.Vector4());
    this.cells = uniformArray(this.cellVecs, 'vec4');
    this.parts = uniformArray(this.partVecs, 'vec4');
  }

  /** Metres from the planet's middle, in doubles. */
  set(x: number, y: number, z: number, place = 0): void {
    latticeBases(x, y, z, this.c, this.p);
    for (let i = 0; i < LATTICES; i++) {
      this.cellVecs[place * LATTICES + i].fromArray(this.c, i * 4);
      this.partVecs[place * LATTICES + i].fromArray(this.p, i * 4);
    }
  }
}

/** Gradient noise at a cell (whole numbers) and the part within it (0 to 1): its slope in xyz, itself in w. */
export const noiseAt: N = /* @__PURE__ */ (Fn as N)(([cell, f]: [N, N]) => {
  const c = cell.toIVec3().toVar();
  const u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toVar(), g = f.sub(1), w = f.mul(f).mul(g).mul(g).mul(30).toVar();
  const value = float(0).toVar(), slope = vec3(0).toVar();
  for (let i = 0; i < 8; i++) {
    const ox = i & 1, oy = (i >> 1) & 1, oz = i >> 2, mask = int(0xffff);
    const x = uint(c.x.add(ox).bitAnd(mask)), y = uint(c.y.add(oy).bitAnd(mask)), z = uint(c.z.add(oz).bitAnd(mask));
    let h = x.mul(uint(0x8da6b343)).bitXor(y.mul(uint(0xd8163841))).bitXor(z.mul(uint(0xcb1ab31f))).toVar();
    h = h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2c1b3c6d)).toVar();
    h = h.bitXor(h.shiftRight(uint(12))).mul(uint(0x297a2d39)).toVar();
    h = h.bitXor(h.shiftRight(uint(15))).toVar();
    const ten = uint(1023);
    const grad = vec3(float(h.bitAnd(ten)), float(h.shiftRight(uint(10)).bitAnd(ten)), float(h.shiftRight(uint(20)).bitAnd(ten))).div(511.5).sub(1).toVar();
    const d = dot(grad, f.sub(vec3(ox, oy, oz))).toVar();
    const ax = ox ? u.x : float(1).sub(u.x), ay = oy ? u.y : float(1).sub(u.y), az = oz ? u.z : float(1).sub(u.z), a = ax.mul(ay).mul(az).toVar();
    value.addAssign(a.mul(d));
    slope.addAssign(grad.mul(a));
    slope.addAssign(vec3((ox ? w.x : w.x.negate()).mul(ay).mul(az), (oy ? w.y : w.y.negate()).mul(ax).mul(az), (oz ? w.z : w.z.negate()).mul(ax).mul(ay)).mul(d));
  }
  return vec4(slope, value).mul(1.5);
}).setLayout({ name: 'planetNoise', type: 'vec4', inputs: [{ name: 'cell', type: 'vec3' }, { name: 'f', type: 'vec3' }] });

const SHARES: N = /* @__PURE__ */ uniformArray([...SHARE], 'float');

export interface LandNodes {
  height: N;
  slope: N;
  inland: N;
  rugged: N;
  hilly: N;
  warmth: N;
  wet: N;
  dunes: N;
  latitude: N;
  /** The last few octaves seen, -1 to 1: for patchy colours that follow the ground. */
  patch: N;
}

/**
 * The land at `rel` metres from the place the bases were set to; `unit` is the way there from the planet's middle, and
 * `finest` leaves out narrower relief. To be called inside an `Fn`.
 */
export function landNodes(rel: N, unit: N, finest: N, bases: Bases, place: N = int(0)): LandNodes {
  const at = place.mul(LATTICES).toVar();
  const sample = (index: N, frequency: N, shift: N | null = null): N => {
    const q = bases.parts.element(at.add(index)).xyz.add((shift ? rel.add(shift) : rel).mul(frequency)).toVar(), whole = floor(q).toVar();
    return noiseAt(bases.cells.element(at.add(index)).xyz.add(whole), q.sub(whole));
  };
  const named = (name: LatticeName, shift: N | null = null): N => {
    const i = latticeIndex(name);
    return sample(int(i), vec3(FREQUENCY[i * 3], FREQUENCY[i * 3 + 1], FREQUENCY[i * 3 + 2]), shift);
  };
  const warp = vec3(named('warpX').w, named('warpY').w, named('warpZ').w).mul(LAND.warp).toVar();
  const inland = float(LAND.sea).toVar(), a = float(1).toVar();
  for (let o = 0; o < CONTINENT_OCTAVES; o++) {
    inland.addAssign(sample(int(o), float(FREQUENCY[o * 3]), warp).w.mul(0.55 * LAND.gain ** o));
  }
  a.assign(LAND.gain ** CONTINENT_OCTAVES);
  const c = inland, belts = float(1).sub(abs(named('belts', warp).w).mul(2.2)), hilly = named('hilly').w.toVar(), isles = named('isles').w, wetness = named('wet', warp).w.toVar();

  const land = smoothstep(0.005, 0.07, c).toVar(), rugged = smoothstep(0.3, 0.95, belts.add(hilly.mul(0.35))).mul(smoothstep(-0.01, 0.1, c)).toVar();
  const archipelago = smoothstep(0.08, 0.4, isles).mul(smoothstep(-0.36, -0.12, c)).mul(float(1).sub(land)).toVar();
  const latitude = asin(clamp(unit.y, -1, 1)).mul(57.2958).toVar(), far = abs(latitude).toVar();
  const bands = float(0.5).add(latitude.mul(0.1257).cos().mul(0.42)).sub(smoothstep(55, 80, far).mul(0.25));
  const wet = clamp(bands.add(wetness.mul(0.75)).sub(smoothstep(0.1, 0.45, c).mul(0.12)), 0, 1).toVar();
  const dunes = smoothstep(0.1, 0.24, wet).oneMinus().mul(smoothstep(0.02, 0.3, rugged).oneMinus()).mul(smoothstep(0.02, 0.05, c)).mul(smoothstep(34, 46, far).oneMinus()).toVar();

  const bold = smoothstep(-0.1, 0.3, hilly).toVar(), shore = max(max(mix(0.1, 0.8, bold), smoothstep(0, mix(0.07, 0.02, bold), abs(c))), archipelago);
  const hills = smoothstep(-0.2, 0.45, hilly).mul(dunes.mul(0.7).oneMinus()).mul(LAND.hill - LAND.plain).add(LAND.plain);
  const tall = max(mix(hills, LAND.mountain, rugged).mul(shore).mul(mix(mix(0.3, 1, bold), 1, land)), archipelago.mul(LAND.isle)).toVar();
  const sharp = clamp(float(0.25).add(rugged.mul(0.75)).add(archipelago.mul(0.4)), 0, 1).toVar(), rise = land.mul(0.3).add(0.1);
  const g = vec3(0).toVar(), gc = vec3(0).toVar(), sum = float(0).toVar(), patch = float(0).toVar();
  Loop({ start: int(CONTINENT_OCTAVES), end: int(OCTAVES) }, ({ i }: { i: N }) => {
    const frequency = exp2(float(i)).mul(FREQUENCY[0]).toVar(), wide = float(1).div(frequency).toVar();
    If(wide.lessThanEqual(finest), () => { Break(); });
    const seen = smoothstep(finest, finest.mul(2).add(1e-6), wide).toVar();
    const n4 = sample(i, frequency).toVar(), v = n4.w.toVar(), d = n4.xyz.mul(frequency).toVar();
    const r = sqrt(v.mul(v).add(0.004)).toVar(), ridge = float(0.42).sub(r.mul(1.25)), dr = v.mul(-1.25).div(r);
    const n = mix(v, ridge, sharp), dn = mix(float(1), dr, sharp);
    const k = SHARES.element(i).mul(seen).div(dot(g, g).mul(LAND.shed).add(1)).toVar();
    sum.addAssign(k.mul(n));
    patch.assign(mix(patch, patch.mul(0.62).add(v), seen));
    g.addAssign(d.mul(k.mul(dn).mul(tall)));
    If(i.lessThan(int(COAST_OCTAVES)), () => {
      a.mulAssign(1.06);
      const t = a.mul(0.55).mul(seen).toVar();
      c.addAssign(t.mul(v));
      gc.addAssign(d.mul(t));
      a.mulAssign(LAND.gain);
    });
  });
  const fill = exp(sum.sub(LAND.floor).div(LAND.round)).toVar(), soft = rugged.mul(land).toVar();
  sum.assign(mix(sum, log(fill.add(1)).mul(LAND.round).add(LAND.floor), soft));
  g.mulAssign(soft.div(fill.add(1)).oneMinus());
  const island = archipelago.mul(0.8).oneMinus().toVar(), up = c.greaterThan(0), under = min(c.negate(), 0.6);
  const steep = up.select(c.add(0.5).mul(LAND.shelf), float(LAND.shelf * 0.4).add(under.mul(2 * LAND.deep)).mul(island));
  const height = up.select(c.mul(LAND.shelf).mul(c.mul(0.5).add(0.5)), c.mul(LAND.shelf * 0.4).sub(under.mul(under).mul(LAND.deep)).mul(island)).toVar();
  height.addAssign(sum.add(rise.mul(smoothstep(0, 0.05, c))).mul(tall).add(rugged.mul(0.1 * LAND.mountain)).add(archipelago.mul(0.02 * LAND.mountain)));
  g.addAssign(gc.mul(steep));

  If(dunes.greaterThan(0).and(finest.lessThan(700)), () => {
    const seen = dunes.mul(smoothstep(350, 700, finest).oneMinus()).mul(LAND.dune).toVar(), i = latticeIndex('dunes');
    const n4 = named('dunes').toVar(), v = n4.w, r = sqrt(v.mul(v).add(0.0008)).toVar(), k = r.mul(1.6).oneMinus().toVar();
    height.addAssign(seen.mul(k).mul(abs(k)));
    g.addAssign(n4.xyz.mul(vec3(FREQUENCY[i * 3], FREQUENCY[i * 3 + 1], FREQUENCY[i * 3 + 2])).mul(seen.mul(abs(k)).mul(-3.2).mul(v).div(r)));
    If(finest.lessThan(200), () => {
      const small = dunes.mul(smoothstep(100, 200, finest).oneMinus()).mul(LAND.dune * 0.13).toVar(), j = latticeIndex('dunelets'), m4 = named('dunelets').toVar(), q = sqrt(m4.w.mul(m4.w).add(0.0008)).toVar();
      height.addAssign(small.mul(q.mul(1.6).oneMinus()));
      g.addAssign(m4.xyz.mul(vec3(FREQUENCY[j * 3], FREQUENCY[j * 3 + 1], FREQUENCY[j * 3 + 2])).mul(small.mul(-1.6).mul(m4.w).div(q)));
    });
  });

  const e = min(abs(height).div(14), 1).toVar();
  const flat = e.mul(e).mul(e.mul(-2).add(3)).mul(0.86).add(0.14), run = e.mul(e).mul(e.mul(-8).add(9)).mul(0.86).add(0.14);
  g.mulAssign(run);
  height.mulAssign(flat);
  const warmth = float(29).sub(far.div(90).pow(1.7).mul(46)).sub(max(height, 0).mul(0.0062)).add(hilly.mul(3)).add(wetness.mul(3));
  return { height, slope: g, inland: c, rugged, hilly, warmth: warmth.toVar(), wet, dunes, latitude, patch };
}
export { PLANET_RADIUS };
