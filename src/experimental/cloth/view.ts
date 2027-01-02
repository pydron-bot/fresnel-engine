/**
 * Every cloth of a `ClothSim` in one draw (`src/experimental/cloth/view.ts`). The points go to the graphics chip as a
 * small table; the curves between them, the folds' light and the patterns are worked out there. It tells the simulation
 * who is out of sight or far away; those far away go on waving a little, without a step of it.
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, cos, cross, diffuseColor, dot, float, floor, Fn, fract, If, instanceIndex, int, ivec2, length, max, min, mix, mx_noise_float, normalLocal, normalView, normalize, positionGeometry, select, sin, smoothstep, texture, uniform, varying, vec2, vec3,
} from 'three/tsl';
import type { ClothKind, ClothSim } from './sim';

/** TSL graphs mix many node types; checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** `bands` run across, `bars` up and down, `checks` both, `cross` is a flag's. `picture` is a cut out of the view's own. */
export type ClothPattern = 'plain' | 'bands' | 'bars' | 'checks' | 'cross' | 'picture';
const PATTERNS: readonly ClothPattern[] = ['plain', 'bands', 'bars', 'checks', 'cross', 'picture'];

export interface ClothLook {
  /** One to three, taken in turn. */
  colours?: readonly THREE.ColorRepresentation[];
  pattern?: ClothPattern;
  /** How many bands, bars or checks. */
  count?: number;
  /** Where in the view's `picture` this one's is: left, top, width, height, 0 to 1. */
  picture?: readonly [number, number, number, number];
  /** How much light comes through, 0 to 1. */
  thin?: number;
  /** Wind-tear / fray amount (`0` intact, `1` shredded into streaming ribbons along downwind edge). */
  tear?: number;
}
export interface ClothViewOptions {
  /** Pieces drawn for each of the simulation's, each way (default 2). */
  pieces?: number;
  /** Further away than this it isn't simulated, m (default 60). */
  distance?: number;
  /** Up to here with all its points and passes, further off with about a third of the one and half of the other, m (default 18). */
  near?: number;
  /** One picture for all of them, for flags that carry one. */
  picture?: THREE.Texture;
  /** Enable storm tearing/fraying (`alphaTest` cutout + frayed downwind edge). Default false: zero shader change for other callers. */
  tear?: boolean;
}

const LOOKS: Readonly<Record<ClothKind, { colours: readonly number[]; pattern: ClothPattern; count: number; thin: number }>> = {
  flag: { colours: [0x1f4e8c, 0xf2efe6], pattern: 'cross', count: 1, thin: 0.55 },
  washing: { colours: [0xf1eee6], pattern: 'plain', count: 1, thin: 0.5 },
  awning: { colours: [0xb5342c, 0xf0e9da], pattern: 'bars', count: 11, thin: 0.3 },
  sail: { colours: [0x9c3b22], pattern: 'plain', count: 1, thin: 0.4 },
  tarp: { colours: [0x2d5f4c], pattern: 'plain', count: 1, thin: 0.06 },
};

/** Light on cloth: what falls on the other side comes through, in its colour, and where it only grazes the threads scatter some. */
class ClothLight extends THREE.PhysicalLightingModel {
  constructor(private readonly thin: N) { super(); }
  override direct(input: Parameters<THREE.PhysicalLightingModel['direct']>[0], builder: THREE.NodeBuilder): void {
    super.direct(input, builder);
    const { lightDirection, lightColor, reflectedLight } = input as N, side = dot(normalView, lightDirection), graze = float(1).sub(abs(side)), behind = max(side.negate(), 0).add(graze.mul(graze).mul(graze).mul(0.22));
    reflectedLight.directDiffuse.addAssign(lightColor.mul(diffuseColor.rgb).mul(behind.mul(this.thin).mul(1 / Math.PI)));
  }
}
class ClothMaterial extends THREE.MeshStandardNodeMaterial {
  posedNormal: N = null;
  thin: N = null;
  override setupPosition(builder: THREE.NodeBuilder): THREE.Node {
    const p = super.setupPosition(builder);
    if (this.posedNormal) normalLocal.assign(this.posedNormal);
    return p;
  }
  override setupLightingModel(): THREE.PhysicalLightingModel { return new ClothLight(this.thin); }
}

/** Texels of a row before its points: three colours with pattern, count and thinness; its picture; ripple, phase and size; tear and seed. */
const HEAD = 6;

export class ClothView {
  /** Add this to the scene. */
  readonly mesh: THREE.InstancedMesh;
  /** m. */
  distance: number;
  near: number;
  private readonly time = uniform(0);
  private readonly data: Float32Array;
  private readonly table: THREE.DataTexture;
  private readonly row: number;
  private readonly looks = new Map<number, { made: number; look: ClothLook; numbers: number[]; ripple: number; tear: number; at: number; free: Float64Array | null }>();
  private rows = 0;
  private seen = -1;
  private alpha = -1;
  private readonly planes = new THREE.Frustum();
  private readonly eye = new THREE.Vector3();
  private readonly ball = new THREE.Sphere();
  private readonly through = new THREE.Matrix4();

  constructor(readonly sim: ClothSim, options: ClothViewOptions = {}) {
    const nx = sim.columns, ny = sim.rows, pieces = Math.max(1, Math.round(options.pieces ?? 2)), gx = (nx - 1) * pieces, gy = (ny - 1) * pieces;
    this.distance = options.distance ?? 60;
    this.near = options.near ?? 18;
    this.row = HEAD + nx * ny;
    this.data = new Float32Array(this.row * sim.capacity * 4);
    this.table = new THREE.DataTexture(this.data, this.row, sim.capacity, THREE.RGBAFormat, THREE.FloatType);
    this.table.minFilter = this.table.magFilter = THREE.NearestFilter;
    this.table.generateMipmaps = false;
    this.table.needsUpdate = true;

    const pos: number[] = [], index: number[] = [];
    for (let j = 0; j <= gy; j++) for (let i = 0; i <= gx; i++) pos.push(i / gx, j / gy, 0);
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const a = j * (gx + 1) + i, c = a + gx + 1;
      // The squares are cut one way and the other in turn, or every fold would lean the same way.
      if ((i + j) % 2) index.push(a, c, a + 1, a + 1, c, c + 1);
      else index.push(a, c, c + 1, a, c + 1, a + 1);
    }
    const sheet = new THREE.BufferGeometry();
    sheet.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sheet.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    sheet.setIndex(index);

    const rows: N = texture(this.table), texel = (i: N): N => rows.load(ivec2(int(i), int(instanceIndex)));
    const u: N = positionGeometry.x, v: N = positionGeometry.y, fx = u.mul(nx - 1), fy = v.mul(ny - 1), i = min(floor(fx), nx - 2), j = min(floor(fy), ny - 2), s = fx.sub(i), t = fy.sub(j);
    const p = (di: number, dj: number): N => texel(clamp(j.add(dj), 0, ny - 1).mul(nx).add(clamp(i.add(di), 0, nx - 1)).add(HEAD));
    /** A smooth curve through four, and the way it runs. Past an edge it goes on as it came. */
    const curve = (a0: N, b: N, c: N, d0: N, first: N, last: N, w: N): { at: N; way: N } => {
      const a = select(first, b.mul(2).sub(c), a0), d = select(last, c.mul(2).sub(b), d0), m0 = c.sub(a).mul(0.5), m1 = d.sub(b).mul(0.5), w2 = w.mul(w), w3 = w2.mul(w);
      return {
        at: b.mul(w3.mul(2).sub(w2.mul(3)).add(1)).add(m0.mul(w3.sub(w2.mul(2)).add(w))).add(c.mul(w2.mul(3).sub(w3.mul(2)))).add(m1.mul(w3.sub(w2))),
        way: b.sub(c).mul(w2.sub(w).mul(6)).add(m0.mul(w2.mul(3).sub(w.mul(4)).add(1))).add(m1.mul(w2.mul(3).sub(w.mul(2)))),
      };
    };
    const L = i.lessThan(0.5), R = i.greaterThan(nx - 2.5), T = j.lessThan(0.5), B = j.greaterThan(ny - 2.5);
    const lines = [-1, 0, 1, 2].map((dj) => curve(p(-1, dj), p(0, dj), p(1, dj), p(2, dj), L, R, s));
    const spot = curve(lines[0].at, lines[1].at, lines[2].at, lines[3].at, T, B, t), acrossWay = curve(lines[0].way, lines[1].way, lines[2].way, lines[3].way, T, B, t).at;
    const out = normalize(cross(spot.way.xyz, acrossWay.xyz).add(vec3(0, 0, 1e-9))), wave: N = texel(4), free: N = max(spot.at.w, 0);
    // Far away: a ripple that runs from where it is held to where it is loose.
    const beat = free.mul(4.2).sub(this.time.mul(7)).add(wave.y), lift = wave.x.mul(min(free, 1.5)).mul(0.07), ripple = sin(beat).add(sin(beat.mul(1.7).add(v.mul(3))).mul(0.5)).mul(lift);
    const cloth = new ClothMaterial({ roughness: 0.92, side: THREE.DoubleSide });
    cloth.positionNode = spot.at.xyz.add(out.mul(ripple));
    cloth.posedNormal = normalize(out.add(normalize(acrossWay.xyz.add(vec3(1e-6, 0, 0))).mul(cos(beat).mul(wave.x).mul(-0.3))));

    const tearEnabled = options.tear === true;
    const at: N = varying(vec2(u, v)), c0: N = varying(texel(0)), c1: N = varying(texel(1)), c2: N = varying(texel(2)), cut: N = varying(texel(3)), size: N = varying(wave.zw), tearInfo: N = tearEnabled ? varying(texel(5)) : null, picture: N = options.picture ? texture(options.picture, cut.xy.add(cut.zw.mul(at))) : null;
    cloth.thin = c2.w;
    if (tearEnabled) {
      cloth.alphaTest = 0.45;
      cloth.opacityNode = Fn(() => {
        const tearAmt: N = clamp(tearInfo.x, 0, 1);
        const keep = float(1.0).toVar();
        If(tearAmt.greaterThan(0.001), () => {
          // Ragged downwind strips + V-notches torn inward from the loose fly edge (`u = 1`),
          // staying intact right at the mast (`u = 0`).
          const n1 = mx_noise_float(vec3(at.y.mul(9.5), tearInfo.y, 1.3));
          const n2 = mx_noise_float(vec3(at.x.mul(14.0), at.y.mul(22.0), tearInfo.y.add(4.1)));
          const flyLen = float(1.0).sub(tearAmt.mul(0.58)).add(n1.mul(0.24).mul(tearAmt));
          const slitBand = abs(sin(at.y.mul(13.5).add(tearInfo.y.mul(2.1)).add(n2.mul(0.45))));
          const slitStart = float(1.0).sub(tearAmt.mul(0.76));
          const inSlit = at.x.sub(slitStart).div(max(float(0.01), float(1.0).sub(slitStart))).mul(float(1.0).sub(slitBand));
          const shredded = max(at.x.sub(flyLen).mul(6.0), inSlit.sub(0.32).mul(5.0));
          keep.assign(float(1.0).sub(smoothstep(0.0, 0.28, shredded)));
        });
        return keep;
      })();
    }
    cloth.colorNode = Fn(() => {
      const m: N = at.mul(size), kind = c0.w, count = max(c1.w, 1), soft = (x: N): N => x.fwidth().max(1e-4), c: N = c0.xyz.toVar();
      /** Which of the colours the `n`-th stripe has, with a soft edge. */
      const stripes = (x: N): N => {
        const y = x.mul(count).toVar(), n = floor(y), f = fract(y), w = soft(y).min(0.5), of = (k: N): N => { const r = k.sub(floor(k.div(c2Many)).mul(c2Many)); return select(r.lessThan(0.5), c0.xyz, select(r.lessThan(1.5), c1.xyz, c2.xyz)); };
        return mix(of(n), of(n.add(1)), smoothstep(float(1).sub(w), 1, f).mul(step1(n.add(1.5), count)));
      };
      const c2Many = select(cut.z.lessThan(0), cut.z.negate(), 1), step1 = (a: N, b: N): N => select(a.lessThan(b), 1, 0);
      If(kind.greaterThan(0.5).and(kind.lessThan(1.5)), () => { c.assign(stripes(at.y)); });
      If(kind.greaterThan(1.5).and(kind.lessThan(2.5)), () => { c.assign(stripes(at.x)); });
      If(kind.greaterThan(2.5).and(kind.lessThan(3.5)), () => {
        const n = vec2(at.x.mul(count), at.y.mul(count).mul(size.y.div(size.x))), w = n.fwidth().max(1e-4), f = abs(fract(n).sub(0.5)), q = vec2(smoothstep(float(0.25).sub(w.x), w.x.add(0.25), f.x), smoothstep(float(0.25).sub(w.y), w.y.add(0.25), f.y));
        c.assign(mix(c0.xyz, c1.xyz, q.x.add(q.y).mul(0.5)));
      });
      If(kind.greaterThan(3.5).and(kind.lessThan(4.5)), () => {
        const arm = size.y.mul(0.11), d = min(abs(m.x.sub(size.x.mul(0.38))), abs(m.y.sub(size.y.mul(0.5)))), w = soft(d);
        c.assign(mix(c1.xyz, c0.xyz, smoothstep(arm.sub(w), arm.add(w), d)));
      });
      if (picture) If(kind.greaterThan(4.5), () => { c.assign(picture.rgb); });
      // Hem and thread, as long as they are wider than a pixel.
      const edge = min(min(m.x, size.x.sub(m.x)), min(m.y, size.y.sub(m.y))), w = soft(edge), near = float(1).sub(smoothstep(0.004, 0.02, w));
      const seam = smoothstep(0.003, w.add(0.005), abs(edge.sub(0.03))).oneMinus().mul(near), weave = mx_noise_float(vec3(m.mul(vec2(260, 34)), 1)).add(mx_noise_float(vec3(m.mul(vec2(34, 260)), 7))).mul(0.045).mul(near), worn = mx_noise_float(vec3(m.mul(2.3), cut.w)).mul(0.05);
      if (!tearEnabled) return c.mul(float(1).add(weave).add(worn)).mul(float(1).sub(seam.mul(0.3)));
      // Keep both smoothstep edges strictly distinct even when tearAmt === 0 (avoids undefined smoothstep(1,1,x) in GLSL).
      const tearAmt: N = clamp(tearInfo.x, 0, 1);
      const fray = smoothstep(float(1.0).sub(max(tearAmt.mul(0.72), 0.01)), 1.0, at.x).mul(tearAmt).mul(0.32);
      return c.mul(float(1).add(weave).add(worn).sub(fray)).mul(float(1).sub(seam.mul(0.3)));
    })();
    this.mesh = new THREE.InstancedMesh(sheet, cloth, sim.capacity);
    this.mesh.name = 'cloths';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
    sim.seen = (x, y, z, r) => {
      if (this.seen < 0) return 2;
      this.ball.center.set(x, y, z);
      // A little more than is seen: a shadow may still fall into the picture.
      this.ball.radius = r + 2;
      const far = this.ball.center.distanceTo(this.eye) - r;
      return far > this.distance || !this.planes.intersectsSphere(this.ball) ? 0 : far > this.near ? this.near / far : 2 - Math.max(0, far) / this.near;
    };
  }

  /** How a cloth looks, besides what its kind says. */
  dress(id: number, look: ClothLook = {}): void {
    const info = this.sim.info(id), base = LOOKS[info.kind], colours = (look.colours ?? base.colours).map((c) => new THREE.Color(c)), pattern = look.pattern ?? (look.colours && !look.count ? 'plain' : base.pattern), of = (i: number): THREE.Color => colours[i % colours.length];
    if (!colours.length) throw new Error('ClothView: a cloth needs a colour');
    const cut = pattern === 'picture' ? (look.picture ?? [0, 0, 1, 1]) : [0, 0, -Math.min(3, colours.length), id * 3.7];
    this.looks.set(id, { made: info.made, look, ripple: 0, tear: Math.max(0, Math.min(1, look.tear ?? 0)), at: -1, free: null, numbers: [...of(0).toArray(), PATTERNS.indexOf(pattern), ...of(1).toArray(), look.count ?? base.count, ...of(2).toArray(), look.thin ?? base.thin, ...cut] });
    this.seen = -1;
  }

  /** Update a cloth's storm tear / fray level (`0` intact .. `1` shredded) without rebuilding its look. */
  setTear(id: number, tear: number): void {
    const own = this.looks.get(id);
    if (!own) return;
    const clamped = Math.max(0, Math.min(1, tear));
    if (Math.abs(clamped - own.tear) < 0.005) return;
    own.tear = clamped;
    this.seen = -1;
  }

  /** Once a frame after `sim.update`. */
  update(dt: number, camera: THREE.Camera): void {
    const { sim, data } = this, n = sim.columns * sim.rows;
    this.time.value += dt;
    camera.updateMatrixWorld();
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.planes.setFromProjectionMatrix(this.through.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    const moved = sim.changes !== this.seen || sim.alpha !== this.alpha;
    let row = 0, wrote = false;
    for (let id = 0; id < sim.capacity; id++) {
      if (!sim.has(id)) { this.looks.delete(id); continue; }
      const info = sim.info(id);
      if (this.looks.get(id)?.made !== info.made) this.dress(id);
      const own = this.looks.get(id)!, o = row++ * this.row * 4, want = info.away && sim.windy(id) ? 1 : 0, was = own.ripple;
      own.ripple += (want - own.ripple) * Math.min(1, dt * 2);
      if (Math.abs(want - own.ripple) < 0.001) own.ripple = want;
      const still = !moved && this.seen >= 0 && own.ripple === was;
      if (still) continue;
      wrote = true;
      data.set(own.numbers, o);
      data[o + 16] = own.ripple;
      data[o + 17] = id * 2.4;
      const size = sim.size(id);
      data[o + 18] = size[0];
      data[o + 19] = size[1];
      data[o + 20] = own.tear;
      data[o + 21] = id * 5.17 + 1.3;
      data[o + 22] = 0;
      data[o + 23] = 0;
      sim.drawn(id, data, o + HEAD * 4, 4);
      const free = sim.free(id);
      if (own.at === o && own.free === free) continue;
      own.at = o;
      own.free = free;
      for (let k = 0; k < n; k++) data[o + (HEAD + k) * 4 + 3] = free[k];
    }
    if (row !== this.rows) wrote = true;
    this.rows = row;
    this.mesh.count = row;
    this.mesh.visible = row > 0;
    this.seen = sim.changes;
    this.alpha = sim.alpha;
    if (wrote) this.table.needsUpdate = true;
  }

  dispose(): void {
    this.sim.seen = null;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.table.dispose();
  }
}
