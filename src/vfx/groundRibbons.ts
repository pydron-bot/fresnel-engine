/**
 * Stitched ground ribbons (1:1 original Curbside `render/fxDecals.ts`'s ribbon ring, on TSL): tyre skid marks
 * (a dark ribbon with tread grooves across and patchy wear along), brown ruts of churned ground off the tarmac, and
 * pale metal scrapes. Every mark is a quad in ONE ring-buffered geometry — one draw call for all of them — whose
 * vertices carry their birth time, lifetime, opacity and kind; the shader fades each over the last 40% of its life
 * and collapses expired quads, so nothing is touched per frame except new quads (uploaded as a range). The layer is
 * hidden (no draw) once the last mark has expired. Consecutive segments of a {@link SkidTrail} share their edges, so
 * a ribbon is continuous with no overlapping joints.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, Discard, dot, float, floor, fract, Fn, mix, positionLocal, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';

/** Ribbon looks, drawn analytically in the shader (the original `DECAL` ids). */
export const RIBBON = {
  /** Tyre rubber: a dark ribbon with tread streaks (uv.x across, uv.y metres along). */
  skid: 0,
  /** Metal scrape: a pale scratch line. */
  scuff: 3,
  /** Tyres through gravel or dirt: a brown rut of churned ground, no tread. */
  rut: 6,
  /** Tyres that come out of water: a damp track, dark in any light. */
  wet: 7,
} as const;
export type RibbonKind = (typeof RIBBON)[keyof typeof RIBBON];

/** The original's ring size (oldest overwritten first). */
export const RIBBON_QUADS = 2400;
/** Height above the ground under the mark, m. */
const LIFT = 0.018;

/** Where ribbon segments go (a {@link GroundRibbons}, or a recorder in tests). */
export interface RibbonSink {
  /**
   * A ribbon segment from edge (ax, az)–(bx, bz) at the start to (cx, cz)–(dx, dz) at the end (a = start left,
   * b = start right, c = end right, d = end left). v0 / v1: the distance along the ribbon (m) at each end.
   */
  segment(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number, v0: number, v1: number, opacity: number, life: number, kind?: RibbonKind): void;
}

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function hash(p: N): N {
  const q: N = fract(p.mul(vec2(123.34, 456.21))).toVar();
  q.addAssign(dot(q, q.add(45.32)) as N);
  return fract(q.x.mul(q.y));
}

function noise(p: N): N {
  const i: N = floor(p);
  const f0: N = fract(p);
  const f: N = f0.mul(f0).mul(float(3).sub(f0.mul(2)));
  return mix(mix(hash(i), hash(i.add(vec2(1, 0))), f.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), f.x), f.y);
}

export class GroundRibbons implements RibbonSink {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicNodeMaterial;
  /** Night 0..1 (scrapes are bare metal: they dim unlit at night). */
  readonly night = uniform(0);
  private readonly time = uniform(0);
  private readonly pos: Float32Array;
  private readonly uv: Float32Array;
  private readonly data: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly uvAttr: THREE.BufferAttribute;
  private readonly dataAttr: THREE.BufferAttribute;
  private next = 0;
  private dirtyMin = Infinity;
  private dirtyMax = -1;
  private clock = 0;
  private until = 0;
  /** 6.17: the live marks' bounds (grown as they're written, refitted to the live ones every second). */
  private readonly bMin = new THREE.Vector3(Infinity, Infinity, Infinity);
  private readonly bMax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  private boundsDirty = false;
  private refitAt = 0;
  /** Ground height under a ribbon (set by the game; flat 0 by default). */
  heightAt: (x: number, z: number) => number = () => 0;

  constructor(readonly quads = RIBBON_QUADS) {
    const v = quads * 4;
    this.pos = new Float32Array(v * 3);
    this.uv = new Float32Array(v * 2);
    this.data = new Float32Array(v * 4);
    for (let i = 0; i < v; i++) this.data[i * 4] = -1e6;
    const index = new Uint32Array(quads * 6);
    for (let q = 0; q < quads; q++) {
      const b = q * 4;
      index.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6);
    }
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.uvAttr = new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage);
    this.dataAttr = new THREE.BufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('uv', this.uvAttr);
    geo.setAttribute('aRibbon', this.dataAttr);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    // 6.17: a sphere round the live marks, so the layer is culled when they're all out of view (the original drew it
    // wherever the camera looked: 5k triangles from overhead, none on screen).
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);

    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    // v6.6.2: one pass, not three's two for a transparent double-sided material (marks lying flat on the ground).
    mat.forceSinglePass = true;
    mat.name = 'fe-ground-ribbons';
    mat.fog = false;
    mat.lights = false;
    const d = attribute('aRibbon', 'vec4');
    const age = this.time.sub(d.x);
    const life = d.y;
    const alive = age.greaterThanEqual(0).and(age.lessThanEqual(life));
    // Expired: every corner of the quad on one point (no area, no fragments).
    mat.positionNode = select(alive, positionLocal, vec3(0, -1e4, 0));
    const vAlpha = varying(d.z.mul(float(1).sub(smoothstep(life.mul(0.6), life, age))), 'vRibbonAlpha');
    const vKind = varying(d.w, 'vRibbonKind');
    const vUv = varying(attribute('uv', 'vec2'), 'vRibbonUv');
    const night = this.night;
    mat.colorNode = Fn(() => {
      const x = vUv.x;
      const a = float(0).toVar();
      const col = vec3(0).toVar();
      const skid = vKind.lessThan(0.5);
      const rut = vKind.greaterThan(5.5);
      // Tyre ribbon: soft edges, tread grooves across, patchy along.
      const skidA = smoothstep(0, 0.18, x).mul(smoothstep(1, 0.82, x)).mul(float(0.72).add(sin(x.mul(31.4)).mul(0.28))).mul(float(0.65).add(noise(vec2(x.mul(3), vUv.y.mul(1.7))).mul(0.35)));
      // Rut: churned earth, darker in the middle, ragged along.
      const rutA = smoothstep(0, 0.3, x).mul(smoothstep(1, 0.7, x)).mul(float(0.55).add(noise(vec2(x.mul(5), vUv.y.mul(2.3))).mul(0.45)));
      const rutC = mix(vec3(0.16, 0.11, 0.07), vec3(0.09, 0.06, 0.04), smoothstep(0.3, 0.5, float(1).sub(abs(x.sub(0.5)))));
      // Scrape: bare metal catches the daylight; unlit at night it would glow on the dark road.
      const scuffA = smoothstep(0, 0.35, x).mul(smoothstep(1, 0.65, x)).mul(float(0.6).add(noise(vec2(x.mul(4), vUv.y.mul(6))).mul(0.4)));
      const scuffC = vec3(0.62, 0.6, 0.56).mul(float(1).sub(night.mul(0.75)));
      // Damp: soft across, blotted along where the water ran out of the tread.
      const wetA = smoothstep(0, 0.4, x).mul(smoothstep(1, 0.6, x)).mul(float(0.4).add(noise(vec2(x.mul(2), vUv.y.mul(1.1))).mul(0.5)));
      const damp = vKind.greaterThan(6.5);
      a.assign(select(skid, skidA, select(damp, wetA, select(rut, rutA, scuffA))));
      col.assign(select(skid, vec3(0.012, 0.011, 0.01), select(damp, vec3(0.03, 0.02, 0.012), select(rut, rutC, scuffC))));
      const out = a.mul(vAlpha);
      Discard(out.lessThan(0.004));
      return vec4(col, out);
    })();
    mat.opacityNode = float(1);
    this.material = mat;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.renderOrder = -1;
    this.mesh.visible = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.name = 'groundRibbons';
  }

  /** Marks written so far that are still alive (diagnostics). */
  get alive(): number {
    let n = 0;
    for (let q = 0; q < this.quads; q++) {
      const i = q * 16;
      const age = this.clock - this.data[i];
      if (age >= 0 && age <= this.data[i + 1]) n++;
    }
    return n;
  }

  /** Advance the fade clock (game time) and upload new quads. */
  update(dt: number): void {
    this.clock += dt;
    this.time.value = this.clock;
    this.mesh.visible = this.clock < this.until || this.dirtyMax >= 0;
    if (this.mesh.visible && this.clock >= this.refitAt) this.refit();
    if (this.boundsDirty) this.fitSphere();
    if (this.dirtyMax < 0) return;
    for (const attr of [this.posAttr, this.uvAttr, this.dataAttr]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(this.dirtyMin * attr.itemSize, (this.dirtyMax - this.dirtyMin + 1) * attr.itemSize);
      attr.needsUpdate = true;
    }
    this.dirtyMin = Infinity;
    this.dirtyMax = -1;
  }

  segment(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number, v0: number, v1: number, opacity: number, life: number, kind: RibbonKind = RIBBON.skid): void {
    const q = this.next;
    this.next = (this.next + 1) % this.quads;
    const b = q * 4;
    const y = this.heightAt((ax + cx) * 0.5, (az + cz) * 0.5) + LIFT;
    const p = this.pos;
    const o = b * 3;
    p[o] = ax; p[o + 1] = y; p[o + 2] = az;
    p[o + 3] = bx; p[o + 4] = y; p[o + 5] = bz;
    p[o + 6] = cx; p[o + 7] = y; p[o + 8] = cz;
    p[o + 9] = dx; p[o + 10] = y; p[o + 11] = dz;
    const t = this.uv;
    const u = b * 2;
    t[u] = 0; t[u + 1] = v0;
    t[u + 2] = 1; t[u + 3] = v0;
    t[u + 4] = 1; t[u + 5] = v1;
    t[u + 6] = 0; t[u + 7] = v1;
    const dd = this.data;
    for (let k = 0; k < 4; k++) {
      const i = (b + k) * 4;
      dd[i] = this.clock;
      dd[i + 1] = life;
      dd[i + 2] = opacity;
      dd[i + 3] = kind;
    }
    this.dirtyMin = Math.min(this.dirtyMin, b);
    this.dirtyMax = Math.max(this.dirtyMax, b + 3);
    this.until = Math.max(this.until, this.clock + life);
    for (let k = 0; k < 12; k += 3) this.grow(p[o + k], p[o + k + 1], p[o + k + 2]);
  }

  private grow(x: number, y: number, z: number): void {
    const a = this.bMin, b = this.bMax;
    if (x < a.x) a.x = x; if (y < a.y) a.y = y; if (z < a.z) a.z = z;
    if (x > b.x) b.x = x; if (y > b.y) b.y = y; if (z > b.z) b.z = z;
    this.boundsDirty = true;
  }

  /** Bounds of the live marks only (expired ones stop stretching the sphere): once a second, ~2400 quads. */
  private refit(): void {
    this.refitAt = this.clock + 1;
    this.bMin.set(Infinity, Infinity, Infinity);
    this.bMax.set(-Infinity, -Infinity, -Infinity);
    const d = this.data, p = this.pos;
    for (let q = 0; q < this.quads; q++) {
      const i = q * 16;
      const age = this.clock - d[i];
      if (age < 0 || age > d[i + 1]) continue;
      const o = q * 12;
      for (let k = 0; k < 12; k += 3) this.grow(p[o + k], p[o + k + 1], p[o + k + 2]);
    }
    this.boundsDirty = true;
  }

  private fitSphere(): void {
    this.boundsDirty = false;
    const s = this.mesh.geometry.boundingSphere!;
    if (this.bMin.x > this.bMax.x) { s.center.set(0, 0, 0); s.radius = 0; return; }
    s.center.addVectors(this.bMin, this.bMax).multiplyScalar(0.5);
    s.radius = this.bMin.distanceTo(this.bMax) * 0.5 + 0.5;
  }

  /** Remove every mark (a fresh run). */
  clear(): void {
    for (let i = 0; i < this.quads * 4; i++) this.data[i * 4] = -1e6;
    this.until = 0;
    this.bMin.set(Infinity, Infinity, Infinity);
    this.bMax.set(-Infinity, -Infinity, -Infinity);
    this.boundsDirty = true;
    this.dirtyMin = 0;
    this.dirtyMax = this.quads * 4 - 1;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
