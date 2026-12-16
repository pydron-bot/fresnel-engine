/**
 * Lightning (6.19): cloud-to-ground strikes you can see, on top of the clouds' own in-cloud flashes.
 *
 * - A strike is a channel from the cloud base to the ground, built by midpoint displacement (jagged at every scale,
 *   like the real tortuous channel), with branches off its upper two thirds that die out in the air.
 * - Its light follows a real flash: the stepped leader creeps down for ~0.1 s (faint, branching), the return stroke
 *   lights the whole channel at once, then 1–4 subsequent strokes re-light the main channel only, 40–120 ms apart,
 *   each fading in ~50 ms, with a little continuing current. That is the flicker.
 * - Drawn like the other sky objects: ribbons of directions on the sky dome, a few pixels wide (never thinner than
 *   ~1 px), a white-violet core with a blue glow, before the scene, so terrain and buildings occlude it and it works
 *   whatever the camera's far plane; the clouds composite over the part inside them.
 * - `flash` (0..1 this frame, less with distance) lights the scene; `onStrike` fires at the return stroke with the
 *   distance, for thunder (`audio/weatherSound.ts`; sound takes distance / 343 s to arrive).
 */
import * as THREE from 'three/webgpu';
import { attribute, exp, Fn, modelWorldMatrix, normalize, positionGeometry, smoothstep, vec3, vec4 } from 'three/tsl';
import { keepSceneVelocity } from '../post/velocity';
import { mulberry32 } from '../../world/meteors';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Polylines (main channel + branches) a strike can have, and points each. */
const MAX_LINES = 12;
const MAX_PTS = 65;
const MAX_BOLTS = 3;

export interface StrikeInfo {
  /** Where it hit the ground and where it left the cloud (world, m). */
  ground: THREE.Vector3;
  top: THREE.Vector3;
  /** Distance from the camera to the ground point, m. */
  distance: number;
}

export interface StrikeOptions {
  /** Distance from the camera, m (default 1.5–12 km, nearer ones rarer). */
  distance?: number;
  /** Azimuth, degrees clockwise from north (default random). */
  azimuth?: number;
  /** Cloud base height, m (default the system's `cloudBase`). */
  cloudBase?: number;
}

interface Line { pts: Float64Array; n: number; gain: number; branch: boolean; start: number }
interface Bolt {
  t: number;
  /** Return-stroke start times (s after the leader reaches the ground) and their peaks. */
  strokes: number[];
  peaks: number[];
  lines: Line[];
  info: StrikeInfo;
  fired: boolean;
}

const LEADER = 0.11;

export class LightningSystem {
  /** Strikes a minute (GameSky sets it from how stormy the sky is when `auto`). */
  rate = 0;
  auto = true;
  /** Cloud base height, m, for strikes (GameSky passes its clouds' base). */
  cloudBase = 1200;
  /** Ground height at (x, z), m (default 0). */
  groundAt: (x: number, z: number) => number = () => 0;
  /** How much a strike lights the scene this frame, 0..1 (nearer is brighter). */
  flash = 0;
  /** Called at each strike's return stroke (thunder: play it `distance / 343` s later). */
  onStrike: ((s: StrikeInfo) => void) | null = null;
  /** The bolt nearest its peak this frame (for the clouds' in-cloud light), or null. */
  readonly active: { top: THREE.Vector3; ground: THREE.Vector3; intensity: number } = {
    top: new THREE.Vector3(), ground: new THREE.Vector3(), intensity: 0,
  };
  readonly mesh: THREE.Mesh;

  private readonly bolts: Bolt[] = [];
  private readonly rnd: () => number;
  private readonly pos: THREE.BufferAttribute;
  private readonly info: THREE.BufferAttribute;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.MeshBasicNodeMaterial;
  private readonly tmp = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly tan = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  private readonly dirs = new Float64Array(MAX_PTS * 3);
  private readonly dists = new Float64Array(MAX_PTS);

  constructor(noDepthLayer: number, seed = Math.floor(Math.random() * 2 ** 31)) {
    this.rnd = mulberry32(seed);
    const verts = MAX_BOLTS * MAX_LINES * MAX_PTS * 2;
    this.geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.info = new THREE.BufferAttribute(new Float32Array(verts * 2), 2); // intensity, across ±1
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.info.setUsage(THREE.DynamicDrawUsage);
    const idx: number[] = [];
    for (let l = 0; l < MAX_BOLTS * MAX_LINES; l++) {
      for (let i = 0; i < MAX_PTS - 1; i++) {
        const a = (l * MAX_PTS + i) * 2;
        idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
    }
    this.geo.setAttribute('position', this.pos);
    this.geo.setAttribute('lInfo', this.info);
    this.geo.setIndex(idx);
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);

    const mat = (this.mat = new THREE.MeshBasicNodeMaterial({ depthWrite: false, depthTest: false, fog: false }));
    mat.blending = THREE.AdditiveBlending;
    mat.transparent = false;
    mat.lights = false;
    mat.side = THREE.DoubleSide;
    mat.name = 'Lightning';
    keepSceneVelocity(mat);
    mat.colorNode = Fn(() => {
      const a = attribute('lInfo', 'vec2');
      const v = a.y;
      // The ribbon is the glow's width; the channel itself is the middle ~sixth.
      const core = exp(v.mul(v).mul(-40.0));
      const glow = exp(v.mul(v).mul(-4.0));
      const dir = normalize(modelWorldMatrix.mul(vec4(positionGeometry, 0.0)).xyz);
      const col: N = vec3(0.92, 0.93, 1.0).mul(core.mul(28.0)).add(vec3(0.55, 0.62, 1.0).mul(glow.mul(1.6)));
      return col.mul(a.x).mul(smoothstep(-0.02, 0.01, dir.y));
    })();
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.name = 'Lightning';
    this.mesh.layers.set(noDepthLayer);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -994;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  /** Strike now, `opts.distance` / `azimuth` from `cameraPos` (default random). */
  strike(cameraPos: THREE.Vector3, opts: StrikeOptions = {}): StrikeInfo {
    const rnd = this.rnd;
    if (this.bolts.length >= MAX_BOLTS) this.bolts.shift();
    const dist = opts.distance ?? 1500 + Math.pow(rnd(), 0.7) * 10500;
    const az = ((opts.azimuth ?? rnd() * 360) * Math.PI) / 180;
    const gx = cameraPos.x + Math.sin(az) * dist, gz = cameraPos.z - Math.cos(az) * dist;
    const ground = new THREE.Vector3(gx, this.groundAt(gx, gz), gz);
    const base = Math.max(ground.y + 300, (opts.cloudBase ?? this.cloudBase) + rnd() * 250);
    // The channel leans: it leaves the cloud up to a third of its height off to one side.
    const lean = (base - ground.y) * 0.35 * rnd(), la = rnd() * Math.PI * 2;
    const top = new THREE.Vector3(gx + Math.cos(la) * lean, base, gz + Math.sin(la) * lean);

    const lines: Line[] = [];
    const main = this.channel(top, ground, 6, 0.16);
    lines.push({ pts: main, n: main.length / 3, gain: 1, branch: false, start: 0 });
    // Branches off the upper part, downward and outward, dying out in the air.
    const nb = 3 + Math.floor(rnd() * 6);
    const n = main.length / 3;
    for (let b = 0; b < nb && lines.length < MAX_LINES; b++) {
      const i = 2 + Math.floor(rnd() * n * 0.65);
      const sx = main[i * 3], sy = main[i * 3 + 1], sz = main[i * 3 + 2];
      const h = (sy - ground.y) * (0.15 + rnd() * 0.4);
      const ba = rnd() * Math.PI * 2;
      const end = new THREE.Vector3(sx + Math.cos(ba) * h * 0.7, sy - h, sz + Math.sin(ba) * h * 0.7);
      const pts = this.channel(new THREE.Vector3(sx, sy, sz), end, 4, 0.2);
      lines.push({ pts, n: pts.length / 3, gain: 0.3 + rnd() * 0.35, branch: true, start: i / (n - 1) });
    }
    // Return strokes: the first, then 1–4 more down the same channel.
    const strokes = [0], peaks = [1];
    const more = 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < more; k++) {
      strokes.push(strokes[strokes.length - 1] + 0.04 + rnd() * 0.08);
      peaks.push(0.45 + rnd() * 0.45);
    }
    const info: StrikeInfo = { ground, top, distance: Math.hypot(gx - cameraPos.x, gz - cameraPos.z) };
    this.bolts.push({ t: -LEADER, strokes, peaks, lines, info, fired: false });
    return info;
  }

  /** A jagged channel from `a` to `b` by midpoint displacement (`levels` halvings, roughness × segment length). */
  private channel(a: THREE.Vector3, b: THREE.Vector3, levels: number, rough: number): Float64Array {
    let pts = [a.x, a.y, a.z, b.x, b.y, b.z];
    const rnd = this.rnd;
    const g = () => (rnd() + rnd() + rnd() - 1.5) * 1.15; // ~Gaussian
    for (let l = 0; l < levels; l++) {
      const out: number[] = [];
      for (let i = 0; i < pts.length / 3 - 1; i++) {
        const x0 = pts[i * 3], y0 = pts[i * 3 + 1], z0 = pts[i * 3 + 2];
        const x1 = pts[i * 3 + 3], y1 = pts[i * 3 + 4], z1 = pts[i * 3 + 5];
        const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
        out.push(x0, y0, z0);
        out.push((x0 + x1) / 2 + g() * len * rough, (y0 + y1) / 2 + g() * len * rough * 0.35, (z0 + z1) / 2 + g() * len * rough);
      }
      out.push(...pts.slice(-3));
      pts = out;
    }
    return Float64Array.from(pts.slice(0, MAX_PTS * 3));
  }

  /**
   * Advance `dt` seconds: random strikes at `rate` a minute, the flicker, the ribbons. `pixelAngle` is the angle
   * one pixel subtends (camera fov / viewport height).
   */
  update(dt: number, cameraPos: THREE.Vector3, pixelAngle: number): void {
    if (dt > 0 && this.rate > 0 && this.rnd() < (this.rate / 60) * dt) this.strike(cameraPos);
    this.flash = 0;
    this.active.intensity = 0;
    const P = this.pos.array as Float32Array, I = this.info.array as Float32Array;
    I.fill(0);
    let used = 0;
    for (let bi = this.bolts.length - 1; bi >= 0; bi--) {
      const b = this.bolts[bi];
      b.t += Math.max(0, dt);
      if (b.t >= 0 && !b.fired) { b.fired = true; this.onStrike?.(b.info); }
      // Light of the main channel now: the leader before 0, then the strokes, then a fading continuing current.
      let stroke = 0;
      for (let k = 0; k < b.strokes.length; k++) {
        const s = b.t - b.strokes[k];
        if (s >= 0) stroke += b.peaks[k] * Math.exp(-s / 0.05);
      }
      const last = b.strokes[b.strokes.length - 1];
      if (b.t > last + 0.6) { this.bolts.splice(bi, 1); continue; }
      stroke += b.t >= 0 ? 0.06 * Math.exp(-(b.t - last) / 0.15) * (b.t <= last + 0.4 ? 1 : 0) : 0;
      const leader = b.t < 0 ? (b.t + LEADER) / LEADER : 1; // how far down the leader has crept
      const near = Math.min(1.5, 4000 / Math.max(500, b.info.distance));
      this.flash = Math.max(this.flash, Math.min(1, stroke * near));
      if (stroke > this.active.intensity) {
        this.active.intensity = stroke;
        this.active.top.copy(b.info.top);
        this.active.ground.copy(b.info.ground);
      }
      const firstStroke = b.t >= 0 && b.t < (b.strokes[1] ?? 1) ? 1 : 0;
      for (let li = 0; li < b.lines.length; li++) {
        const L = b.lines[li];
        // Branches shine with the leader and the first stroke; later strokes re-light only the main channel.
        const lit = b.t < 0 ? 0.1 : L.branch ? stroke * firstStroke + stroke * 0.12 : stroke;
        const slot = used++;
        this.writeLine(slot, L, lit * L.gain, leader, cameraPos, pixelAngle, P, I);
      }
    }
    // Collapse the unused lines' ribbons (zero intensity already).
    for (let s = used; s < MAX_BOLTS * MAX_LINES; s++) {
      const o = s * MAX_PTS * 2 * 3;
      P.fill(0, o, o + MAX_PTS * 2 * 3);
    }
    this.geo.setDrawRange(0, used * (MAX_PTS - 1) * 6);
    this.pos.needsUpdate = true;
    this.info.needsUpdate = true;
    this.mesh.visible = used > 0;
  }

  private writeLine(slot: number, L: Line, gain: number, leader: number, cam: THREE.Vector3, pixelAngle: number, P: Float32Array, I: Float32Array): void {
    const n = Math.min(L.n, MAX_PTS);
    for (let i = 0; i < n; i++) {
      const x = L.pts[i * 3] - cam.x, y = L.pts[i * 3 + 1] - cam.y, z = L.pts[i * 3 + 2] - cam.z;
      const l = Math.hypot(x, y, z) || 1;
      this.dirs[i * 3] = x / l; this.dirs[i * 3 + 1] = y / l; this.dirs[i * 3 + 2] = z / l;
      this.dists[i] = l;
    }
    for (let i = 0; i < MAX_PTS; i++) {
      const v0 = (slot * MAX_PTS + i) * 2;
      if (i >= n) {
        for (let k = 0; k < 2; k++) { const v = v0 + k; P[v * 3] = 0; P[v * 3 + 1] = -1; P[v * 3 + 2] = 0; I[v * 2] = 0; }
        continue;
      }
      const d = this.d.set(this.dirs[i * 3], this.dirs[i * 3 + 1], this.dirs[i * 3 + 2]);
      const ip = Math.max(0, i - 1), inx = Math.min(n - 1, i + 1);
      this.tan.set(this.dirs[inx * 3] - this.dirs[ip * 3], this.dirs[inx * 3 + 1] - this.dirs[ip * 3 + 1], this.dirs[inx * 3 + 2] - this.dirs[ip * 3 + 2]);
      this.side.crossVectors(d, this.tan);
      if (this.side.lengthSq() < 1e-20) this.side.set(1, 0, 0);
      this.side.normalize();
      // Glow ~9 px (or 16 m, whichever is wider): the channel is the middle of it.
      const half = Math.max(9 * pixelAngle, 16 / this.dists[i]);
      // Along the line: the leader has reached fraction `leader` of the way down (branches start where they fork);
      // branches fade toward their tips.
      const f = i / (n - 1);
      const reach = L.branch ? (leader - L.start) / Math.max(0.05, 1 - L.start) : leader;
      const shown = f <= reach ? 1 : 0;
      const tip = L.branch ? 1 - 0.75 * f : 1;
      for (let k = 0; k < 2; k++) {
        const v = v0 + k;
        this.tmp.copy(d).addScaledVector(this.side, (k === 0 ? 1 : -1) * half).normalize();
        P[v * 3] = this.tmp.x; P[v * 3 + 1] = this.tmp.y; P[v * 3 + 2] = this.tmp.z;
        I[v * 2] = gain * shown * tip;
        I[v * 2 + 1] = k === 0 ? 1 : -1;
      }
    }
  }

  /** Centre on the camera at the dome's radius. */
  place(cameraPos: THREE.Vector3, radius: number): void {
    this.mesh.matrix.makeScale(radius, radius, radius).setPosition(cameraPos);
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
