/**
 * Building wall breach scars, drawn by the facade shaders themselves — 1:1 port of Original Curbside's
 * `render/breachScars.ts` (slot bookkeeping, `BREACH_FRAGMENT_GLSL`) onto TSL.
 *
 * No mesh and no draw call of their own: lit like the wall (sun, shadows, street lamps, bloom), wrapping round a
 * corner with no z-fighting. Each sim breach slot (`src/world/breaches.ts`) is a shader slot of two vec4s:
 * A = centre on the face plane and radius (0 = not drawn); B = side (+ 4 when rich, + 8 × district), depth, seed,
 * birth time (`worldLight.time`). The presenter keeps the newest `cap` drawn (a per-style budget); `count` bounds
 * the shader's loop.
 *
 * Fresnel differences, all in how, not what, is drawn: the original's per-building vertex mask (its buildings are
 * instanced boxes) is a per-fragment box test here (the city's walls are merged meshes); the building's district
 * (the core's colour and the floor height of the cut slabs) rides in the slot (B.x) instead of an instance
 * attribute; and the colour / glow / normal edits come back from one function as affine maps (`x·a + b`) the three
 * material slots apply, exact for one crater and for craters that don't overlap (merging keeps them apart).
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, cameraPosition, cameraViewMatrix, dot, float, floor, Fn, fwidth, If, int, ivec2, length, Loop, Break, Continue,
  mat4, max, min, mix, normalize, normalWorldGeometry, positionWorld, select, sin, smoothstep, sqrt, step, uint, uniform,
  uniformArray, uvec2, vec2, vec3, vec4, vertexColor,
} from 'three/tsl';
import { fx } from '../webgpu/core/shaderfx';
import { MAX_BREACHES, BREACH_DISTRICTS, type BreachDistrict } from './breaches';
import { NOISE_SIZE, worldLight } from './worldLight';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Each district's floor height (original `world/districts.ts` floorHeight), m: the slabs cut through a breach. */
export const BREACH_FLOOR_HEIGHT: Readonly<Record<BreachDistrict, number>> = {
  downtown: 3.2,
  oldtown: 3,
  arts: 3.1,
  industrial: 4.2,
  residential: 2.9,
};

export interface BreachUniformValues {
  a: Float32Array;
  b: Float32Array;
  n: number;
}

const aValues = Array.from({ length: MAX_BREACHES }, () => new THREE.Vector4());
const bValues = Array.from({ length: MAX_BREACHES }, () => new THREE.Vector4());

/** The facade shaders' breach uniforms (shared by reference, like `worldLight`). */
export const breachUniforms = {
  /** Per slot: centre on the face (x, y, z) and radius (0 = not drawn). */
  a: uniformArray(aValues, 'vec4'),
  aValues,
  /** Per slot: side (+ 4 rich, + 8 × district), depth, seed, birth time. */
  b: uniformArray(bValues, 'vec4'),
  bValues,
  /** One past the highest drawn slot (0: no scar, the shader skips everything). */
  count: uniform(0, 'int'),
};

/** The bookkeeping's view of the uniforms (plain arrays, so it's unit-testable without a renderer). */
export interface BreachSlotsOut {
  setA(i: number, x: number, y: number, z: number, w: number): void;
  setAw(i: number, w: number): void;
  getAw(i: number): number;
  setB(i: number, x: number, y: number, z: number, w: number): void;
  getBx(i: number): number;
  setBx(i: number, x: number): void;
  setCount(n: number): void;
}

/** The shared uniforms as `BreachSlotsOut`. */
export const breachUniformSlots: BreachSlotsOut = {
  setA: (i, x, y, z, w) => void aValues[i].set(x, y, z, w),
  setAw: (i, w) => void (aValues[i].w = w),
  getAw: (i) => aValues[i].w,
  setB: (i, x, y, z, w) => void bValues[i].set(x, y, z, w),
  getBx: (i) => bValues[i].x,
  setBx: (i, x) => void (bValues[i].x = x),
  setCount: (n) => void (breachUniforms.count.value = n),
};

/** Plain arrays standing in for the uniforms (tests). */
export function plainBreachSlots(): BreachSlotsOut & { a: Float32Array; b: Float32Array; n: number } {
  const o = {
    a: new Float32Array(MAX_BREACHES * 4),
    b: new Float32Array(MAX_BREACHES * 4),
    n: 0,
    setA: (i: number, x: number, y: number, z: number, w: number) => o.a.set([x, y, z, w], i * 4),
    setAw: (i: number, w: number) => void (o.a[i * 4 + 3] = w),
    getAw: (i: number) => o.a[i * 4 + 3],
    setB: (i: number, x: number, y: number, z: number, w: number) => o.b.set([x, y, z, w], i * 4),
    getBx: (i: number) => o.b[i * 4],
    setBx: (i: number, x: number) => void (o.b[i * 4] = x),
    setCount: (n: number) => void (o.n = n),
  };
  return o;
}

/** B.x for a slot: the side, + 4 when rich, + 8 × the district's index. */
export function breachCode(side: number, rich: boolean, district: BreachDistrict): number {
  return side + (rich ? 4 : 0) + 8 * Math.max(0, BREACH_DISTRICTS.indexOf(district));
}

export class BreachScars {
  /** Each slot's radius while hidden by the cap (it comes back if the cap grows). */
  private readonly radius = new Float32Array(MAX_BREACHES);
  /** Write order per slot; 0 = empty. */
  private readonly serial = new Float64Array(MAX_BREACHES);
  private next = 1;
  private cap = MAX_BREACHES;
  private shown = 0;

  constructor(private readonly u: BreachSlotsOut = breachUniformSlots) {}

  /** Scars drawn now. */
  get visible(): number {
    return this.shown;
  }

  /** Slot `i` is drawn. */
  isVisible(i: number): boolean {
    return this.u.getAw(i) > 0;
  }

  /** A breach (or a merge: the same slot, rewritten in place, its hot rim relit). */
  write(slot: number, x: number, y: number, z: number, radius: number, side: number, depth: number, seed: number, rich: boolean, birth: number, district: BreachDistrict = 'downtown'): void {
    this.u.setA(slot, x, y, z, 0);
    this.u.setB(slot, breachCode(side, rich, district), depth, seed, birth);
    this.radius[slot] = radius;
    this.serial[slot] = this.next++;
    this.apply();
  }

  /** At most `cap` scars drawn: the oldest hide first; the newest always shows. */
  setCap(cap: number): void {
    const c = Math.max(1, Math.min(MAX_BREACHES, Math.floor(cap)));
    if (c === this.cap) return;
    this.cap = c;
    this.apply();
  }

  /** A style change: every scar takes the rich (desktop) or flat look. */
  restyle(rich: boolean): void {
    for (let i = 0; i < MAX_BREACHES; i++) {
      if (this.serial[i] === 0) continue;
      const code = this.u.getBx(i);
      const d = Math.floor(code / 8);
      const rem = code - d * 8;
      this.u.setBx(i, d * 8 + (rem >= 4 ? rem - 4 : rem) + (rich ? 4 : 0));
    }
  }

  clear(): void {
    for (let i = 0; i < MAX_BREACHES; i++) {
      this.u.setA(i, 0, 0, 0, 0);
      this.u.setB(i, 0, 0, 0, 0);
    }
    this.radius.fill(0);
    this.serial.fill(0);
    this.next = 1;
    this.apply();
  }

  /** Draw the newest `cap` (by write order) and point the count past the highest drawn slot. */
  private apply(): void {
    let top = 0;
    let shown = 0;
    for (let i = 0; i < MAX_BREACHES; i++) {
      const s = this.serial[i];
      let newer = 0;
      if (s > 0) for (let j = 0; j < MAX_BREACHES; j++) if (this.serial[j] > s) newer++;
      const draw = s > 0 && newer < this.cap;
      this.u.setAw(i, draw ? this.radius[i] : 0);
      if (draw) {
        shown++;
        top = i + 1;
      }
    }
    this.u.setCount(top);
    this.shown = shown;
  }
}

// ---- The shader (original BREACH_FRAGMENT_GLSL) ----

/**
 * `ubNoise` at an explicit LOD (the crater loop is non-uniform control flow: no implicit derivatives there). Inline:
 * a layout function's code is cached across materials, whose texture and uniform names differ.
 */
function bNoise(p: N): N {
  const i = floor(p);
  const f = p.sub(i);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return (worldLight.noise as N).sample(i.add(u).add(0.5).mul(1 / NOISE_SIZE)).level(float(0)).r;
}

/** `ubHash`: a floored lattice point through one PCG round, 0..1. */
const bHash = Fn(([p]: [N]) => {
  const q = uvec2(ivec2(p).add(ivec2(1048576, 1048576))).toVar();
  const v = q.x.mul(uint(1597334677)).bitXor(q.y.mul(uint(3812015801)));
  const state = v.mul(uint(747796405)).add(uint(2891336453)).toVar();
  const word = state.shiftRight(state.shiftRight(uint(28)).add(uint(4))).bitXor(state).mul(uint(277803737)).toVar();
  return float(word.shiftRight(uint(22)).bitXor(word)).mul(1 / 4294967296);
}).setLayout({ name: 'feBreachHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

/** `ubBand`: 1 between a and b, anti-aliased by w. */
function band(x: N, a: N, b: N, w: N): N {
  return smoothstep(a.sub(w), a.add(w), x).sub(smoothstep(b.sub(w), b.add(w), x));
}

/**
 * Every crater on the fragment at `wp` (a wall: |geometry normal.y| < 0.5), `px` its pixel footprint (m): the
 * original `breachSurface` as three affine maps, columns (colour b, colour a), (glow b, glow a), (normal b, normal a),
 * (unused): `col' = col·a + b`, `glow' = glow·a + b`, `nW' = normalize(nW·a + b)`. Inline (no `setLayout`): it
 * reads uniforms and a texture, and a layout function's generated code is shared by every material, whose uniform
 * names differ.
 */
const breachMaps = Fn(([wp, ng, px]: [N, N, N]) => {
  const colB = vec3(0).toVar();
  const colA = float(1).toVar();
  const glowB = vec3(0).toVar();
  const glowA = float(1).toVar();
  const nB = vec3(0).toVar();
  const nA = float(1).toVar();
  If(breachUniforms.count.greaterThan(0).and(abs(ng.y).lessThan(0.5)), () => {
    const soot = float(0).toVar();
    const holes = float(0).toVar();
    const embers = vec3(0).toVar();
    Loop(MAX_BREACHES, ({ i }: { i: N }) => {
      If(i.greaterThanEqual(breachUniforms.count), () => {
        Break();
      });
      const a = (breachUniforms.a.element(i) as N).toVar();
      If(a.w.lessThanEqual(0), () => {
        Continue();
      });
      // The original vertex mask's box: the crater and the soot above it.
      const h = a.w.mul(3.2).add(0.3);
      const out = wp.x.lessThan(a.x.sub(h)).or(wp.x.greaterThan(a.x.add(h))).or(wp.z.lessThan(a.z.sub(h))).or(wp.z.greaterThan(a.z.add(h)))
        .or(wp.y.lessThan(a.y.sub(a.w.mul(1.5)))).or(wp.y.greaterThan(a.y.add(a.w).add(7.5)));
      If(out, () => {
        Continue();
      });
      const b = (breachUniforms.b.element(i) as N).toVar();
      const dist = floor(b.x.mul(0.125)).toVar();
      const rem = b.x.sub(dist.mul(8)).toVar();
      const rich = rem.greaterThan(3.5);
      const side = select(rich, rem.sub(4), rem);
      const n = select(side.lessThan(0.5), vec3(0, 0, -1), select(side.lessThan(1.5), vec3(1, 0, 0), select(side.lessThan(2.5), vec3(0, 0, 1), vec3(-1, 0, 0)))).toVar();
      const t = vec3(n.z.negate(), 0, n.x).toVar();
      const r = a.w;
      const depth = b.y;
      const seed = b.z;
      // What the wall is made of under its face, by district (linear): concrete, render over block, block, brick.
      const core = select(dist.lessThan(0.5), vec3(0.29, 0.285, 0.27), select(dist.lessThan(1.5), vec3(0.3, 0.1, 0.06),
        select(dist.lessThan(2.5), vec3(0.42, 0.39, 0.34), select(dist.lessThan(3.5), vec3(0.14, 0.145, 0.15), vec3(0.3, 0.1, 0.06))))).toVar();
      const floorH = select(dist.lessThan(0.5), float(BREACH_FLOOR_HEIGHT.downtown), select(dist.lessThan(1.5), float(BREACH_FLOOR_HEIGHT.oldtown),
        select(dist.lessThan(2.5), float(BREACH_FLOOR_HEIGHT.arts), select(dist.lessThan(3.5), float(BREACH_FLOOR_HEIGHT.industrial), float(BREACH_FLOOR_HEIGHT.residential))))).toVar();
      // Face space: along the face, up, into the wall.
      const dv = wp.sub(a.xyz).toVar();
      const f = vec3(dot(dv, t), dv.y, dot(dv, n).negate()).toVar();
      If(f.z.lessThan(-0.05), () => {
        Continue(); // a neighbour's face across an alley
      });
      const axes = vec3(r, r.mul(0.85), depth).toVar();
      const q = f.div(axes).toVar();
      const dir = normalize(q.xy.add(vec2(1e-4, 0))).toVar();
      const rim = float(1).add(bNoise(dir.mul(2.2).add(seed.mul(61))).sub(0.5).mul(0.3)).add(bNoise(dir.mul(7).add(seed.mul(23))).sub(0.5).mul(0.14)).toVar();
      const e = length(q).toVar();
      const aa = px.div(r).add(0.004).toVar();

      // Soot from the blast's smoke: round the crater and stretched up the wall.
      const sq = vec2(
        f.x.div(r.mul(select(rich, float(2.6), float(1.6)))),
        select(f.y.greaterThan(0), f.y.div(r.add(select(rich, float(7), float(4.4)))), f.y.div(r.mul(select(rich, float(1.5), float(1.25))))),
      );
      const sn = bNoise(vec2(f.x.mul(1.1), f.y.mul(0.45)).add(seed.mul(37)));
      soot.assign(max(soot, float(1).sub(smoothstep(0.3, 1, length(sq).add(sn.sub(0.5).mul(0.4)))).mul(step(f.z, 0.3)).mul(select(rich, float(1), float(0.85)))));
      If(e.greaterThan(rim.add(0.6)), () => {
        Continue();
      });

      const hole = float(1).sub(smoothstep(rim.sub(aa), rim.add(aa), e)).toVar();
      const grit = bNoise(f.xy.mul(4).add(seed.mul(11))).toVar();
      // The broken edge in bits, not a ring, chunky along the lower lip.
      const lower = float(1).sub(smoothstep(-0.6, 0.1, q.y)).toVar();
      const lipW = float(0.18).add(select(rich, float(0.34), float(0.2)).mul(lower)).div(r).toVar();
      const lip = band(e, rim, rim.add(lipW.mul(float(0.6).add(bNoise(dir.mul(11).add(seed.mul(7))).mul(0.8)))), aa).mul(float(1).sub(hole)).toVar();
      lip.mulAssign(smoothstep(0.4, 0.6, bNoise(dir.mul(5).add(seed.mul(3))).mul(0.6).add(grit.mul(0.5))));

      // The flat bowl: the lower half faces up (lit, and toward the camera), the upper back is in shadow.
      const d01 = clamp(float(1).sub(e.div(rim)), 0, 1).toVar();
      const off = t.mul(q.x).add(vec3(0, q.y.div(0.85), 0));
      const cn = normalize(n.mul(d01.mul(0.9).add(0.35)).sub(off.mul(0.9))).toVar();
      const back = smoothstep(-0.1, 0.7, q.y);
      const ic = core.mul(mix(mix(float(0.9), float(0.78), d01), mix(float(0.62), float(0.2), d01), back)).mul(grit.mul(0.4).add(0.8)).toVar();
      const ig = vec3(0).toVar();
      If(rich, () => {
        // Into the cavity: the far root of the view ray through q in the ellipsoid, with the rim's broad shape only.
        const rimC = float(1).add(bNoise(dir.mul(2.2).add(seed.mul(61))).sub(0.5).mul(0.3));
        const vd = normalize(wp.sub(cameraPosition)).toVar();
        const D = vec3(dot(vd, t), vd.y, dot(vd, n).negate()).div(axes).toVar();
        const A = dot(D, D);
        const B = dot(q, D);
        const C = dot(q, q).sub(rimC.mul(rimC));
        const s = B.negate().add(sqrt(max(B.mul(B).sub(A.mul(C)), 0))).div(A);
        const hh = q.add(D.mul(s)).toVar();
        const hm = hh.mul(axes).toVar();
        const g = hh.negate().div(axes);
        // Half way back to the wall's normal: the bowl's own slope, without radial streaks.
        cn.assign(normalize(mix(n, normalize(t.mul(g.x).add(vec3(0, g.y, 0)).sub(n.mul(g.z))), 0.55)));
        const hd = clamp(hm.z.div(depth), 0, 1).toVar();
        // Floor slabs cut through, the rooms between them dark; rebar ends near the edge.
        const hy = a.y.add(hm.y).toVar();
        const fyIn = hy.add(0.15);
        const fy = fyIn.sub(floorH.mul(floor(fyIn.div(floorH)))).toVar();
        const slab = float(1).sub(smoothstep(0.24, 0.34, min(fy, floorH.sub(fy)))).mul(step(0.6, hy)).toVar();
        const rebar = step(0.86, bHash(floor(vec2(hm.x, hy).mul(7)).add(seed.mul(97)))).mul(float(1).sub(hd)).mul(float(1).sub(slab));
        const hg = bNoise(hm.xy.mul(5).add(seed.mul(13))).toVar();
        const icR = mix(core.mul(0.55), core.mul(1.25), slab).mul(mix(float(1), float(0.3), hd.mul(float(1).sub(slab)))).mul(hg.mul(0.5).add(0.75)).toVar();
        icR.assign(mix(icR, vec3(0.16, 0.07, 0.035), rebar));
        // Occluded: a hole is darker than the wall round it, most at its middle.
        icR.mulAssign(mix(float(0.5), float(0.9), float(1).sub(d01)));
        ic.assign(icR);
        // A faint room light deep in the middle at full night only; the broken edges glow hot for a few seconds.
        ig.assign(vec3(1.0, 0.55, 0.25).mul(0.12).mul(smoothstep(0.8, 1, worldLight.night)).mul(smoothstep(0.7, 0.9, hd)).mul(smoothstep(0.4, 0.8, d01))
          .mul(float(1).sub(slab)).mul(hg.mul(0.6).add(0.7)));
        const age = worldLight.time.sub(b.w).toVar();
        const hot = float(1).sub(smoothstep(0, 3, age)).toVar();
        ig.addAssign(vec3(1.0, 0.35, 0.08).mul(hot).mul(hot).mul(float(1).sub(smoothstep(0, 0.35, d01)).mul(2.2).add(hd.mul(0.6))).mul(hg.mul(0.8).add(0.6)));
        // Embers in a few patches along the edge (mostly the lower lip), flickering, until well after the dust (~7 s).
        const ember = float(1).sub(smoothstep(1.5, 7.5, age)).mul(band(e, rim.sub(0.15), rim.add(lipW), aa)).toVar();
        ember.mulAssign(smoothstep(0.5, 0.72, bNoise(dir.mul(2.5).add(seed.mul(17)))).mul(lower.mul(0.7).add(0.3)));
        If(ember.greaterThan(0), () => {
          const cell = floor(f.xy.mul(8)).toVar();
          const spark = step(0.75, bHash(cell.add(seed.mul(53))));
          embers.addAssign(vec3(1.0, 0.38, 0.08).mul(3).mul(ember).mul(spark).mul(sin(worldLight.time.mul(9).add(bHash(cell.add(7)).mul(40))).mul(0.35).add(0.65)));
        });
      });
      // col = mix(col, ic, hole); glow = glow·(1 − hole) + ig·hole; nW = normalize(mix(nW, cn, hole)).
      const keep = float(1).sub(hole);
      colA.mulAssign(keep);
      colB.assign(colB.mul(keep).add(ic.mul(hole)));
      glowA.mulAssign(keep);
      glowB.assign(glowB.mul(keep).add(ig.mul(hole)));
      nA.mulAssign(keep);
      nB.assign(nB.mul(keep).add(cn.mul(hole)));
      holes.assign(max(holes, hole));
      // The broken edge: pale chipped wall material just outside the hole.
      const l9 = lip.mul(0.9);
      colA.mulAssign(float(1).sub(l9));
      colB.assign(colB.mul(float(1).sub(l9)).add(core.mul(grit.mul(0.6).add(lower.mul(0.6)).add(1.6)).mul(l9)));
      glowA.mulAssign(float(1).sub(lip));
      glowB.mulAssign(float(1).sub(lip));
    });
    // Soot is on the wall's face: barely inside the hole.
    const s9 = float(1).sub(soot.mul(float(1).sub(holes.mul(0.85))).mul(0.9));
    colA.mulAssign(s9);
    colB.mulAssign(s9);
    glowA.mulAssign(s9);
    glowB.assign(glowB.mul(s9).add(embers));
  });
  return mat4(vec4(colB, colA), vec4(glowB, glowA), vec4(nB, nA), vec4(0));
});

/** The feature id `addBreaches` adds. */
export const BREACH_FEATURE = 'breach-scars';

/**
 * Wall breaches on a facade material (`vertexColors` walls): the craters' colour, glow and bent normals, read from
 * `breachUniforms`. Add before the material first compiles (and before `addWorldLight`, so the lamps light the
 * crater's own colour and normal, as the original). Idempotent.
 */
export function addBreaches(material: THREE.NodeMaterial): void {
  const set = fx(material);
  if (set.has(BREACH_FEATURE)) return;
  const wp = positionWorld;
  const ng = normalWorldGeometry;
  const fw = fwidth(positionWorld) as N;
  const maps = breachMaps(wp, ng, max(max(fw.x, fw.y), fw.z)) as N;
  const usesVertexColors = (material as THREE.Material & { vertexColors?: boolean }).vertexColors === true;
  set.add({
    id: BREACH_FEATURE,
    shape: usesVertexColors ? 'vc' : 'plain',
    slots: {
      color: (prev) => {
        const m = maps.element(int(0)) as N;
        // The slot is before the vertex colour multiplies in: the crater's own colour is divided by it.
        const add = usesVertexColors ? m.xyz.div(max(vertexColor().rgb as N, vec3(1e-3))) : m.xyz;
        return vec4((prev as N).rgb.mul(m.w).add(add), (prev as N).a) as N;
      },
      emissive: (prev) => {
        const m = maps.element(int(1)) as N;
        return (prev as N).mul(m.w).add(m.xyz) as N;
      },
      normal: (prev) => {
        const m = maps.element(int(2)) as N;
        const bView = (cameraViewMatrix as N).mul(vec4(m.xyz, 0)).xyz;
        return normalize((prev as N).mul(m.w).add(bView)) as N;
      },
    },
  });
}
