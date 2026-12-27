/**
 * The baker behind `bakedLight.ts`: light that bounces, worked out once from boxes and lamps, and the `.fblt` file that
 * keeps it. Plain arithmetic without three.js, so a script, a worker or a server can run it (`scripts/bake-light.mjs`).
 *
 * A file holds a lightmap for walls and floors and grids of probes for everything else, each with four channels:
 *   R  how much sky is seen            × the live sky colour
 *   G  sun that bounces at noon        × the live sun colour, weighted by the hour
 *   B  sun that bounces at dusk        × the same
 *   A  lamps, straight and bounced     × the live lamp colour, black in a blackout
 */
const FBLT_MAGIC = 0x544c4246; // 'FBLT' little-endian
const FBLT_VERSION = 2;
/** Raise it when the baker's arithmetic changes: every file baked before is then stale. */
const BAKER_VERSION = 2;

type Vec3 = [number, number, number];

export interface BakeBox {
  id: string;
  /** World min/max AABB bounds. */
  min: [number, number, number];
  max: [number, number, number];
  /** Diffuse linear RGB albedo [0..1]. */
  albedo: [number, number, number];
  /** UV atlas rect `[u0, v0, u1, v1]` for each face that receives a lightmap (optional). */
  faces?: Partial<Record<'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz', [number, number, number, number]>>;
  /** Whether this solid occludes rays (default true). */
  occlude?: boolean;
}

/** A lamp's colour is not baked: all lamps of a file share one channel, coloured live by `uLampColor`. */
export interface BakeLamp {
  id: string;
  pos: [number, number, number];
  intensity: number;
  radius: number;
}

/** A box in world space. */
export interface BakeBounds {
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * The walls round a probe grid. Its light stops at them, except through the openings. A grid without a room is open
 * to all sides and fades out all round it, which also carries its light through any wall that stands there.
 * `min` and `max` are the faces of the walls, the floor and the ceiling that look into the room.
 */
export interface BakeProbeRoom extends BakeBounds {
  /** Doors and windows: each the hole in the wall as a box, as thick as the wall. */
  openings: BakeBounds[];
}

export interface BakeProbeGridSpec {
  id: string;
  min: [number, number, number];
  max: [number, number, number];
  nx: number;
  ny: number;
  nz: number;
  room?: BakeProbeRoom;
}

export interface BakeSceneSpec {
  seed: number;
  atlasWidth: number;
  atlasHeight: number;
  /** Rays per lightmap texel. A probe takes twice as many, over the whole sphere. Default 48. */
  rays?: number;
  /**
   * Whether the lamp channel holds the light that comes straight from the lamps, besides what bounces. Default true:
   * the bake then replaces the lamps. Set it to false if you keep them as real lights, or they light everything twice.
   */
  lampDirect?: boolean;
  /** Sun direction unit vectors `[noon, dusk]`. */
  sunNoon: [number, number, number];
  sunDusk: [number, number, number];
  boxes: BakeBox[];
  lamps: BakeLamp[];
  probeGrids: BakeProbeGridSpec[];
}

export interface BakedProbeGridData {
  id: string;
  min: [number, number, number];
  max: [number, number, number];
  nx: number;
  ny: number;
  nz: number;
  room?: BakeProbeRoom;
  /** `nx*ny*nz * 4` RGBA8: (sky seen, noon sun bounced, dusk sun bounced, lamps). */
  data: Uint8Array;
  /** `nx*ny*nz` solid mask (`1` = inside solid geometry, excluded from interpolation). */
  solid: Uint8Array;
  /** `nx*ny*nz * 3` subtle RGB color-bleed tint (linear sRGB 0..255). */
  tint: Uint8Array;
}

export interface BakedLightFile {
  /** `bakeSceneHash` of the scene it was baked from. */
  sceneHash: number;
  seed: number;
  atlasWidth: number;
  atlasHeight: number;
  /** `atlasWidth * atlasHeight * 4` RGBA8 lightmap atlas. */
  atlas: Uint8Array;
  probeGrids: BakedProbeGridData[];
}

/** Deterministic Mulberry32 PRNG. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function norm3(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function rayIntersectsBox(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  b: BakeBox,
  maxT: number,
): number {
  let tmin = 0.002;
  let tmax = maxT;
  const invX = Math.abs(dx) > 1e-8 ? 1 / dx : 1e8;
  let t1 = (b.min[0] - ox) * invX;
  let t2 = (b.max[0] - ox) * invX;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  if (tmin > tmax) return -1;

  const invY = Math.abs(dy) > 1e-8 ? 1 / dy : 1e8;
  t1 = (b.min[1] - oy) * invY;
  t2 = (b.max[1] - oy) * invY;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  if (tmin > tmax) return -1;

  const invZ = Math.abs(dz) > 1e-8 ? 1 / dz : 1e8;
  t1 = (b.min[2] - oz) * invZ;
  t2 = (b.max[2] - oz) * invZ;
  if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
  tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  if (tmin > tmax) return -1;
  return tmin;
}

function hitScene(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  occluders: BakeBox[],
  maxT = 120,
): { t: number; box: BakeBox; nx: number; ny: number; nz: number } | null {
  let bestT = maxT;
  let bestBox: BakeBox | null = null;
  for (let i = 0; i < occluders.length; i++) {
    const t = rayIntersectsBox(ox, oy, oz, dx, dy, dz, occluders[i], bestT);
    if (t > 0 && t < bestT) {
      bestT = t;
      bestBox = occluders[i];
    }
  }
  if (!bestBox) return null;
  const hx = ox + dx * bestT, hy = oy + dy * bestT, hz = oz + dz * bestT;
  let nx = 0, ny = 0, nz = 0;
  let minD = Math.abs(hx - bestBox.min[0]); nx = -1;
  let d = Math.abs(hx - bestBox.max[0]); if (d < minD) { minD = d; nx = 1; ny = 0; nz = 0; }
  d = Math.abs(hy - bestBox.min[1]); if (d < minD) { minD = d; nx = 0; ny = -1; nz = 0; }
  d = Math.abs(hy - bestBox.max[1]); if (d < minD) { minD = d; nx = 0; ny = 1; nz = 0; }
  d = Math.abs(hz - bestBox.min[2]); if (d < minD) { minD = d; nx = 0; ny = 0; nz = -1; }
  d = Math.abs(hz - bestBox.max[2]); if (d < minD) { nx = 0; ny = 0; nz = 1; }
  return { t: bestT, box: bestBox, nx, ny, nz };
}

function pointInsideAnyBox(x: number, y: number, z: number, occluders: BakeBox[]): boolean {
  const pad = 0.08;
  for (let i = 0; i < occluders.length; i++) {
    const b = occluders[i];
    if (
      x > b.min[0] - pad && x < b.max[0] + pad &&
      y > b.min[1] - pad && y < b.max[1] + pad &&
      z > b.min[2] - pad && z < b.max[2] + pad
    ) return true;
  }
  return false;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

/**
 * Dilate baked atlas texels outward into unused margin pixels (`radius` passes of 8-neighbor average).
 * Eliminates dark/zero-texel border bleeding seams along chart edges under bilinear filtering.
 */
export function dilateAtlasGutters(
  data: Uint8Array,
  width: number,
  height: number,
  channels: number,
  written: Uint8Array,
  radius = 2,
): void {
  const scratch = new Uint8Array(data.length);
  const nextWritten = new Uint8Array(written.length);
  for (let pass = 0; pass < radius; pass++) {
    scratch.set(data);
    nextWritten.set(written);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (written[idx]) continue;
        let cnt = 0;
        let c0 = 0, c1 = 0, c2 = 0, c3 = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const ni = ny * width + nx;
            if (!written[ni]) continue;
            const no = ni * channels;
            c0 += data[no];
            if (channels > 1) c1 += data[no + 1];
            if (channels > 2) c2 += data[no + 2];
            if (channels > 3) c3 += data[no + 3];
            cnt++;
          }
        }
        if (cnt > 0) {
          const o = idx * channels;
          scratch[o] = Math.round(c0 / cnt);
          if (channels > 1) scratch[o + 1] = Math.round(c1 / cnt);
          if (channels > 2) scratch[o + 2] = Math.round(c2 / cnt);
          if (channels > 3) scratch[o + 3] = Math.round(c3 / cnt);
          nextWritten[idx] = 1;
        }
      }
    }
    data.set(scratch);
    written.set(nextWritten);
  }
}

/** Inset a UV atlas rect inward by `insetPx` texels so edge corners sample texel centers cleanly. */
export function insetUvRect(
  rect: [number, number, number, number],
  atlasWidth: number,
  atlasHeight: number,
  insetPx = 0.5,
): [number, number, number, number] {
  const du = insetPx / Math.max(1, atlasWidth);
  const dv = insetPx / Math.max(1, atlasHeight);
  const u0 = rect[0] + du;
  const v0 = rect[1] + dv;
  const u1 = rect[2] - du;
  const v1 = rect[3] - dv;
  if (u1 <= u0 || v1 <= v0) return rect;
  return [u0, v0, u1, v1];
}

/** Generate `count` cosine-weighted hemisphere directions around `(+0, +1, +0)` oriented to normal `n`. */
function buildHemisphereSamples(count: number, seed: number): [number, number, number][] {
  const rng = mulberry32(seed);
  const out: [number, number, number][] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt((i + 0.5) / count);
    const phi = i * golden + (rng() - 0.5) * 0.25;
    const x = Math.cos(phi) * r;
    const z = Math.sin(phi) * r;
    const y = Math.sqrt(Math.max(0, 1 - r * r));
    out.push([x, y, z]);
  }
  return out;
}

/** `count` directions spread evenly over the whole sphere, for probes: light also comes in from the side. */
function buildSphereSamples(count: number, seed: number): Vec3[] {
  const rng = mulberry32(seed);
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * golden + (rng() - 0.5) * 0.25;
    return [Math.cos(phi) * r, y, Math.sin(phi) * r];
  });
}

/** Light arriving at a point. `dirs`: a hemisphere round +Y when there is a normal (turned to it here), else a whole sphere. */
function evalPointLight(
  px: number, py: number, pz: number,
  nx: number, ny: number, nz: number,
  hasNormal: boolean,
  occluders: BakeBox[],
  lamps: BakeLamp[],
  sunNoon: [number, number, number],
  sunDusk: [number, number, number],
  dirs: Vec3[],
  lampDirect: boolean,
): { sky: number; noon: number; dusk: number; lamp: number; bleedR: number; bleedG: number; bleedB: number } {
  // Tangent frame around the normal
  let tx = 1, ty = 0, tz = 0;
  if (Math.abs(ny) < 0.9) {
    tx = -nz; ty = 0; tz = nx;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
  }
  const bx = ny * tz - nz * ty;
  const by = nz * tx - nx * tz;
  const bz = nx * ty - ny * tx;

  let skyAcc = 0, noonAcc = 0, duskAcc = 0, lampAcc = 0;
  let br = 0, bg = 0, bb = 0, bWeight = 0;

  const evalDir = (dx: number, dy: number, dz: number, weight: number) => {
    const h = hitScene(px, py, pz, dx, dy, dz, occluders, 80);
    if (!h) {
      // Escaped to sky: weight slightly higher toward zenith
      const skyTerm = Math.max(0.18, 0.38 + 0.62 * Math.max(0, dy));
      skyAcc += skyTerm * weight;
      br += 0.55 * skyTerm * weight;
      bg += 0.72 * skyTerm * weight;
      bb += 1.0 * skyTerm * weight;
      bWeight += weight;
      return;
    }
    const hx = px + dx * h.t + h.nx * 0.03;
    const hy = py + dy * h.t + h.ny * 0.03;
    const hz = pz + dz * h.t + h.nz * 0.03;
    const alb = h.box.albedo;
    const luma = alb[0] * 0.2126 + alb[1] * 0.7152 + alb[2] * 0.0722;

    // 1-bounce sky bounce off hit surface (crude open-sky visibility up from hit)
    const upHit = hitScene(hx, hy, hz, 0, 1, 0, occluders, 40);
    if (!upHit) skyAcc += luma * 0.42 * weight;

    // 1-bounce sun GI (noon & dusk) off the directly sunlit hit surface
    const nDotNoon = Math.max(0, h.nx * sunNoon[0] + h.ny * sunNoon[1] + h.nz * sunNoon[2]);
    if (nDotNoon > 0.02 && !hitScene(hx, hy, hz, sunNoon[0], sunNoon[1], sunNoon[2], occluders, 80)) {
      const bVal = nDotNoon * luma * 1.45 * weight;
      noonAcc += bVal;
      br += alb[0] * nDotNoon * 1.6 * weight;
      bg += alb[1] * nDotNoon * 1.6 * weight;
      bb += alb[2] * nDotNoon * 1.6 * weight;
      bWeight += weight;
    }
    const nDotDusk = Math.max(0, h.nx * sunDusk[0] + h.ny * sunDusk[1] + h.nz * sunDusk[2]);
    if (nDotDusk > 0.02 && !hitScene(hx, hy, hz, sunDusk[0], sunDusk[1], sunDusk[2], occluders, 80)) {
      duskAcc += nDotDusk * luma * 1.7 * weight;
    }

    // 1-bounce lamp GI off hit surface (separate blackout-safe layer)
    for (let li = 0; li < lamps.length; li++) {
      const lm = lamps[li];
      const lx = lm.pos[0] - hx, ly = lm.pos[1] - hy, lz = lm.pos[2] - hz;
      const d2 = lx * lx + ly * ly + lz * lz;
      const dist = Math.sqrt(d2);
      if (dist > lm.radius || dist < 0.05) continue;
      const ldx = lx / dist, ldy = ly / dist, ldz = lz / dist;
      const ndl = Math.max(0, h.nx * ldx + h.ny * ldy + h.nz * ldz);
      if (ndl <= 0.01) continue;
      if (!hitScene(hx, hy, hz, ldx, ldy, ldz, occluders, dist - 0.1)) {
        const atten = Math.max(0, 1 - dist / lm.radius);
        lampAcc += lm.intensity * atten * atten * ndl * luma * 0.72 * weight;
      }
    }
  };

  const w = 1 / dirs.length;
  for (const s of dirs) {
    if (!hasNormal) evalDir(s[0], s[1], s[2], w);
    else {
      evalDir(
        tx * s[0] + nx * s[1] + bx * s[2],
        ty * s[0] + ny * s[1] + by * s[2],
        tz * s[0] + nz * s[1] + bz * s[2],
        w,
      );
    }
  }

  // Light straight from the lamps (walls and floors shade it)
  for (let li = 0; lampDirect && li < lamps.length; li++) {
    const lm = lamps[li];
    const lx = lm.pos[0] - px, ly = lm.pos[1] - py, lz = lm.pos[2] - pz;
    const dist = Math.hypot(lx, ly, lz);
    if (dist > lm.radius || dist < 0.05) continue;
    const ldx = lx / dist, ldy = ly / dist, ldz = lz / dist;
    const ndl = hasNormal ? Math.max(0, nx * ldx + ny * ldy + nz * ldz) : 0.72;
    if (ndl <= 0.01) continue;
    if (!hitScene(px, py, pz, ldx, ldy, ldz, occluders, dist - 0.1)) {
      const atten = Math.max(0, 1 - dist / lm.radius);
      lampAcc += lm.intensity * atten * atten * ndl;
    }
  }

  const bw = bWeight > 1e-4 ? bWeight : 1;
  return {
    sky: Math.min(1, skyAcc),
    noon: Math.min(1, noonAcc),
    dusk: Math.min(1, duskAcc),
    lamp: Math.min(1, lampAcc),
    bleedR: Math.min(1, Math.max(0.25, br / bw)),
    bleedG: Math.min(1, Math.max(0.25, bg / bw)),
    bleedB: Math.min(1, Math.max(0.25, bb / bw)),
  };
}

/**
 * A number that changes with anything in the scene and with the baker itself. A baked file keeps the one it was made
 * from, so that `isBakedLightStale` can tell when a wall or a lamp has moved since.
 */
export function bakeSceneHash(spec: BakeSceneSpec): number {
  const text = `${BAKER_VERSION}${JSON.stringify(spec)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Whether `file` was baked from another scene than `spec`, or by an older baker: bake it again. */
export function isBakedLightStale(file: BakedLightFile, spec: BakeSceneSpec): boolean {
  return file.sceneHash !== bakeSceneHash(spec);
}

/** Which way an opening leads out of its room: the axis (0 x, 1 y, 2 z) and the side (-1 or 1). */
export function openingDirection(room: BakeBounds, opening: BakeBounds): { axis: 0 | 1 | 2; side: -1 | 1 } {
  let best = 0, axis: 0 | 1 | 2 = 0, side: -1 | 1 = 1;
  for (const a of [0, 1, 2] as const) {
    if (opening.max[a] - room.max[a] > best) { best = opening.max[a] - room.max[a]; axis = a; side = 1; }
    if (room.min[a] - opening.min[a] > best) { best = room.min[a] - opening.min[a]; axis = a; side = -1; }
  }
  if (!best) throw new Error('A baked room has an opening that lies inside it: give the hole in the wall, as thick as the wall');
  return { axis, side };
}

/** Bake a scene into a `BakedLightFile`. The same scene and seed give the same bytes. */
export function bakeSceneLight(spec: BakeSceneSpec): BakedLightFile {
  const occluders = spec.boxes.filter((b) => b.occlude !== false);
  const sunNoon = norm3(spec.sunNoon);
  const sunDusk = norm3(spec.sunDusk);
  const W = spec.atlasWidth;
  const H = spec.atlasHeight;
  const atlas = new Uint8Array(W * H * 4);
  const rays = spec.rays ?? 48;
  const lampDirect = spec.lampDirect !== false;
  const hemi = buildHemisphereSamples(rays, spec.seed);
  const sphere = buildSphereSamples(rays * 2, spec.seed);
  for (const g of spec.probeGrids) for (const o of g.room?.openings ?? []) openingDirection(g.room!, o);
  const atlasWritten = new Uint8Array(W * H);

  const faceNormals: Record<'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz', [number, number, number]> = {
    px: [1, 0, 0], nx: [-1, 0, 0], py: [0, 1, 0], ny: [0, -1, 0], pz: [0, 0, 1], nz: [0, 0, -1],
  };

  // Exact spatial cull (mathematically identical): a ray of length 80 m (+40 m bounce = 120 m) can never hit a box farther away.
  const nearbyBoxes = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, reach = 122): BakeBox[] => {
    const out: BakeBox[] = [];
    for (let i = 0; i < occluders.length; i++) {
      const b = occluders[i];
      if (
        b.max[0] < x0 - reach || b.min[0] > x1 + reach ||
        b.max[1] < y0 - reach || b.min[1] > y1 + reach ||
        b.max[2] < z0 - reach || b.min[2] > z1 + reach
      ) continue;
      out.push(b);
    }
    return out;
  };
  const nearbyLamps = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): BakeLamp[] => {
    const out: BakeLamp[] = [];
    for (let i = 0; i < spec.lamps.length; i++) {
      const lm = spec.lamps[i];
      const reach = lm.radius + 82;
      if (
        lm.pos[0] < x0 - reach || lm.pos[0] > x1 + reach ||
        lm.pos[1] < y0 - reach || lm.pos[1] > y1 + reach ||
        lm.pos[2] < z0 - reach || lm.pos[2] > z1 + reach
      ) continue;
      out.push(lm);
    }
    return out;
  };

  for (const box of spec.boxes) {
    if (!box.faces) continue;
    const localOcc = nearbyBoxes(box.min[0], box.min[1], box.min[2], box.max[0], box.max[1], box.max[2]);
    const localLamps = nearbyLamps(box.min[0], box.min[1], box.min[2], box.max[0], box.max[1], box.max[2]);
    for (const key of Object.keys(box.faces) as ('px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz')[]) {
      const rect = box.faces[key];
      if (!rect) continue;
      const [u0, v0, u1, v1] = rect;
      const x0 = Math.max(0, Math.floor(u0 * W));
      const x1 = Math.min(W, Math.ceil(u1 * W));
      const y0 = Math.max(0, Math.floor(v0 * H));
      const y1 = Math.min(H, Math.ceil(v1 * H));
      const n = faceNormals[key];
      const rw = Math.max(1, x1 - x0);
      const rh = Math.max(1, y1 - y0);

      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const su = (px - x0 + 0.5) / rw;
          const sv = (py - y0 + 0.5) / rh;
          let wx = 0, wy = 0, wz = 0;
          if (key === 'px') { wx = box.max[0] + 0.03; wy = box.min[1] + (box.max[1] - box.min[1]) * (1 - sv); wz = box.min[2] + (box.max[2] - box.min[2]) * (1 - su); }
          else if (key === 'nx') { wx = box.min[0] - 0.03; wy = box.min[1] + (box.max[1] - box.min[1]) * (1 - sv); wz = box.min[2] + (box.max[2] - box.min[2]) * su; }
          else if (key === 'py') { wx = box.min[0] + (box.max[0] - box.min[0]) * su; wy = box.max[1] + 0.03; wz = box.min[2] + (box.max[2] - box.min[2]) * sv; }
          else if (key === 'ny') { wx = box.min[0] + (box.max[0] - box.min[0]) * su; wy = box.min[1] - 0.03; wz = box.min[2] + (box.max[2] - box.min[2]) * (1 - sv); }
          else if (key === 'pz') { wx = box.min[0] + (box.max[0] - box.min[0]) * su; wy = box.min[1] + (box.max[1] - box.min[1]) * (1 - sv); wz = box.max[2] + 0.03; }
          else { wx = box.min[0] + (box.max[0] - box.min[0]) * (1 - su); wy = box.min[1] + (box.max[1] - box.min[1]) * (1 - sv); wz = box.min[2] - 0.03; }

          const v = evalPointLight(wx, wy, wz, n[0], n[1], n[2], true, localOcc, localLamps, sunNoon, sunDusk, hemi, lampDirect);
          const o = (py * W + px) * 4;
          atlas[o + 0] = clampByte(v.sky);
          atlas[o + 1] = clampByte(v.noon);
          atlas[o + 2] = clampByte(v.dusk);
          atlas[o + 3] = clampByte(v.lamp);
          atlasWritten[py * W + px] = 1;
        }
      }
    }
  }

  // Extend every UV chart outward with a 2 px gutter so bilinear filtering never pulls black margins.
  dilateAtlasGutters(atlas, W, H, 4, atlasWritten, 2);

  // Probes inside a wall or a floor are marked solid and skipped later: a layer of them in a floor keeps the storeys apart
  const probeGrids: BakedProbeGridData[] = [];
  for (const g of spec.probeGrids) {
    const localOcc = nearbyBoxes(g.min[0], g.min[1], g.min[2], g.max[0], g.max[1], g.max[2]);
    const localLamps = nearbyLamps(g.min[0], g.min[1], g.min[2], g.max[0], g.max[1], g.max[2]);
    const count = g.nx * g.ny * g.nz;
    const data = new Uint8Array(count * 4);
    const solid = new Uint8Array(count);
    const pTint = new Uint8Array(count * 3);
    for (let iz = 0; iz < g.nz; iz++) {
      for (let iy = 0; iy < g.ny; iy++) {
        for (let ix = 0; ix < g.nx; ix++) {
          const idx = (iz * g.ny + iy) * g.nx + ix;
          const px = g.nx > 1 ? g.min[0] + (g.max[0] - g.min[0]) * (ix / (g.nx - 1)) : (g.min[0] + g.max[0]) * 0.5;
          const py = g.ny > 1 ? g.min[1] + (g.max[1] - g.min[1]) * (iy / (g.ny - 1)) : (g.min[1] + g.max[1]) * 0.5;
          const pz = g.nz > 1 ? g.min[2] + (g.max[2] - g.min[2]) * (iz / (g.nz - 1)) : (g.min[2] + g.max[2]) * 0.5;
          if (pointInsideAnyBox(px, py, pz, localOcc)) {
            solid[idx] = 1;
            continue;
          }
          const v = evalPointLight(px, py, pz, 0, 1, 0, false, localOcc, localLamps, sunNoon, sunDusk, sphere, lampDirect);
          data[idx * 4 + 0] = clampByte(v.sky);
          data[idx * 4 + 1] = clampByte(v.noon);
          data[idx * 4 + 2] = clampByte(v.dusk);
          data[idx * 4 + 3] = clampByte(v.lamp);
          pTint[idx * 3 + 0] = clampByte(v.bleedR);
          pTint[idx * 3 + 1] = clampByte(v.bleedG);
          pTint[idx * 3 + 2] = clampByte(v.bleedB);
        }
      }
    }
    probeGrids.push({ ...g, data, solid, tint: pTint });
  }

  return { sceneHash: bakeSceneHash(spec), seed: spec.seed, atlasWidth: W, atlasHeight: H, atlas, probeGrids };
}

/** Serialize `BakedLightFile` to deterministic little-endian binary `.fblt` bytes. */
export function encodeFblt(file: BakedLightFile): Uint8Array {
  const enc = new TextEncoder();
  const gridMeta = file.probeGrids.map((g) => ({
    idBytes: enc.encode(g.id),
    g,
  }));
  let size = 7 * 4 + file.atlas.length;
  for (const { idBytes, g } of gridMeta) {
    size += 2 + idBytes.length + 24 + 12 + 4 + (g.room ? 24 * (1 + g.room.openings.length) : 0) + g.data.length + g.solid.length + g.tint.length;
  }
  const buf = new ArrayBuffer(size);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  let p = 0;
  const u32 = (v: number) => { view.setUint32(p, v >>> 0, true); p += 4; };
  const u16 = (v: number) => { view.setUint16(p, v & 0xffff, true); p += 2; };
  const f32 = (v: number) => { view.setFloat32(p, v, true); p += 4; };
  const box = (b: BakeBounds) => { b.min.forEach(f32); b.max.forEach(f32); };

  u32(FBLT_MAGIC);
  u32(FBLT_VERSION);
  u32(file.sceneHash);
  u32(file.seed);
  u32(file.atlasWidth);
  u32(file.atlasHeight);
  u32(file.probeGrids.length);
  bytes.set(file.atlas, p); p += file.atlas.length;

  for (const { idBytes, g } of gridMeta) {
    u16(idBytes.length);
    bytes.set(idBytes, p); p += idBytes.length;
    box(g);
    u32(g.nx); u32(g.ny); u32(g.nz);
    // 0: no room; else the number of its openings and one
    u32(g.room ? g.room.openings.length + 1 : 0);
    if (g.room) { box(g.room); g.room.openings.forEach(box); }
    bytes.set(g.data, p); p += g.data.length;
    bytes.set(g.solid, p); p += g.solid.length;
    bytes.set(g.tint, p); p += g.tint.length;
  }
  return bytes;
}

/** Decode `.fblt` bytes. Throws on another format, on another version of it and on a file that is not whole. */
export function decodeFblt(bytes: Uint8Array): BakedLightFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  let p = 0;
  const take = (n: number) => {
    if (p + n > bytes.length) throw new Error(`FBLT file cut short at ${bytes.length} bytes`);
    p += n;
    return p - n;
  };
  const u32 = () => view.getUint32(take(4), true);
  const u16 = () => view.getUint16(take(2), true);
  const f32 = () => view.getFloat32(take(4), true);
  const block = (n: number) => { const o = take(n); return bytes.slice(o, o + n); };
  const box = (): BakeBounds => ({ min: [f32(), f32(), f32()], max: [f32(), f32(), f32()] });

  const magic = u32();
  if (magic !== FBLT_MAGIC) throw new Error('Invalid FBLT magic header');
  const ver = u32();
  if (ver !== FBLT_VERSION) throw new Error(`Unsupported FBLT version ${ver}`);
  const sceneHash = u32();
  const seed = u32();
  const atlasWidth = u32();
  const atlasHeight = u32();
  const gridCount = u32();
  const atlas = block(atlasWidth * atlasHeight * 4);

  const probeGrids: BakedProbeGridData[] = [];
  for (let i = 0; i < gridCount; i++) {
    const id = dec.decode(block(u16()));
    const bounds = box();
    const nx = u32(), ny = u32(), nz = u32();
    const walls = u32();
    const room = walls ? { ...box(), openings: Array.from({ length: walls - 1 }, box) } : undefined;
    const count = nx * ny * nz;
    probeGrids.push({ id, ...bounds, nx, ny, nz, ...(room && { room }), data: block(count * 4), solid: block(count), tint: block(count * 3) });
  }
  if (p !== bytes.length) throw new Error(`FBLT file has ${bytes.length - p} bytes too many`);
  return { sceneHash, seed, atlasWidth, atlasHeight, atlas, probeGrids };
}

/** How far (m) a grid's light runs into the walls of its room: next to nothing, or it shows where a floor's edge meets the outside. */
export const ROOM_EDGE = 0.03;
/** From this far (m) outside, a surface that faces away from the grid gets none of its light. */
export const FACING_EDGE = 0.25;

/**
 * How much of a grid's light reaches a surface at a point with a normal (0 to 1): all of it inside, none behind a wall
 * of its room, less and less over `fadeMargin` metres beyond an opening, or all round a grid without a room. The shader
 * does the same. Multiply `sampleProbeGrid` by it for anything that can leave the grid.
 */
export function probeGridReach(
  grid: BakeProbeGridSpec, x: number, y: number, z: number, normal: Vec3 = [0, 0, 0], fadeMargin = 2.5,
): number {
  const { room } = grid;
  const { min: lo, max: hi } = room ?? grid;
  const pos = [x, y, z];
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const smooth = (v: number) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
  const out = pos.map((v, a) => v - Math.max(lo[a], Math.min(hi[a], v)));
  const dist = Math.hypot(...out);
  if (dist === 0) return 1;
  let reach = fadeMargin > 0 ? smooth(1 - dist / fadeMargin) : 0;
  if (room) {
    let open = 0;
    for (const o of room.openings) {
      const { axis, side } = openingDirection(room, o);
      const beyond = side > 0 ? pos[axis] - o.max[axis] : o.min[axis] - pos[axis];
      const past = side > 0 ? pos[axis] - hi[axis] : lo[axis] - pos[axis];
      const aside = Math.max(...[0, 1, 2].filter((a) => a !== axis).map((a) => Math.max(o.min[a] - pos[a], pos[a] - o.max[a], 0)));
      if (past > 0) open = Math.max(open, clamp01(1 - aside / Math.max(beyond, 0.05)));
    }
    reach = Math.max(smooth(1 - dist / ROOM_EDGE), reach * open);
  }
  const away = clamp01((normal[0] * out[0] + normal[1] * out[1] + normal[2] * out[2]) / dist);
  return reach * (1 - away * smooth(dist / FACING_EDGE));
}

/** Trilinear lookup on the CPU, leaving out probes marked solid. Outside the grid it gives the nearest edge: see `probeGridReach`. */
export function sampleProbeGrid(
  grid: BakedProbeGridData,
  x: number, y: number, z: number,
): { sky: number; noon: number; dusk: number; lamp: number; r: number; g: number; b: number; valid: boolean } {
  const fx = grid.nx > 1 ? Math.max(0, Math.min(grid.nx - 1.001, ((x - grid.min[0]) / (grid.max[0] - grid.min[0])) * (grid.nx - 1))) : 0;
  const fy = grid.ny > 1 ? Math.max(0, Math.min(grid.ny - 1.001, ((y - grid.min[1]) / (grid.max[1] - grid.min[1])) * (grid.ny - 1))) : 0;
  const fz = grid.nz > 1 ? Math.max(0, Math.min(grid.nz - 1.001, ((z - grid.min[2]) / (grid.max[2] - grid.min[2])) * (grid.nz - 1))) : 0;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
  const tx = fx - x0, ty = fy - y0, tz = fz - z0;
  const inv = 1 / 255;

  let wSum = 0, sky = 0, noon = 0, dusk = 0, lamp = 0, r = 0, g = 0, b = 0;
  for (let dz = 0; dz <= 1; dz++) {
    const iz = Math.min(grid.nz - 1, z0 + dz);
    const wz = dz === 0 ? 1 - tz : tz;
    for (let dy = 0; dy <= 1; dy++) {
      const iy = Math.min(grid.ny - 1, y0 + dy);
      const wy = dy === 0 ? 1 - ty : ty;
      for (let dx = 0; dx <= 1; dx++) {
        const ix = Math.min(grid.nx - 1, x0 + dx);
        const wx = dx === 0 ? 1 - tx : tx;
        const idx = (iz * grid.ny + iy) * grid.nx + ix;
        if (grid.solid[idx]) continue;
        const w = wx * wy * wz;
        if (w <= 1e-5) continue;
        wSum += w;
        sky += grid.data[idx * 4 + 0] * inv * w;
        noon += grid.data[idx * 4 + 1] * inv * w;
        dusk += grid.data[idx * 4 + 2] * inv * w;
        lamp += grid.data[idx * 4 + 3] * inv * w;
        r += grid.tint[idx * 3 + 0] * inv * w;
        g += grid.tint[idx * 3 + 1] * inv * w;
        b += grid.tint[idx * 3 + 2] * inv * w;
      }
    }
  }
  if (wSum <= 1e-5) return { sky: 0.25, noon: 0, dusk: 0, lamp: 0, r: 1, g: 1, b: 1, valid: false };
  return { sky: sky / wSum, noon: noon / wSum, dusk: dusk / wSum, lamp: lamp / wSum, r: r / wSum, g: g / wSum, b: b / wSum, valid: true };
}

/** Size of the 2D texture that holds the grid's Z slices side by side. */
export function probeGridTextureDims(grid: BakedProbeGridData): { sliceCols: number; sliceRows: number; width: number; height: number } {
  const sliceCols = Math.max(1, Math.ceil(Math.sqrt(grid.nz)));
  const sliceRows = Math.max(1, Math.ceil(grid.nz / sliceCols));
  return {
    sliceCols,
    sliceRows,
    width: sliceCols * grid.nx,
    height: sliceRows * grid.ny * 2,
  };
}

/** Bytes the grid's texture takes on the graphics chip. */
export function bakedProbeTextureBytes(grid: BakedProbeGridData): number {
  const d = probeGridTextureDims(grid);
  return d.width * d.height * 4;
}

/** Bytes a file's textures take on the graphics chip: the lightmap and every grid. */
export function bakedFileGpuBytes(file: BakedLightFile): number {
  let bytes = file.atlas.length;
  for (const g of file.probeGrids) bytes += bakedProbeTextureBytes(g);
  return bytes;
}
