import * as THREE from 'three/webgpu';

/**
 * Player-car weathering: dirt and mud that build up while driving (faster offroad and in rain, washed slowly by
 * rain), mud in the wheel arches, rain streaks and animated wipers on the windshield, plus accent sidewall rings and
 * panel lines. Everything is ONE merged, vertex-coloured mesh parented to the car's group: one extra draw, no
 * post passes, no textures. Pose changes of the car carry it along for free.
 *
 * Local car space: forward is +Z, +X right, +Y up (the same as `VehicleActor.group`).
 */

/** Per-car measurements (metres, local space). Defaults suit the standard saloon. */
export interface WeatheringDims {
  glassOnly?: boolean;
  halfWidth: number;
  /** Wheel centres: |x|, and z of the front (positive) and rear (negative) axles. */
  wheelX: number;
  frontZ: number;
  rearZ: number;
  wheelRadius: number;
  /** Windshield base centre (y, z) and its rake: top is `glassHeight` up and `glassRake` back (-z). */
  glassY: number;
  glassZ: number;
  glassWidth: number;
  glassHeight: number;
  glassRake: number;
  /** Height of the lower body strip that collects road dirt. */
  sillY: number;
}

export const DEFAULT_DIMS: Readonly<WeatheringDims> = {
  halfWidth: 0.92,
  wheelX: 0.86,
  frontZ: 1.35,
  rearZ: -1.35,
  wheelRadius: 0.35,
  glassY: 0.78,
  glassZ: 1.035,
  glassWidth: 1.22,
  glassHeight: 0.46,
  glassRake: -0.69,
  sillY: 0.32,
};

export interface WeatheringState {
  /** Accumulated braking heat and normalized body damage, both 0..1. */
  brakeHeat: number;
  damage: number;
  /** 0..1 film of dust over the lower body. */
  dirt: number;
  /** 0..1 mud in the wheel arches and sills. */
  mud: number;
  /** 0..1 water on the windshield (drives streaks). */
  glassWet: number;
  /** Wiper sweep phase (radians, 0 = parked). */
  wiper: number;
  /** Seconds of accumulated animation. */
  time: number;
}

export interface WeatheringInput {
  dt: number;
  speed: number;
  /** 0..1: how muddy the ground under the car is (see {@link groundMud}). */
  offroad: number;
  rain: number;
  /** 0..1 wet ground (puddles, after rain). */
  wetness: number;
  reduceMotion: boolean;
  braking?: number;
  damage?: number;
  paused?: boolean;
  steer?: boolean;
  suspension?: boolean;
}

export function createWeatheringState(): WeatheringState {
  return { brakeHeat: 0, damage: 0, dirt: 0, mud: 0, glassWet: 0, wiper: 0, time: 0 };
}

/** SURFACE ids from `looseGround.ts`: 0 paved, 1 gravel, 2 dirt, 3 forest, 4 meadow, or null for no sampler. */
export function groundMud(surface: number | null | undefined, lawn = false): number {
  if (lawn) return 0.55;
  switch (surface) {
    case 1:
      return 0.35;
    case 2:
      return 1;
    case 3:
      return 0.8;
    case 4:
      return 0.55;
    default:
      return 0;
  }
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Seconds a wiper takes for one back-and-forth sweep. */
export const WIPER_PERIOD = 1.3;
const WIPER_REACH = 1.05; // radians of sweep

/**
 * Advance the weathering. Dirt and mud rise with distance driven (more offroad and wet), mud also dries/sheds slowly
 * on a clean paved road, rain washes the dirt (slower than it falls) and the glass. Deterministic and allocation-free.
 */
export function stepWeathering(s: WeatheringState, i: WeatheringInput): WeatheringState {
  const dt = i.paused ? 0 : Math.max(0, Math.min(i.dt, 0.1));
  if (dt === 0) return s;
  const moving = Math.min(1, Math.abs(i.speed) / 12);
  const rain = clamp01(i.rain);
  s.damage = clamp01(i.damage ?? 0);
  // Slow cooling between repeated braking events. Stationary cars cannot heat the rotors.
  s.brakeHeat = clamp01(s.brakeHeat + dt * (clamp01(i.braking ?? 0) * moving * 0.4 - 0.064 - rain * 0.13));
  const wet = clamp01(Math.max(i.wetness, rain));
  const off = clamp01(i.offroad);
  // Mud: picked up offroad (wetter ground, more); sheds on pavement in the wet, barely when dry.
  s.mud = clamp01(
    s.mud + (off * (0.012 + 0.03 * wet) * moving - (1 - off) * moving * (0.0015 + 0.004 * wet) - rain * 0.0006) * dt,
  );
  // Dirt: a film from any driving, more offroad; rain rinses it.
  s.dirt = clamp01(s.dirt + (moving * (0.0012 + 0.01 * off + 0.004 * s.mud) - rain * 0.004) * dt);
  // Windshield water: rain fills it, wiping/standing dries it slowly.
  s.glassWet = clamp01(s.glassWet + (rain * 0.5 - 0.06 - moving * 0.05 * (1 - rain)) * dt);
  s.time += dt;
  // Wipers: sweep while the glass is wet or it rains; park (finish the stroke) otherwise. Reduced motion holds them parked.
  const want = !i.reduceMotion && (rain > 0.05 || s.glassWet > 0.25);
  const rate = ((Math.PI * 2) / WIPER_PERIOD) * (0.55 + 0.45 * rain);
  if (i.reduceMotion) s.wiper = 0;
  else if (want) s.wiper = (s.wiper + rate * dt) % (Math.PI * 2);
  else if (s.wiper > 0) {
    s.wiper += rate * dt;
    if (s.wiper >= Math.PI * 2) s.wiper = 0;
  }
  return s;
}

/** Wiper angle (0..WIPER_REACH) at a sweep phase: smooth up-and-back, parked at 0. */
export function wiperAngle(phase: number): number {
  return (0.5 - 0.5 * Math.cos(phase)) * WIPER_REACH;
}

// ---- Mesh -----------------------------------------------------------------------------------------------------

const STREAKS = 7;
const WIPER_VERTS = 8; // two blades x 4 (a thin quad each)

/** Overall decal layout: counts are fixed so the buffers never reallocate. */
interface Layout {
  positions: Float32Array;
  colors: Float32Array;
  wiperStart: number; // vertex index of the first wiper vert
  streakStart: number;
  count: number;
}

const MUD = [0.3, 0.2, 0.12] as const;
const DUST = [0.52, 0.44, 0.33] as const;

/**
 * One mesh of quads: lower-body dirt strips, 4 wheel-arch mud pads, 4 sidewall accent rings, 2 panel lines,
 * windshield streaks and 2 wipers. Colours carry alpha (vertex colour w) so dirt can fade with the state.
 */
export class VehicleWeathering {
  readonly mesh: THREE.Mesh;
  readonly state = createWeatheringState();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.MeshBasicMaterial;
  private readonly dims: WeatheringDims;
  private readonly layout: Layout;
  private readonly pos: THREE.BufferAttribute;
  private readonly col: THREE.BufferAttribute;
  private readonly accent: [number, number, number];
  private parent: THREE.Object3D | null = null;
  private disposed = false;
  private lastDirt = -1;
  private lastMud = -1;
  private lastWet = -1;
  private lastWiper = -1;
  private lastDamage = -1;

  constructor(dims: Partial<WeatheringDims> = {}, accent = 0xe8b923) {
    this.dims = { ...DEFAULT_DIMS, ...dims };
    const c = new THREE.Color(accent);
    this.accent = [c.r, c.g, c.b];
    this.layout = buildLayout(this.dims);
    this.pos = new THREE.BufferAttribute(this.layout.positions, 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(this.layout.colors, 4);
    this.col.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setAttribute('color', this.col);
    const idx: number[] = [];
    for (let q = 0; q < this.layout.count / 4; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    this.geometry.setIndex(idx);
    this.geometry.setDrawRange(this.dims.glassOnly ? GLASS_START * 6 : 0, Infinity);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 4);
    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: true,
    });
    this.material.forceSinglePass = true;
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'vehicle-weathering';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.paint(true);
  }

  /** Parent under the player car's group (call again after a car swap; it moves cleanly). */
  attach(group: THREE.Object3D, dims?: Partial<WeatheringDims>): void {
    if (this.disposed) return;
    if (dims) this.rebuild(dims);
    this.parent?.remove(this.mesh);
    group.add(this.mesh);
    this.parent = group;
  }

  /** New body dimensions (car swap): rewrites geometry in place. */
  rebuild(dims: Partial<WeatheringDims>): void {
    Object.assign(this.dims, dims);
    this.geometry.setDrawRange(this.dims.glassOnly ? GLASS_START * 6 : 0, Infinity);
    const l = buildLayout(this.dims);
    this.layout.positions.set(l.positions);
    this.layout.colors.set(l.colors);
    this.pos.needsUpdate = true;
    this.paint(true);
  }

  /** Washes the car (garage / respawn). */
  reset(): void {
    Object.assign(this.state, createWeatheringState());
    this.paint(true);
  }

  /** Per render frame, beside the player car update. Returns whether the mesh is currently drawn. */
  update(input: WeatheringInput, carVisible = true): boolean {
    if (this.disposed) return false;
    stepWeathering(this.state, input);
    const s = this.state;
    // Accents are always on; the mesh hides only when the car does.
    this.mesh.visible = carVisible;
    if (!carVisible) return false;
    this.paint(false);
    if (this.dims.glassOnly) return true;
    // The body is sprung independently of the sports wheels. Avoid detached rings
    // when the front wheels turn or the suspension travels.
    const rings = input.steer || input.suspension;
    const start = (SILLS + ARCHES) * 4;
    const opacity = rings ? 0 : 0.24 * (1 - s.mud * 0.7);
    if (Math.abs(this.layout.colors[start * 4 + 3] - opacity) > 0.001) {
      for (let k = start; k < start + RINGS * 4; k++) this.layout.colors[k * 4 + 3] = opacity;
      this.col.needsUpdate = true;
    }
    const discs = (SILLS + ARCHES + RINGS + LINES) * 4;
    const glow = rings ? 0 : Math.max(0, s.brakeHeat - 0.24);
    if (Math.abs(this.layout.colors[discs * 4 + 3] - glow) > 0.01) {
      for (let k = discs; k < discs + RINGS * 4; k++) this.layout.colors[k * 4 + 3] = glow;
      this.col.needsUpdate = true;
    }
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.parent?.remove(this.mesh);
    this.parent = null;
    this.geometry.dispose();
    this.material.dispose();
  }

  private paint(force: boolean): void {
    const s = this.state;
    const q = (v: number) => Math.round(v * 64) / 64;
    const dirt = q(s.dirt),
      mud = q(s.mud),
      wet = q(s.glassWet);
    const wiperKey = Math.round(s.wiper * 40);
    const damage = q(s.damage);
    const colorsDirty =
      force || damage !== this.lastDamage || dirt !== this.lastDirt || mud !== this.lastMud || wet !== this.lastWet;
    if (colorsDirty) {
      writeColors(this.layout, this.accent, dirt, mud, wet, damage);
      this.lastDamage = damage;
      this.col.needsUpdate = true;
      this.lastDirt = dirt;
      this.lastMud = mud;
      this.lastWet = wet;
    }
    if (force || wiperKey !== this.lastWiper) {
      writeWipers(this.layout, this.dims, s.wiper);
      this.pos.needsUpdate = true;
      this.lastWiper = wiperKey;
    }
  }
}

// ---- Geometry layout -------------------------------------------------------------------------------------------
// Quad groups in order: sills, arches, sidewalls, panel lines, brake discs, cracks, streaks, wipers.
const SILLS = 4,
  ARCHES = 4 * 8,
  RINGS = 4 * 16,
  LINES = 4;
const GLASS_START = SILLS + ARCHES + RINGS * 2 + LINES;
const CRACKS = 16;

function quad(p: Float32Array, v: number, a: number[], b: number[], c: number[], d: number[]): void {
  p.set(a, v * 3);
  p.set(b, v * 3 + 3);
  p.set(c, v * 3 + 6);
  p.set(d, v * 3 + 9);
}

function buildLayout(d: WeatheringDims): Layout {
  const quads = GLASS_START + CRACKS + STREAKS + WIPER_VERTS / 4;
  const count = quads * 4;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 4);
  let v = 0;
  // Follow the bowed side and the eight segments of each arch from curbside_vehicles.py.
  const width = (z: number) => d.halfWidth - 0.043 * Math.max(0, 1 - Math.abs(z / d.frontZ));
  const span = d.frontZ - d.wheelRadius - 0.09;
  for (const sx of [-1, 1])
    for (const half of [-1, 1]) {
      const z = span * half,
        x = sx * width(z),
        mid = sx * width(0);
      const y = d.sillY;
      quad(positions, v, [mid, y, 0], [x, y, z], [x, y + 0.21, z], [mid, y + 0.12, 0]);
      v += 4;
    }
  for (const hub of [d.frontZ, d.rearZ])
    for (const side of [-1, 1]) {
      const arch = (i: number, extra: number) => {
        const a = (i * Math.PI) / 8;
        const r = d.wheelRadius + 0.059 + extra;
        const z = hub - r * Math.cos(a);
        const x = width(z) + (d.sillY > 0.32 ? 0.031 : 0.004);
        return [side * x, d.wheelRadius + r * Math.sin(a), z];
      };
      for (let i = 0; i < 8; i++) {
        quad(positions, v, arch(i, 0), arch(i + 1, 0), arch(i + 1, 0.048), arch(i, 0.048));
        v += 4;
      }
    }
  for (const hub of [d.frontZ, d.rearZ])
    for (const side of [-1, 1]) {
      const rim = (i: number, radius: number) => {
        const a = (i * Math.PI) / 8;
        const r = d.wheelRadius * radius;
        return [side * (d.wheelX + 0.128), d.wheelRadius + r * Math.sin(a), hub + r * Math.cos(a)];
      };
      for (let i = 0; i < 16; i++) {
        quad(positions, v, rim(i, 0.8), rim(i + 1, 0.8), rim(i + 1, 0.84), rim(i, 0.84));
        v += 4;
      }
    }
  for (const side of [-1, 1])
    for (const z of [-span * 0.72, span * 0.68]) {
      const x = side * (width(z) + 0.002);
      quad(
        positions,
        v,
        [x, d.sillY, z],
        [x, d.sillY, z + 0.009],
        [x, d.glassY - 0.15, z + 0.009],
        [x, d.glassY - 0.15, z],
      );
      v += 4;
    }
  // Brake rotor band just inside the rim. Keep it behind the wheel face.
  for (const hub of [d.frontZ, d.rearZ])
    for (const side of [-1, 1]) {
      const disc = (j: number, k: number) => {
        const a = (j * Math.PI) / 8,
          r = d.wheelRadius * k;
        return [side * (d.wheelX + 0.092), d.wheelRadius + r * Math.sin(a), hub + r * Math.cos(a)];
      };
      for (let i = 0; i < 16; i++) {
        quad(positions, v, disc(i, 0.38), disc(i + 1, 0.38), disc(i + 1, 0.55), disc(i, 0.55));
        v += 4;
      }
    }
  // A stone chip branches out from the passenger side, on the raked glass.
  const chip = (x: number, t: number) => [
    x * d.glassWidth,
    d.glassY + t * d.glassHeight,
    d.glassZ + t * d.glassRake + 0.003,
  ];
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4,
      r = 0.12 + 0.04 * (i % 3);
    const dx = 0.003 * Math.sin(a),
      dy = -0.007 * Math.cos(a);
    let x = 0.23,
      y = 0.56;
    for (let j = 1; j <= 2; j++) {
      const xx = x + r * 0.39 * Math.cos(a + j * 0.23),
        yy = y + r * 0.83 * Math.sin(a + j * 0.23);
      quad(positions, v, chip(x - dx, y - dy), chip(xx - dx, yy - dy), chip(xx + dx, yy + dy), chip(x + dx, y + dy));
      x = xx;
      y = yy;
      v += 4;
    }
  }
  const streakStart = v;
  // Rain streaks: thin verticals up the windshield plane.
  for (let k = 0; k < STREAKS; k++) {
    const u = (k + 0.5) / STREAKS - 0.5;
    const x = u * d.glassWidth * 0.9;
    const h = d.glassHeight * (0.45 + (0.4 * ((k * 37) % 7)) / 7);
    const y0 = d.glassY + d.glassHeight * 0.05,
      z0 = d.glassZ + d.glassRake * 0.05;
    const dy = h,
      dz = d.glassRake * (h / d.glassHeight);
    quad(
      positions,
      v,
      [x - 0.005, y0, z0],
      [x + 0.005, y0, z0],
      [x + 0.005, y0 + dy, z0 + dz],
      [x - 0.005, y0 + dy, z0 + dz],
    );
    v += 4;
  }
  const wiperStart = v;
  return { positions, colors, wiperStart, streakStart, count };
}

function writeColors(
  l: Layout,
  accent: [number, number, number],
  dirt: number,
  mud: number,
  wet: number,
  damage: number,
): void {
  const c = l.colors;
  let v = 0;
  const put = (n: number, r: number, g: number, b: number, a: number) => {
    for (let k = 0; k < n; k++) {
      const o = (v + k) * 4;
      c[o] = r;
      c[o + 1] = g;
      c[o + 2] = b;
      c[o + 3] = a;
    }
    v += n;
  };
  put(SILLS * 4, DUST[0], DUST[1], DUST[2], dirt * 0.45 + mud * 0.2);
  for (let i = 0; i < SILLS; i++) {
    c[(i * 4 + 2) * 4 + 3] = 0;
    c[(i * 4 + 3) * 4 + 3] = 0;
  }
  put(ARCHES * 4, MUD[0], MUD[1], MUD[2], Math.min(0.72, mud * 0.8 + dirt * 0.15));
  // Accent sidewall rings: subtle, dimmed by mud so a muddy tyre looks muddy.
  put(RINGS * 4, accent[0], accent[1], accent[2], 0.24 * (1 - mud * 0.7));
  // Panel lines: dark shut lines, lightly visible always.
  put(LINES * 4, 0.04, 0.04, 0.05, 0.32 * (1 - dirt * 0.5));
  put(RINGS * 4, 1, 0.16, 0.023, 0);
  for (let i = 0; i < CRACKS; i++) put(4, 0.83, 0.91, 1, 0.73 * clamp01((damage - 0.32 - i * 0.032) * 8));
  // Streaks: pale water lines on the glass.
  put(STREAKS * 4, 0.82, 0.9, 1, wet * 0.45);
  // Wipers: opaque matte black, parked at the base when dry.
  put(WIPER_VERTS, 0.02, 0.02, 0.025, 0.9);
}

/** Rewrite the wiper blades for a sweep phase: pivot on the glass base, blade length from pivot across the glass. */
function writeWipers(l: Layout, d: WeatheringDims, phase: number): void {
  const a = wiperAngle(phase);
  const len = d.glassWidth * 0.42;
  const p = l.positions;
  const dyTop = d.glassHeight * 0.18; // along the glass plane
  const rake = d.glassRake / d.glassHeight;
  let v = l.wiperStart;
  for (const px of [-d.glassWidth * 0.45, d.glassWidth * 0.025]) {
    // Parked angle lies flat along the glass base; sweep lifts the blade up and across toward the driver.

    const y0 = d.glassY + dyTop * 0.2;
    const z0 = d.glassZ + rake * dyTop * 0.2;
    const bx = px + Math.cos(a * 0.9) * len;
    const up = Math.sin(a * 0.9) * len * (d.glassHeight / d.glassWidth) * 1.6;
    const w = 0.012;
    const y1 = y0 + up,
      z1 = z0 + rake * up;
    quad(
      p,
      v,
      [px, y0, z0 - w * 0.2],
      [bx, y1, z1 - w * 0.2],
      [bx, y1 + w, z1 + w * rake],
      [px, y0 + w, z0 + w * rake],
    );
    v += 4;
  }
}
