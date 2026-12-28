/**
 * Instanced roadside furniture & real Ozark forest along the I-44 corridor (zero in-drive compiles!).
 * Job 131 upgrade: replaced placeholder balls-on-sticks with Fresnel Engine's own botanical tree &
 * undergrowth generators (`buildHyperSpeciesGeometry`, `buildHyperTextureLibrary`, `buildShrubGeometry`,
 * `buildTallGrassGeometry`), all shaded directly by `evalLights` in physical `cd/m2` night light:
 *   - 3D branching oak, hickory (`maple` v1), shortleaf pine (`spruce` v0), and eastern red cedar
 *     (`spruce` v1) lining both verges (`±15.5..±44 m`) so high beams read real trunks & layered crowns
 *     60–100 m ahead.
 *   - Verge shrubs & arching wild tall-grass clumps (`±10.5..±24 m`) catching low/high beam spill.
 *   - Layered alpha-cutout Ozark forest-wall silhouette cards (`±44..±86 m`) behind the 3D trees.
 *   - Guardrails, median cable barrier posts, delineators, RRPM studs, bridge piers, exit lamps.
 */
import * as THREE from 'three/webgpu';
import { texture, uniform, uv } from 'three/tsl';
import type { RouteService, Vec3d } from '../contract';
import type { DecodedRoute } from '../route/routeData';
import { buildHyperTextureLibrary, type HyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry } from '../../../src/webgpu/foliage/hyperTrees';
import { buildShrubGeometry, buildTallGrassGeometry } from '../../../src/webgpu/foliage/hyperUndergrowth';
import { makeNightForestMaterial, makeNightLitMaterial, SODIUM_TINT } from '../light/nightShader';
import { uExposure } from '../light/units';
import type { FlattenPad } from './placeHost';

interface PropRecord {
  wx: number; wy: number; wz: number;
  yaw: number;
  sx: number; sy: number; sz: number;
  s: number;
}

const hash = (a: number, b = 17.3): number => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export interface TreeClearZone {
  readonly s: number;
  readonly offset: number;
  readonly radius: number;
}

/** Paint precast acoustic sound-wall panels (vertical H-posts, recessed fluted slabs, grime base, coping cap). */
function makeSoundWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8b8375'; g.fillRect(0, 0, 512, 256);
  // Recessed horizontal acoustic ribs / precast courses
  for (let row = 0; row < 6; row++) {
    const ry = 18 + row * 38;
    g.fillStyle = row % 2 === 0 ? '#7f776a' : '#857d70';
    g.fillRect(0, ry, 512, 34);
    g.fillStyle = 'rgba(255,250,240,0.10)'; g.fillRect(0, ry, 512, 2);
    g.fillStyle = 'rgba(20,18,16,0.28)'; g.fillRect(0, ry + 32, 512, 4);
  }
  // Vertical H-beam posts every 128 px
  for (let px = 0; px < 512; px += 128) {
    g.fillStyle = '#5f5950'; g.fillRect(px, 0, 14, 256);
    g.fillStyle = '#a0988a'; g.fillRect(px + 2, 0, 3, 256);
    g.fillStyle = '#403c36'; g.fillRect(px + 12, 0, 3, 256);
  }
  // Concrete coping cap & road-splash weathering at bottom
  g.fillStyle = '#aba396'; g.fillRect(0, 0, 512, 16);
  const grime = g.createLinearGradient(0, 190, 0, 256);
  grime.addColorStop(0, 'rgba(30,26,22,0)');
  grime.addColorStop(1, 'rgba(22,19,16,0.48)');
  g.fillStyle = grime; g.fillRect(0, 190, 512, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Paint a crisp multi-story architectural facade with dark mullions and varied warm/cool lit office windows. */
function makeTownFacadeTexture(): THREE.CanvasTexture {
  const w = 512, h = 512;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#181d26';
  ctx.fillRect(0, 0, w, h);
  const cols = 10, rows = 14;
  const cw = w / cols, ch = h / rows;
  const litPal = ['#ffd27f', '#ffe5b0', '#ffaa55', '#bfe0ff', '#a8f0e4', '#ffd0c4'];
  let seed = 1337;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0xffffffff; };
  for (let r = 0; r < rows; r++) {
    // Structural spandrel band every floor.
    ctx.fillStyle = r % 4 === 0 ? '#232a36' : '#1b222e';
    ctx.fillRect(0, r * ch, w, ch * 0.36);
    for (let c = 0; c < cols; c++) {
      const lit = rnd() < (r === rows - 1 ? 0.62 : 0.34);
      const wx = c * cw + cw * 0.14;
      const wy = r * ch + ch * 0.38;
      const ww = cw * 0.72;
      const wh = ch * 0.50;
      if (lit) {
        const col = litPal[Math.floor(rnd() * litPal.length)];
        const alpha = 0.55 + rnd() * 0.42;
        ctx.fillStyle = col;
        ctx.globalAlpha = alpha;
        ctx.fillRect(wx, wy, ww, wh);
        // Subtle blind / interior silhouette division.
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = '#111520';
        if (rnd() < 0.4) ctx.fillRect(wx, wy, ww, wh * (0.28 + rnd() * 0.3));
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = '#0d121a';
        ctx.fillRect(wx, wy, ww, wh);
      }
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Paint a crisp 1–2 story small-town commercial / motel facade (wide ground storefronts + parapet, never skyscraper rows!). */
function makeTownLowFacadeTexture(): THREE.CanvasTexture {
  const w = 512, h = 256;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#25211e';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#332d29';
  ctx.fillRect(0, 0, w, 26);
  ctx.fillStyle = '#403428';
  ctx.fillRect(0, 122, w, 18);
  const cols = 6;
  const cw = w / cols;
  const litPal = ['#ffd280', '#ffe3a8', '#ffb366', '#d8f0ff'];
  let seed = 4242;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0xffffffff; };
  for (let c = 0; c < cols; c++) {
    const lit = rnd() < 0.36;
    ctx.fillStyle = lit ? litPal[Math.floor(rnd() * litPal.length)] : '#11151d';
    ctx.globalAlpha = lit ? 0.58 + rnd() * 0.32 : 1;
    ctx.fillRect(c * cw + 14, 42, cw - 28, 62);
    ctx.globalAlpha = 1;
  }
  for (let c = 0; c < cols; c++) {
    const lit = rnd() < 0.65;
    ctx.fillStyle = lit ? litPal[Math.floor(rnd() * litPal.length)] : '#10141c';
    ctx.globalAlpha = lit ? 0.68 + rnd() * 0.25 : 1;
    ctx.fillRect(c * cw + 8, 152, cw - 16, 86);
    ctx.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Paint a crisp layered Ozark tree-line silhouette strip (overlapping oak/hickory/pine/cedar crowns). */
function makeForestWallTexture(): THREE.CanvasTexture {
  const w = 512, h = 256;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Dark solid lower brush/trunk floor so forest wall meets ground cleanly without a floating gap.
  const floorGrad = ctx.createLinearGradient(0, h, 0, h * 0.56);
  floorGrad.addColorStop(0.0, 'rgba(30, 36, 22, 1.0)');
  floorGrad.addColorStop(1.0, 'rgba(36, 48, 26, 0.96)');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, h * 0.58, w, h * 0.42);

  // Paint overlapping pine/cedar spires and broad oak/hickory puffs across the card width.
  for (let i = 0; i < 36; i++) {
    const cx = (i / 36) * w + (hash(i, 3) - 0.5) * 18;
    const isConifer = hash(i, 9) > 0.58;
    const baseY = h * 0.98;
    const topH = h * (0.48 + hash(i, 5) * 0.46);
    const shade = 28 + Math.floor(hash(i, 7) * 26);
    if (isConifer) {
      const halfW = 14 + hash(i, 11) * 16;
      ctx.fillStyle = `rgb(${Math.round(shade * 0.85)}, ${Math.round(shade * 1.15)}, ${Math.round(shade * 0.72)})`;
      for (let tier = 0; tier < 5; tier++) {
        const t = tier / 4;
        const ty = baseY - topH * (0.35 + t * 0.65);
        const tw = halfW * (1.0 - t * 0.72);
        const th = topH * 0.24;
        ctx.beginPath();
        ctx.moveTo(cx, ty - th * 0.7);
        ctx.lineTo(cx - tw, ty + th * 0.55);
        ctx.lineTo(cx + tw, ty + th * 0.55);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      const rx = 20 + hash(i, 13) * 26;
      const ry = topH * 0.44;
      const cy = baseY - topH * 0.58;
      // Trunk peeking below canopy
      ctx.fillStyle = 'rgb(28, 22, 16)';
      ctx.fillRect(cx - 2.5, cy, 5, baseY - cy);
      // Clustered organic puffs
      for (let b = 0; b < 5; b++) {
        const ox = (hash(i * 7 + b, 17) - 0.5) * rx * 0.95;
        const oy = (hash(i * 7 + b, 23) - 0.5) * ry * 0.68;
        const br = (0.42 + hash(i * 7 + b, 29) * 0.34) * rx;
        const g = shade + b * 4;
        ctx.fillStyle = `rgb(${Math.round(g * 0.92)}, ${Math.round(g * 1.22)}, ${Math.round(g * 0.68)})`;
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, br, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface PropPool {
  mesh: THREE.InstancedMesh;
  buckets: Map<number, PropRecord[]>;
  range: number;
}

export class RoadsideInstancer {
  readonly group = new THREE.Group();
  private readonly pools: PropPool[] = [];
  private readonly tmpObj = new THREE.Object3D();
  private readonly mats: THREE.Material[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly texLib: HyperTextureLibrary;
  private readonly wallTex: THREE.CanvasTexture;
  private readonly facadeTex: THREE.CanvasTexture;
  private readonly lowFacadeTex: THREE.CanvasTexture;
  private readonly soundWallTex: THREE.CanvasTexture;

  constructor(
    route: DecodedRoute,
    service: RouteService,
    phone: boolean,
    clearZones: readonly TreeClearZone[] = [],
    clearPads: readonly FlattenPad[] = [],
    realExitNumbers: ReadonlySet<string> = new Set(),
  ) {
    this.group.name = 'night-drive-roadside';
    const [sMin, sMax] = service.range;

    // Compact shared engine botanical textures (~3 MB total VRAM, 1 texture atlas bind for all 4 species!).
    this.texLib = buildHyperTextureLibrary(128, 256);
    this.wallTex = makeForestWallTexture();
    this.facadeTex = makeTownFacadeTexture();
    this.lowFacadeTex = makeTownLowFacadeTexture();
    this.soundWallTex = makeSoundWallTexture();

    const guardRails: PropRecord[] = [];
    const cablePosts: PropRecord[] = [];
    const delins: PropRecord[] = [];
    const rrpms: PropRecord[] = [];
    const piers: PropRecord[] = [];
    const oaks: PropRecord[] = [];
    const hickories: PropRecord[] = [];
    const pines: PropRecord[] = [];
    const cedars: PropRecord[] = [];
    const shrubs: PropRecord[] = [];
    const grassClumps: PropRecord[] = [];
    const forestWalls: PropRecord[] = [];
    const exitLamps: PropRecord[] = [];
    const soundWalls: PropRecord[] = [];
    const lampPoles: PropRecord[] = [];
    const townBodies: PropRecord[] = [];
    const townLowBodies: PropRecord[] = [];

    // Real Missouri town corridors along I-44 `[sStart, sEnd, isMetro]`:
    //   St. Louis metro gets sound walls + tall sodium poles every 60 m + skyline blocks;
    //   Rolla, Waynesville, Lebanon, Springfield & highway towns get street lamps + lit buildings on both sides!
    const TOWN_ZONES: [number, number, boolean][] = [
      [0, 28_000, true],       // St. Louis -> Kirkwood / I-270
      [48_000, 56_000, false], // Eureka / Pacific
      [71_000, 74_500, false], // Union
      [81_000, 86_000, false], // St. Clair
      [105_500, 109_500, false], // Sullivan
      [133_500, 137_500, false], // Cuba
      [154_500, 158_000, false], // St. James
      [169_500, 176_000, false], // Rolla
      [212_000, 217_500, false], // Waynesville / Ft. Leonard Wood
      [258_500, 265_000, false], // Lebanon
      [306_500, 310_500, false], // Marshfield
      [330_500, 342_500, false], // Strafford / Exit 84 (small-town scale: 1–3 stories, zero 10-story towers!)
    ];
    const inTownZone = (s: number): [boolean, boolean] => {
      for (const [a, b, metro] of TOWN_ZONES) if (s >= a && s <= b) return [true, metro];
      return [false, false];
    };

    const isInPad = (s: number, wx: number, wz: number): boolean => {
      for (let pi = 0; pi < clearPads.length; pi++) {
        const pd = clearPads[pi];
        if (Math.abs(s - pd.exitS) > 780) continue;
        const dx = wx - pd.ox, dz = wz - pd.oz;
        const ca = Math.cos(-pd.yaw), sa = Math.sin(-pd.yaw);
        const lx = dx * ca + dz * sa;
        const lz = dz * ca - dx * sa;
        if (Math.abs(lx - pd.cx) <= pd.hx + 16 && Math.abs(lz - pd.cz) <= pd.hz + 16) return true;
      }
      return false;
    };

    const isNearEb = (s: number, wx: number, wz: number, clearance = 6.5): boolean => {
      const eb = route.eb;
      const i0 = Math.max(0, Math.min(eb.count - 1, Math.round(s / 10)));
      const lo = Math.max(0, i0 - 24), hi = Math.min(eb.count - 1, i0 + 24);
      let bestD2 = Infinity, bestJ = i0;
      for (let j = lo; j <= hi; j++) {
        const dx = eb.x[j] - wx, dz = eb.z[j] - wz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) { bestD2 = d2; bestJ = j; }
      }
      const need = eb.lanes[bestJ] * 3.66 * 0.5 + 3.05 + clearance;
      return bestD2 < need * need;
    };

    const isBlocked = (s: number, lat: number, wx = 0, wz = 0): boolean => {
      if (lat < 0 && isNearEb(s, wx, wz, 5.5)) return true;
      if (clearPads.length > 0) {
        if (isInPad(s, wx, wz)) return true;
        // Also clear off/on ramp apron corridor (`exit.s - 30 .. exit.s + 820`, right side `lat > 4`).
        if (lat > 4) {
          for (let pi = 0; pi < clearPads.length; pi++) {
            const es = clearPads[pi].exitS;
            if (s >= es - 40 && s <= es + 820 && lat <= 68) return true;
          }
        }
      }
      for (let c = 0; c < clearZones.length; c++) {
        const z = clearZones[c];
        if (Math.abs(s - z.s) < z.radius && Math.abs(lat - z.offset) < z.radius * 0.78) {
          if (s <= z.s + 14) return true;
        }
      }
      return false;
    };

    // Populate deterministically across the corridor.
    for (let s = sMin; s <= sMax; s += 8) {
      const f = service.sample({ way: 'wb', s, offset: 0 });
      const rightEdge = f.lanes * 0.5 * f.laneWidth + f.shoulderRight;
      const leftEdge = -(f.lanes * 0.5 * f.laneWidth + f.shoulderLeft);
      const yaw = f.heading;

      // Guardrail along fills (ground <= -2.0 m)
      const gR = service.groundOffsetY('wb', s, rightEdge + 2);
      if (!f.bridge && gR < -2.0) {
        const guardWx = f.position[0] + f.right[0] * (rightEdge + 0.5);
        const guardWz = f.position[2] + f.right[2] * (rightEdge + 0.5);
        if (!isBlocked(s, rightEdge + 0.5, guardWx, guardWz)) {
          guardRails.push({
            wx: guardWx,
            wy: f.position[1] + 0.55,
            wz: guardWz,
            yaw, sx: 0.16, sy: 0.34, sz: 8.15, s,
          });
        }
      }

      // Median high-tension cable barrier posts
      if (!f.bridge && s % 16 === 0) {
        cablePosts.push({
          wx: f.position[0] + f.right[0] * (leftEdge - 1.6),
          wy: f.position[1] + 0.45,
          wz: f.position[2] + f.right[2] * (leftEdge - 1.6),
          yaw, sx: 0.08, sy: 0.90, sz: 0.08, s,
        });
      }

      // Cat's-eye RRPM lane divider studs + edge delineators
      if (s % 24 === 0) {
        rrpms.push({
          wx: f.position[0], wy: f.position[1] + 0.03, wz: f.position[2],
          yaw, sx: 0.12, sy: 0.05, sz: 0.12, s,
        });
        delins.push({
          wx: f.position[0] + f.right[0] * (rightEdge + 1.0),
          wy: f.position[1] + 0.95,
          wz: f.position[2] + f.right[2] * (rightEdge + 1.0),
          yaw, sx: 0.09, sy: 0.28, sz: 0.04, s,
        });
      }

      // Bridge concrete piers beneath real bridges
      if (f.bridge && s % 32 === 0) {
        for (const lat of [-3.5, 3.5]) {
          piers.push({
            wx: f.position[0] + f.right[0] * lat,
            wy: f.position[1] - 5.5,
            wz: f.position[2] + f.right[2] * lat,
            yaw, sx: 1.15, sy: 10.5, sz: 1.15, s,
          });
        }
      }

      if (f.bridge) continue;

      // Dense real Ozark forest edge shifting species mix across the 213-mile route (no repeating corridor!).
      //   0..55 km: STL suburbs/oak-elm; 55..135 km: oak/hickory Ozarks; 135..245 km: Mark Twain NF pine/cedar;
      //   245..343 km: Springfield plateau oak-savanna with wider pasture clearings.
      const isSavanna = s > 245_000;
      const isPineBelt = s > 135_000 && s <= 245_000;
      const isUrban = s < 48_000;
      if (s % (phone ? 24 : 16) === 0 && !(isSavanna && hash(s, 77) < 0.34)) {
        const perSide = phone ? 1 : (isUrban ? 1 : 2);
        for (const side of [1, -1]) {
          for (let t = 0; t < perSide; t++) {
            const dist = (t === 0 ? (isSavanna ? 16.5 : 13.0) : 21.5) + hash(s + side * 3 + t * 7.7, 2) * (t === 0 ? 8.5 : 15.0);
            const lat = side * dist;
            const wx = f.position[0] + f.right[0] * lat;
            const wz = f.position[2] + f.right[2] * lat;
            if (isBlocked(s, lat, wx, wz)) continue;
            const gy = service.groundOffsetY('wb', s, lat);
            if (Math.abs(gy) > 22) continue;
            const wy = f.position[1] + gy - 0.15;
            const treeYaw = hash(s + t * 5, side) * Math.PI * 2;
            const sc = (0.78 + hash(s + t * 11, side + 4) * 0.52) * (isSavanna ? 0.94 : 1.0);
            const roll = hash(s + side * 19, t * 13 + 1);
            const rec: PropRecord = { wx, wy, wz, yaw: treeYaw, sx: sc, sy: sc * (0.90 + hash(s, t) * 0.24), sz: sc, s };
            if (isPineBelt) {
              if (roll < 0.18) oaks.push(rec);
              else if (roll < 0.30) hickories.push(rec);
              else if (roll < 0.72) pines.push({ ...rec, sx: sc * 1.12, sz: sc * 1.12 });
              else cedars.push({ ...rec, sx: sc * 0.86, sy: sc * 0.68, sz: sc * 0.86 });
            } else if (isSavanna) {
              if (roll < 0.56) oaks.push(rec);
              else if (roll < 0.78) hickories.push(rec);
              else if (roll < 0.90) pines.push({ ...rec, sx: sc * 1.02, sz: sc * 1.02 });
              else cedars.push({ ...rec, sx: sc * 0.80, sy: sc * 0.58, sz: sc * 0.80 });
            } else {
              if (roll < 0.34) oaks.push(rec);
              else if (roll < 0.60) hickories.push(rec);
              else if (roll < 0.82) pines.push({ ...rec, sx: sc * 1.08, sz: sc * 1.08 });
              else cedars.push({ ...rec, sx: sc * 0.82, sy: sc * 0.62, sz: sc * 0.82 });
            }
          }
        }
      }

      // Verge brush / woodland shrubs & arching tall grass right at the forest edge.
      if (s % (phone ? 24 : 8) === 0) {
        for (const side of [1, -1]) {
          const sDist = 11.8 + hash(s + side * 13, 21) * 11.5;
          const sLat = side * sDist;
          const swx = f.position[0] + f.right[0] * sLat;
          const swz = f.position[2] + f.right[2] * sLat;
          if (!isBlocked(s, sLat, swx, swz)) {
            const gy = service.groundOffsetY('wb', s, sLat);
            if (Math.abs(gy) < 18) {
              const sc = 1.05 + hash(s, side + 9) * 1.15;
              shrubs.push({
                wx: swx,
                wy: f.position[1] + gy - 0.08,
                wz: swz,
                yaw: hash(s + 3, side) * 6.28,
                sx: sc * 1.15, sy: sc, sz: sc * 1.15, s,
              });
            }
          }
          if (!phone) {
            const gDist = 9.2 + hash(s + side * 17, 31) * 6.8;
            const gLat = side * gDist;
            const gwx = f.position[0] + f.right[0] * gLat;
            const gwz = f.position[2] + f.right[2] * gLat;
            if (!isBlocked(s, gLat, gwx, gwz)) {
              const gy = service.groundOffsetY('wb', s, gLat);
              if (Math.abs(gy) < 16) {
                const gs = 0.85 + hash(s + 5, side) * 0.65;
                grassClumps.push({
                  wx: gwx,
                  wy: f.position[1] + gy - 0.03,
                  wz: gwz,
                  yaw: hash(s + 11, side) * 6.28,
                  sx: gs, sy: gs * 0.9, sz: gs, s,
                });
              }
            }
          }
        }
      }

      // Town architecture (St. Louis sound walls + cobrahead lamps every 60 m + lit commercial/office buildings!).
      const [inTown, isMetro] = inTownZone(s);
      if (inTown && !f.bridge) {
        // Sound walls only along urban residential stretches (keep highway exits like Glimmerjack's Exit 84 open!).
        if (isMetro && s < 28_000 && s % 16 === 0) {
          for (const side of [1, -1]) {
            const wLat = side * (rightEdge + 5.8);
            const wxW = f.position[0] + f.right[0] * wLat;
            const wzW = f.position[2] + f.right[2] * wLat;
            if (!isBlocked(s, wLat, wxW, wzW)) {
              soundWalls.push({
                wx: wxW, wy: f.position[1] + 2.4, wz: wzW,
                yaw, sx: 0.35, sy: 4.8, sz: 16.2, s,
              });
            }
          }
        }
        if (s % (isMetro ? 64 : 80) === 0) {
          const lLat = rightEdge + 1.8;
          const lwx = f.position[0] + f.right[0] * lLat;
          const lwz = f.position[2] + f.right[2] * lLat;
          if (!isBlocked(s, lLat, lwx, lwz)) {
            lampPoles.push({ wx: lwx, wy: f.position[1] + 5.5, wz: lwz, yaw, sx: 0.22, sy: 11.0, sz: 0.22, s });
            exitLamps.push({ wx: lwx - f.right[0] * 1.4, wy: f.position[1] + 10.9, wz: lwz - f.right[2] * 1.4, yaw: 0, sx: 0.9, sy: 0.32, sz: 0.9, s });
          }
        }
        if (s % (isMetro ? 48 : 64) === 0 && (!phone || s % 96 === 0)) {
          for (const side of [1, -1]) {
            const bDist = (isMetro ? 34 : 36) + hash(s, side + 81) * 20;
            const bLat = side * bDist;
            const bwx = f.position[0] + f.right[0] * bLat;
            const bwz = f.position[2] + f.right[2] * bLat;
            if (isBlocked(s, bLat, bwx, bwz)) continue;
            const gy = service.groundOffsetY('wb', s, bLat);
            if (Math.abs(gy) > 20) continue;
            const bW = 12 + hash(s + 5, side) * 12;
            const bD = 10 + hash(s + 9, side) * 10;
            const by = f.position[1] + gy;
            if (isMetro) {
              const bH = 16 + hash(s + 13, side) * 30;
              townBodies.push({ wx: bwx, wy: by + bH * 0.5, wz: bwz, yaw, sx: bW, sy: bH, sz: bD, s });
            } else {
              // Small towns (no building-height column in OSM/route map): strictly 1–3 stories (3.8–9.6 m)!
              const bH = 3.8 + Math.floor(hash(s + 13, side) * 3) * 2.9;
              townLowBodies.push({ wx: bwx, wy: by + bH * 0.5, wz: bwz, yaw, sx: bW, sy: bH, sz: bD, s });
            }
          }
        }
      }

      // Layered Ozark forest-wall silhouette cards behind the 3D trees (zero lonely trees in void!).
      if (s % 40 === 0) {
        for (const side of [1, -1]) {
          const lat = side * (46 + hash(s, side + 40) * 20);
          const fwx = f.position[0] + f.right[0] * lat;
          const fwz = f.position[2] + f.right[2] * lat;
          if (isBlocked(s, lat, fwx, fwz)) continue;
          const gy = service.groundOffsetY('wb', s, lat);
          if (Math.abs(gy) > 26) continue;
          const hCard = 17 + hash(s + 7, side) * 8;
          forestWalls.push({
            wx: fwx,
            wy: f.position[1] + gy + hCard * 0.44,
            wz: fwz,
            yaw: yaw + Math.PI * 0.5, // faces road perpendicularly
            sx: 46, sy: hCard, sz: 1, s,
          });
        }
      }
    }

    // Interchange pole + sodium lamp clusters (both highway shoulder & ramp apron — never one lonely floating bulb!).
    const m1Exits = service.exitsInRange(sMin - 500, sMax + 500).filter((e) => e.way === 'wb');
    for (const ex of m1Exits) {
      const hasLot = realExitNumbers.has(ex.number);
      const count = ex.hasGas || hasLot ? 8 : 6;
      for (let i = 0; i < count; i++) {
        const sL = ex.s - 120 + i * 38;
        const fl = service.sample({ way: 'wb', s: sL, offset: 0 });
        const rightEdge = fl.lanes * 0.5 * fl.laneWidth + fl.shoulderRight;
        const lat = i % 2 === 0 ? rightEdge + 1.8 : -(fl.lanes * 0.5 * fl.laneWidth + fl.shoulderLeft + 2.4);
        const lwx = fl.position[0] + fl.right[0] * lat;
        const lwz = fl.position[2] + fl.right[2] * lat;
        if (hasLot && isInPad(sL, lwx, lwz)) continue;
        lampPoles.push({ wx: lwx, wy: fl.position[1] + 5.5, wz: lwz, yaw: fl.heading, sx: 0.22, sy: 11.0, sz: 0.22, s: sL });
        const armSign = lat > 0 ? -1.2 : 1.2;
        exitLamps.push({
          wx: lwx + fl.right[0] * armSign, wy: fl.position[1] + 10.9, wz: lwz + fl.right[2] * armSign,
          yaw: 0, sx: 0.9, sy: 0.34, sz: 0.9, s: sL,
        });
      }
    }

    const addPool = (
      name: string,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      records: PropRecord[],
      cap: number,
      range: number,
    ) => {
      this.geos.push(geo);
      this.mats.push(mat);
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cap));
      mesh.name = name;
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const buckets = new Map<number, PropRecord[]>();
      for (const r of records) {
        const bk = Math.floor(r.s * 0.001);
        let arr = buckets.get(bk);
        if (!arr) buckets.set(bk, (arr = []));
        arr.push(r);
      }
      this.pools.push({ mesh, buckets, range });
    };

    addPool('guardrails', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-guardrail', [0.58, 0.60, 0.63], 0.19, 1.4), guardRails, phone ? 120 : 220, phone ? 520 : 900);
    addPool('cable-posts', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-cable-post', [0.46, 0.48, 0.50], 0.12, 0.6), cablePosts, phone ? 60 : 120, phone ? 420 : 750);
    addPool('delineators', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-delineator', [0.95, 0.96, 0.98], 0.10, 4.2), delins, phone ? 60 : 100, phone ? 650 : 1200);
    addPool('rrpms', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-rrpm', [0.96, 0.97, 0.99], 0.14, 5.5), rrpms, phone ? 60 : 100, phone ? 550 : 1000);
    addPool('bridge-piers', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-pier', [0.16, 0.15, 0.14], 0.015), piers, phone ? 30 : 60, 1200);

    // One shared night botanical shader material across all 4 species (1 pipeline compile!).
    const treeMat = makeNightForestMaterial(
      'nd-ozark-tree', 'tree', this.texLib.foliageAtlas.albedo, this.texLib.bark.oak.albedo,
      { tint: [0.58, 0.70, 0.44], alphaCut: 0.32, backScale: 0.048 },
    );
    const oakSpec = buildHyperSpeciesGeometry('oak', 0);
    const hickSpec = buildHyperSpeciesGeometry('maple', 1);
    const pineSpec = buildHyperSpeciesGeometry('spruce', 0);
    const cedarSpec = buildHyperSpeciesGeometry('spruce', 1);
    const treeLod = phone ? 2 : 1;

    addPool('ozark-oaks', oakSpec.lod[treeLod], treeMat, oaks, phone ? 20 : 52, phone ? 165 : 280);
    addPool('ozark-pines', pineSpec.lod[treeLod], treeMat, pines, phone ? 20 : 44, phone ? 165 : 280);
    if (!phone) {
      addPool('ozark-hickories', hickSpec.lod[1], treeMat, hickories, 42, 260);
      addPool('ozark-cedars', cedarSpec.lod[2], treeMat, cedars, 34, 240);
    }
    // Dispose unused LOD tiers so GPU/RAM stays lean.
    for (const sp of [oakSpec, hickSpec, pineSpec, cedarSpec]) {
      sp.lod.forEach((g, i) => {
        const used = (!phone && sp === cedarSpec && i === 2)
          || (!phone && (sp === oakSpec || sp === hickSpec || sp === pineSpec) && i === 1)
          || (phone && (sp === oakSpec || sp === pineSpec) && i === 2);
        if (!used) g.dispose();
      });
    }

    const shrubMat = makeNightForestMaterial(
      'nd-ozark-shrub', 'undergrowth', this.texLib.undergrowthAtlas.albedo, null,
      { tint: [0.46, 0.56, 0.34], alphaCut: 0.34, backScale: 0.044 },
    );
    addPool('ozark-shrubs', buildShrubGeometry(), shrubMat, shrubs, phone ? 24 : 68, phone ? 150 : 220);

    if (!phone) {
      const grassMat = makeNightForestMaterial(
        'nd-verge-grass', 'grass', null, null,
        { tint: [0.30, 0.36, 0.18], backScale: 0.036 },
      );
      addPool('verge-grass', buildTallGrassGeometry(), grassMat, grassClumps, 90, 180);
    }

    const wallMat = makeNightForestMaterial(
      'nd-forest-wall', 'card', this.wallTex, null,
      { tint: [0.78, 0.84, 0.66], alphaCut: 0.42, backScale: 0.026 },
    );
    addPool('ozark-forest-wall', new THREE.PlaneGeometry(1, 1), wallMat, forestWalls, phone ? 22 : 48, phone ? 360 : 620);

    // Town sound walls (precast ribbed panels), cobrahead lamp poles & multi-color lit-facade buildings (-1 draw!).
    const soundWallMat = new THREE.MeshBasicNodeMaterial();
    soundWallMat.name = 'nd-soundwall';
    soundWallMat.colorNode = texture(this.soundWallTex, uv()).mul(uniform(new THREE.Color(0.28, 0.24, 0.19))).mul(uExposure) as never;
    addPool('stl-sound-walls', new THREE.BoxGeometry(1, 1, 1), soundWallMat, soundWalls, phone ? 28 : 56, phone ? 420 : 820);
    addPool('town-lamp-poles', new THREE.BoxGeometry(1, 1, 1), makeNightLitMaterial('nd-lamp-pole', [0.40, 0.42, 0.45], 0.03), lampPoles, phone ? 16 : 36, phone ? 520 : 1200);
    const townMat = new THREE.MeshBasicNodeMaterial();
    townMat.name = 'nd-town-facade';
    townMat.colorNode = texture(this.facadeTex, uv()).mul(uniform(new THREE.Color(1.55, 1.42, 1.28))).mul(uExposure) as never;
    addPool('town-buildings', new THREE.BoxGeometry(1, 1, 1), townMat, townBodies, phone ? 18 : 48, phone ? 650 : 1400);
    const townLowMat = new THREE.MeshBasicNodeMaterial();
    townLowMat.name = 'nd-town-low-facade';
    townLowMat.colorNode = texture(this.lowFacadeTex, uv()).mul(uniform(new THREE.Color(1.45, 1.32, 1.15))).mul(uExposure) as never;
    addPool('town-low-buildings', new THREE.BoxGeometry(1, 1, 1), townLowMat, townLowBodies, phone ? 20 : 64, phone ? 650 : 1400);

    const lampMat = new THREE.MeshBasicNodeMaterial();
    lampMat.name = 'nd-exit-lamp-glow';
    lampMat.colorNode = uniform(new THREE.Color(SODIUM_TINT.x * 230, SODIUM_TINT.y * 170, SODIUM_TINT.z * 95)).mul(uExposure) as never;
    addPool('exit-lamps', new THREE.SphereGeometry(0.9, 8, 6), lampMat, exitLamps, phone ? 24 : 56, 2600);
  }

  update(origin: Vec3d, playerS: number): void {
    const ox = origin[0], oy = origin[1], oz = origin[2];
    const obj = this.tmpObj;
    for (const pool of this.pools) {
      let count = 0;
      const max = pool.mesh.instanceMatrix.count;
      const rng = pool.range;
      const bk0 = Math.floor((playerS - rng) * 0.001);
      const bk1 = Math.floor((playerS + rng) * 0.001);
      for (let bk = bk0; bk <= bk1 && count < max; bk++) {
        const list = pool.buckets.get(bk);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const r = list[i];
          if (Math.abs(r.s - playerS) > rng) continue;
          if (count >= max) break;
          obj.position.set(r.wx - ox, r.wy - oy, r.wz - oz);
          obj.rotation.set(0, r.yaw, 0);
          obj.scale.set(r.sx, r.sy, r.sz);
          obj.updateMatrix();
          pool.mesh.setMatrixAt(count++, obj.matrix);
        }
      }
      pool.mesh.count = count;
      pool.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    const seen = new Set<THREE.Material>();
    for (const m of this.mats) { if (!seen.has(m)) { seen.add(m); m.dispose(); } }
    this.texLib.dispose();
    this.wallTex.dispose();
    this.facadeTex.dispose();
    this.lowFacadeTex.dispose();
    this.soundWallTex.dispose();
  }
}
