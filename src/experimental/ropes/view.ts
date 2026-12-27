/**
 * Every rope of a `RopeSim` in one draw, and every lamp that hangs on them in one more (`src/experimental/ropes/view.ts`).
 * The points go to the graphics chip as a small table; the tube, its twist, its sway in the wind and the lamps' places
 * are worked out there. While all ropes sleep nothing is sent.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, cos, cross, dot, float, floor, Fn, fract, instanceIndex, int, ivec2, max, min, mix, mx_noise_float, normalize, normalLocal, positionGeometry, select, sin, smoothstep, texture, uniform, varying, vec3,
} from 'three/tsl';
import type { RopeKind, RopeSim } from './sim';

/** TSL graphs mix many node types; checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const COLOURS: Readonly<Record<RopeKind, number>> = { mooring: 0xcdb98e, power: 0x17191c, lights: 0x1b1d1c, tow: 0xe0692a };
const LAMPS = [0xffb050, 0xff3a1c, 0x3fc040, 0x2f86ff, 0xff8a1c];
const ROUND = 7;

export interface RopeLook {
  colour?: THREE.ColorRepresentation;
  /** Laid from strands (default for `mooring` and `tow`). */
  laid?: boolean;
  /** Lamps on it, evenly (default for `lights`: one every 0.6 m), and their colours, taken in turn. */
  lamps?: number;
  lampColours?: readonly THREE.ColorRepresentation[];
}
export interface RopeViewOptions {
  /** Pieces along a rope as it is drawn (default 3 for each of the simulation's). */
  pieces?: number;
  /** The most lamps on all of them (default 256). */
  lamps?: number;
}

class PosedMaterial extends THREE.MeshStandardNodeMaterial {
  posedNormal: N = null;
  override setupPosition(builder: THREE.NodeBuilder): THREE.Node {
    const p = super.setupPosition(builder);
    if (this.posedNormal) normalLocal.assign(this.posedNormal);
    return p;
  }
}

/** Two texels before a row's points: thickness, sway, its pace, laid or not; colour, wind and phase. */
const HEAD = 2;

export class RopeView {
  /** Add this to the scene. */
  readonly object = new THREE.Group();
  readonly mesh: THREE.InstancedMesh;
  readonly lamps: THREE.InstancedMesh;
  /** How bright the lamps shine; 0 is off. */
  readonly glow = uniform(0);
  private readonly time = uniform(0);
  private readonly wind = uniform(new THREE.Vector2());
  /** Width of a pixel one metre away. */
  private readonly pixel = uniform(0.001);
  private readonly data: Float32Array;
  private readonly table: THREE.DataTexture;
  private readonly looks = new Map<number, { made: number; colour: THREE.Color; laid: boolean; lamps: number; tints: THREE.Color[] }>();
  private readonly rows: number[] = [];
  private readonly lampAt: THREE.InstancedBufferAttribute;
  private readonly lampTint: THREE.InstancedBufferAttribute;
  private readonly row: number;
  private seen = -1;
  private alpha = -1;

  constructor(readonly sim: RopeSim, options: RopeViewOptions = {}) {
    const n = sim.points, most = options.lamps ?? 256, pieces = options.pieces ?? (n - 1) * 3;
    this.row = n + HEAD;
    this.data = new Float32Array(this.row * sim.capacity * 4);
    this.table = new THREE.DataTexture(this.data, this.row, sim.capacity, THREE.RGBAFormat, THREE.FloatType);
    this.table.minFilter = this.table.magFilter = THREE.NearestFilter;
    this.table.generateMipmaps = false;
    this.table.needsUpdate = true;
    const rows: N = texture(this.table), texel = (row: N, i: N): N => rows.load(ivec2(int(i), int(row)));
    /** A place on a rope and the way it runs there, with the sway of the wind. */
    const along = (row: N, u: N): { at: N; way: N; far: N; head: N; tint: N } => {
      const head: N = texel(row, 0), tint: N = texel(row, 1), f = clamp(u, 0, 1).mul(n - 1), i = min(floor(f), n - 2), t = f.sub(i);
      const p = (k: N): N => texel(row, clamp(k, 0, n - 1).add(HEAD)), b: N = p(i), c: N = p(i.add(1));
      // Past an end the curve goes on as it came.
      const a: N = select(i.lessThan(0.5), b.mul(2).sub(c), p(i.sub(1))), d: N = select(i.greaterThan(n - 2.5), c.mul(2).sub(b), p(i.add(2)));
      const m0 = c.sub(a).mul(0.5), m1 = d.sub(b).mul(0.5), t2 = t.mul(t), t3 = t2.mul(t);
      const at: N = b.mul(t3.mul(2).sub(t2.mul(3)).add(1)).add(m0.mul(t3.sub(t2.mul(2)).add(t))).add(c.mul(t2.mul(3).sub(t3.mul(2)))).add(m1.mul(t3.sub(t2)));
      const way: N = b.sub(c).mul(t2.sub(t).mul(6)).add(m0.mul(t2.mul(3).sub(t.mul(4)).add(1))).add(m1.mul(t2.mul(3).sub(t.mul(2))));
      const beat = this.time.mul(head.z).add(tint.w), swing = sin(u.mul(Math.PI)).mul(head.y).mul(sin(beat).mul(0.65).add(sin(beat.mul(1.73).add(u.mul(2.4))).mul(0.35)));
      return { at: at.xyz.add(vec3(this.wind.x, 0, this.wind.y).mul(swing)), way: normalize(way.xyz.add(vec3(0, 1e-6, 0))), far: at.w, head, tint };
    };
    const thick = (at: N, radius: N): { wide: N; share: N } => {
      const least = cameraFar(at).mul(this.pixel).mul(0.62), wide = max(radius, least);
      return { wide, share: radius.div(wide) };
    };
    const eye = uniform(new THREE.Vector3());
    this.eye = eye;
    const cameraFar = (at: N): N => at.sub(eye).length();

    // ---- The ropes.
    const tube = new THREE.BufferGeometry(), pos: number[] = [], index: number[] = [];
    for (let i = 0; i <= pieces; i++) for (let j = 0; j < ROUND; j++) pos.push(i / pieces, j / ROUND, 0);
    for (let i = 0; i < pieces; i++) for (let j = 0; j < ROUND; j++) {
      const a = i * ROUND + j, b = i * ROUND + ((j + 1) % ROUND);
      index.push(a, b, a + ROUND, b, b + ROUND, a + ROUND);
    }
    tube.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tube.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    tube.setIndex(index);
    const ropes = new PosedMaterial({ roughness: 0.86, transparent: true }), spot = along(instanceIndex, positionGeometry.x);
    // Across the way from end to end: a rope that hangs never runs along that, so the tube is not wrung.
    const from: N = texel(instanceIndex, HEAD), to: N = texel(instanceIndex, HEAD + n - 1), span: N = to.sub(from), flat = vec3(span.z.negate(), 0, span.x);
    const across = select(dot(flat, flat).greaterThan(1e-6), flat, vec3(0, 0, 1)), one = normalize(cross(spot.way, cross(normalize(across), spot.way))), two = cross(spot.way, one);
    const angle = positionGeometry.y.mul(2 * Math.PI), out = one.mul(cos(angle)).add(two.mul(sin(angle))), size = thick(spot.at, spot.head.x);
    ropes.positionNode = spot.at.add(out.mul(size.wide));
    ropes.posedNormal = normalize(out);
    const vHead: N = varying(spot.head), vTint: N = varying(spot.tint), vFar: N = varying(spot.far), vAngle: N = varying(vec3(cos(angle), sin(angle), 0)), vShare: N = varying(size.share);
    ropes.colorNode = Fn(() => {
      // Three strands laid round each other; far off, only their mean is left.
      const turn = vAngle.y.atan(vAngle.x).div(2 * Math.PI), lay = fract(turn.mul(3).add(vFar.div(vHead.x.mul(7)))), strand = lay.mul(float(1).sub(lay)).mul(4), blur = smoothstep(0.35, 1.1, vFar.fwidth().div(vHead.x.mul(7)));
      const groove = mix(mix(0.42, 1.08, smoothstep(0, 0.55, strand)), 0.9, blur), fibre = mx_noise_float(vec3(turn.mul(3).add(vFar.div(vHead.x.mul(7))).mul(5), vFar.mul(40), 1)).mul(0.09).mul(float(1).sub(blur)).add(1);
      return vTint.xyz.mul(mix(1, groove.mul(fibre), vHead.w));
    })();
    // Thinner than a pixel it is drawn a pixel wide and as much fainter: a far line is a hair and does not flicker.
    ropes.opacityNode = smoothstep(0, 1, vShare).mul(0.15).add(vShare.mul(0.85));
    this.mesh = new THREE.InstancedMesh(tube, ropes, sim.capacity);
    this.mesh.name = 'ropes';

    // ---- The lamps: a socket, and a drop of glass under it.
    const lathe = new THREE.LatheGeometry([[0.0001, 0.012], [0.011, 0.012], [0.013, -0.028], [0.017, -0.036], [0.027, -0.058], [0.029, -0.072], [0.022, -0.091], [0.0001, -0.1]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 14);
    lathe.deleteAttribute('uv');
    this.lampAt = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
    this.lampTint = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
    lathe.setAttribute('aHang', this.lampAt);
    lathe.setAttribute('aTint', this.lampTint);
    const glass = new PosedMaterial({ roughness: 0.25 }), hang: N = attribute('aHang', 'vec3'), place = along(hang.x, hang.y), bulb = max(float(1), cameraFar(place.at).mul(this.pixel).div(0.029).mul(0.9));
    const lean = sin(this.time.mul(3.1).add(hang.z.mul(40))).mul(place.head.y.min(0.05)).mul(2.5), below = positionGeometry.mul(bulb);
    const wind = vec3(this.wind.x, 0, this.wind.y);
    glass.positionNode = place.at.add(below).add(wind.mul(lean.mul(below.y)));
    glass.posedNormal = normalLocal;
    const isGlass = varying(float(1).sub(smoothstep(-0.034, -0.03, positionGeometry.y))), tintOf: N = varying(attribute('aTint', 'vec3')), facing = dot(normalize(normalLocal), normalize(cameraPosition.sub(place.at)));
    glass.colorNode = mix(vec3(0.03), tintOf.mul(0.55).add(0.1), isGlass);
    glass.emissiveNode = tintOf.mul(varying(facing.abs()).mul(0.6).add(0.55)).mul(isGlass).mul(this.glow);
    this.lamps = new THREE.InstancedMesh(lathe, glass, most);
    this.lamps.name = 'rope-lamps';
    for (const m of [this.mesh, this.lamps]) {
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      m.count = 0;
      m.visible = false;
    }
    this.object.add(this.mesh, this.lamps);
  }
  private readonly eye: N;

  /** How a rope looks, besides what its kind says. Before or after it is drawn first. */
  dress(id: number, look: RopeLook = {}): void {
    const info = this.sim.info(id), tints = (look.lampColours ?? LAMPS).map((c) => new THREE.Color(c));
    const lamps = look.lamps ?? (info.kind === 'lights' ? Math.max(1, Math.round(info.length / 0.6) - 1) : 0);
    this.looks.set(id, { made: info.made, colour: new THREE.Color(look.colour ?? COLOURS[info.kind]), laid: look.laid ?? (info.kind === 'mooring' || info.kind === 'tow'), lamps, tints });
    this.seen = -1;
  }

  /** Once a frame after `sim.update`. `height`: of the picture, in pixels. */
  update(dt: number, camera: THREE.PerspectiveCamera, height: number): void {
    const { sim } = this, wind = sim.wind, blow = Math.hypot(wind.x, wind.z);
    this.time.value += dt;
    this.eye.value.setFromMatrixPosition(camera.matrixWorld);
    this.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / (height * camera.zoom);
    this.wind.value.set(blow > 0 ? wind.x / blow : 1, blow > 0 ? wind.z / blow : 0);
    if (sim.changes === this.seen && sim.alpha === this.alpha) return;
    const layout = this.seen < 0 || this.changed();
    if (sim.changes === this.seen) {
      // All asleep: between which two steps the picture is makes no difference.
      this.alpha = sim.alpha;
      return;
    }
    this.seen = sim.changes;
    this.alpha = sim.alpha;
    this.fill(blow);
    if (layout) this.hangLamps();
    this.table.needsUpdate = true;
  }

  /** Are the ropes in the table still the ones there are? */
  private changed(): boolean {
    return this.rows.length !== this.sim.count || this.rows.some((id) => !this.sim.has(id) || this.sim.info(id).made !== this.looks.get(id)?.made);
  }

  private fill(blow: number): void {
    const { sim, data } = this, n = sim.points, a = sim.alpha;
    this.rows.length = 0;
    for (let id = 0; id < sim.capacity; id++) {
      if (!sim.has(id)) { this.looks.delete(id); continue; }
      if (this.looks.get(id)?.made !== sim.info(id).made) { this.dress(id); this.seen = sim.changes; }
      const look = this.looks.get(id)!, info = sim.info(id), o = this.rows.length * this.row * 4, from = id * n * 3;
      this.rows.push(id);
      let far = 0, low = Infinity, x = 0, y = 0, z = 0;
      for (let i = 0; i < n; i++) {
        const k = from + i * 3, to = o + (HEAD + i) * 4, px = sim.before[k] + (sim.now[k] - sim.before[k]) * a, py = sim.before[k + 1] + (sim.now[k + 1] - sim.before[k + 1]) * a, pz = sim.before[k + 2] + (sim.now[k + 2] - sim.before[k + 2]) * a;
        if (i > 0) far += Math.hypot(px - x, py - y, pz - z);
        [x, y, z] = [px, py, pz];
        low = Math.min(low, py);
        data[to] = px;
        data[to + 1] = py;
        data[to + 2] = pz;
        data[to + 3] = far;
      }
      // The more it sags, the wider and the slower it swings. One that lies on something keeps still.
      const mid = from + (n >> 1) * 3, lies = sim.now[mid + 1] - info.radius - sim.ground(sim.now[mid], sim.now[mid + 2]) < 0.02;
      const sag = Math.max(0, (sim.now[from + 1] + sim.now[from + (n - 1) * 3 + 1]) / 2 - low);
      data[o] = info.radius;
      data[o + 1] = lies ? 0 : Math.min(0.09 * sag, 0.35) * Math.min(1, (blow / 9) ** 2 + blow * 0.02);
      data[o + 2] = Math.sqrt(9.81 / Math.max(0.15, sag * 1.2));
      data[o + 3] = look.laid ? 1 : 0;
      look.colour.toArray(data, o + 4);
      data[o + 7] = id * 2.39996;
    }
    this.mesh.count = this.rows.length;
    this.mesh.visible = this.rows.length > 0;
  }

  private hangLamps(): void {
    let n = 0;
    this.rows.forEach((id, row) => {
      const look = this.looks.get(id)!;
      for (let i = 0; i < look.lamps && n < this.lampAt.count; i++, n++) {
        this.lampAt.setXYZ(n, row, (i + 1) / (look.lamps + 1), fract01(n * 0.618034));
        look.tints[i % look.tints.length].toArray(this.lampTint.array as Float32Array, n * 3);
      }
    });
    this.lampAt.needsUpdate = this.lampTint.needsUpdate = true;
    this.lamps.count = n;
    this.lamps.visible = n > 0;
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const m of [this.mesh, this.lamps]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    this.table.dispose();
  }
}

const fract01 = (v: number): number => v - Math.floor(v);
