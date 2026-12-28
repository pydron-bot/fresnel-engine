/**
 * Fresh-start meadow grass prototype (Job 117, r4):
 * - Lush thin curved tapered blades (1.8–2.8 cm wide at foot, 28–52 cm long, 3 segments near / 2 mid & far)
 * - Grouped into dense multi-blade clumps (10 near / 7 mid / 5 far on High)
 * - ZERO alphaTest (opaque geometry, full early-Z) + folded-V normals + analytic car ground shadow
 * - Shared seamless 256x256 RGBA8 mipmapped noise texture + exact `meadowGroundAlbedo(xz)` TSL node
 *   drives BOTH the terrain and every blade root-to-tip (eliminates square noise artifacts & ring edge!)
 * - Long domain-warped stochastic distance fade (0 -> 76 m High)
 * - Rolling golden-hour wind waves + persistent CPU-stamped car press/push tire trail
 */
import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, dot, float, floor, fract, length, max, min, mix, normalize, positionLocal, positionWorld, pow, sin, smoothstep, texture, uniform, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Gentle undulating meadow height (m). */
export function meadowHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const gentle = Math.sin(x * 0.042 + 0.4) * Math.cos(z * 0.036 - 0.3) * 0.38
    + Math.sin((x * 0.09 - z * 0.07) + 1.1) * 0.14;
  // Distant rolling hillside ring well outside the driving meadow (~70–190 m).
  const ring = THREE.MathUtils.smoothstep(r, 64, 185);
  const hills = ring * ring * (14.5 + 7.5 * Math.sin(x * 0.021 + z * 0.015) + 4.5 * Math.cos(x * 0.034 - z * 0.028));
  return gentle + hills;
}

/** Smooth 2D periodic value noise baked into a seamless 256x256 RGBA8 mipmapped DataTexture. */
function buildSeamlessNoiseTexture(): THREE.DataTexture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const h = (ix: number, iy: number, seed: number): number => {
    let n = (Math.imul(ix & 255, 374761393) + Math.imul(iy & 255, 668265263) + Math.imul(seed, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const samplePeriodic = (u: number, v: number, freq: number, seed: number): number => {
    const x = u * freq, y = v * freq;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const ix0 = ((x0 % freq) + freq) % freq, ix1 = (ix0 + 1) % freq;
    const iy0 = ((y0 % freq) + freq) % freq, iy1 = (iy0 + 1) % freq;
    const a = h(ix0, iy0, seed), b = h(ix1, iy0, seed);
    const c = h(ix0, iy1, seed), d = h(ix1, iy1, seed);
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S, v = (y + 0.5) / S;
      const o = (y * S + x) * 4;
      // R: smooth macro patches, G: meso variation, B: clump patchiness, A: fine turf grain.
      const r = samplePeriodic(u, v, 4, 1) * 0.65 + samplePeriodic(u, v, 8, 2) * 0.35;
      const g = samplePeriodic(u, v, 8, 3) * 0.6 + samplePeriodic(u, v, 16, 4) * 0.4;
      const b = samplePeriodic(u, v, 16, 5) * 0.55 + samplePeriodic(u, v, 32, 6) * 0.45;
      const a = samplePeriodic(u, v, 32, 7) * 0.5 + samplePeriodic(u, v, 64, 8) * 0.5;
      data[o] = Math.round(r * 255);
      data[o + 1] = Math.round(g * 255);
      data[o + 2] = Math.round(b * 255);
      data[o + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Cheap smooth hash for per-cell clump jitter & thresholds (not used for terrain gradients). */
const hash2 = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));

/**
 * Shared meadow ground albedo (linear RGB) evaluated in world XZ using the mipmapped noise tile.
 * Both the ground mesh and every grass blade root-to-tip call this exact function so hiding the
 * grass keeps the exact same meadow color from 20 m away with zero visible ring boundary or squares.
 */
function sampleMeadowGroundAlbedo(noiseTex: THREE.DataTexture, xz: N, vertexMode: boolean): N {
  const sMacro = (vertexMode ? (texture(noiseTex, xz.mul(0.014)) as N).level(0) : texture(noiseTex, xz.mul(0.014))).toVar();
  const sDetail = (vertexMode ? (texture(noiseTex, xz.mul(0.072).add(vec2(0.37, 0.19))) as N).level(0) : texture(noiseTex, xz.mul(0.072).add(vec2(0.37, 0.19)))).toVar();

  // Deep evening emerald-olive meadow palette (linear RGB, tuned for golden-hour AgX grade).
  const deepEmerald = vec3(0.022, 0.056, 0.012); // lush shadowed turf
  const richMeadow = vec3(0.048, 0.098, 0.018);  // healthy mid meadow green
  const warmOlive = vec3(0.092, 0.128, 0.026);   // sunlit slightly dry grass drift
  const cloverSoil = vec3(0.016, 0.036, 0.008);  // dark organic under-canopy

  const macroMix = smoothstep(0.26, 0.76, sMacro.r.mul(0.65).add(sMacro.g.mul(0.35)));
  const dryMix = smoothstep(0.50, 0.88, sMacro.g.mul(0.55).add(sDetail.b.mul(0.45)));
  const col = mix(deepEmerald, richMeadow, macroMix).toVar();
  col.assign(mix(col, warmOlive, dryMix.mul(0.56)));
  col.assign(mix(col, cloverSoil, smoothstep(0.40, 0.10, sDetail.b).mul(0.34)));
  col.mulAssign(mix(0.84, 1.18, sDetail.a));
  return col;
}

/** Persistent CPU-updated trail map covering [-TRAIL_HALF, +TRAIL_HALF] m. */
export const TRAIL_HALF = 36;
const TRAIL_RES = 256;

export class MeadowTrail {
  readonly texture: THREE.DataTexture;
  private readonly data = new Uint8Array(TRAIL_RES * TRAIL_RES * 4);
  private readonly prevX = new Float32Array(4);
  private readonly prevZ = new Float32Array(4);
  private fresh = true;
  private decayAcc = 0;

  constructor() {
    // R = press (0..255), G = pushX (128 = 0), B = pushZ (128 = 0), A = tire scuff darkening (0..255).
    for (let i = 0; i < TRAIL_RES * TRAIL_RES; i++) {
      this.data[i * 4 + 1] = 128;
      this.data[i * 4 + 2] = 128;
    }
    this.texture = new THREE.DataTexture(this.data, TRAIL_RES, TRAIL_RES, THREE.RGBAFormat);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
  }

  clear(): void {
    for (let i = 0; i < TRAIL_RES * TRAIL_RES; i++) {
      const o = i * 4;
      this.data[o] = 0;
      this.data[o + 1] = 128;
      this.data[o + 2] = 128;
      this.data[o + 3] = 0;
    }
    this.fresh = true;
    this.texture.needsUpdate = true;
  }

  private disc(wx: number, wz: number, radius: number, strength: number, dirX: number, dirZ: number, scuff: number): void {
    const scale = TRAIL_RES / (TRAIL_HALF * 2);
    const cx = (wx + TRAIL_HALF) * scale;
    const cz = (wz + TRAIL_HALF) * scale;
    const rPx = radius * scale;
    const minX = Math.max(0, Math.floor(cx - rPx - 1));
    const maxX = Math.min(TRAIL_RES - 1, Math.ceil(cx + rPx + 1));
    const minZ = Math.max(0, Math.floor(cz - rPx - 1));
    const maxZ = Math.min(TRAIL_RES - 1, Math.ceil(cz + rPx + 1));
    const len = Math.hypot(dirX, dirZ) || 1;
    const ux = dirX / len, uz = dirZ / len;
    const invR2 = 1 / Math.max(0.01, rPx * rPx);
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x + 0.5 - cx;
        const dz = z + 0.5 - cz;
        const d2 = (dx * dx + dz * dz) * invR2;
        if (d2 >= 1) continue;
        const fall = (1 - d2) * (1 - d2);
        const press = Math.min(255, Math.round(strength * fall * 255));
        const o = (z * TRAIL_RES + x) * 4;
        if (press > this.data[o]) {
          this.data[o] = press;
          const od = Math.hypot(dx, dz) || 1;
          const px = THREE.MathUtils.clamp(ux * 0.72 + (dx / od) * 0.35, -1, 1);
          const pz = THREE.MathUtils.clamp(uz * 0.72 + (dz / od) * 0.35, -1, 1);
          this.data[o + 1] = Math.round(128 + px * 127);
          this.data[o + 2] = Math.round(128 + pz * 127);
        }
        const sc = Math.min(255, Math.round(scuff * fall * 255));
        if (sc > this.data[o + 3]) this.data[o + 3] = sc;
      }
    }
  }

  stampCar(carX: number, carZ: number, yaw: number, wheels: { x: number; z: number }[], dt: number): void {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    if (this.fresh) {
      for (let i = 0; i < 4; i++) {
        this.prevX[i] = wheels[i].x;
        this.prevZ[i] = wheels[i].z;
      }
      this.fresh = false;
    }
    for (let i = 0; i < 4; i++) {
      const wx = wheels[i].x, wz = wheels[i].z;
      const sx = wx - this.prevX[i], sz = wz - this.prevZ[i];
      const dist = Math.hypot(sx, sz);
      const steps = Math.min(8, Math.max(1, Math.ceil(dist / 0.22)));
      for (let k = 1; k <= steps; k++) {
        const a = k / steps;
        const ix = this.prevX[i] + sx * a;
        const iz = this.prevZ[i] + sz * a;
        this.disc(ix, iz, 0.42, 1.0, dist > 0.01 ? sx : fx, dist > 0.01 ? sz : fz, 0.86);
      }
      this.prevX[i] = wx;
      this.prevZ[i] = wz;
    }
    this.disc(carX, carZ, 0.96, 0.62, fx, fz, 0.16);

    // Slow spring-back recovery (~38 s).
    this.decayAcc += dt;
    if (this.decayAcc > 0.25) {
      const drop = Math.max(1, Math.round(this.decayAcc * 6.0));
      this.decayAcc = 0;
      for (let i = 0; i < TRAIL_RES * TRAIL_RES; i++) {
        const o = i * 4;
        if (this.data[o] > 0) this.data[o] = Math.max(0, this.data[o] - drop);
        if (this.data[o + 3] > 0) this.data[o + 3] = Math.max(0, this.data[o + 3] - Math.max(1, drop >> 1));
      }
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ClumpSpec {
  blades: number;
  segments: number;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  spread: number;
  seed: number;
}

/** Multi-blade curved ribbon clump geometry (full body width until t=0.65, never reads as a triangle). */
function buildClumpGeometry(spec: ClumpSpec, gridCount: number, spacing: number): THREE.InstancedBufferGeometry {
  const rng = mulberry(spec.seed);
  const segs = spec.segments;
  const vertsPerBlade = segs * 2 + 1;
  const trisPerBlade = segs * 2 - 1;
  const totalVerts = spec.blades * vertsPerBlade;
  const totalIndices = spec.blades * trisPerBlade * 3;

  const pos = new Float32Array(totalVerts * 3);
  const meta = new Float32Array(totalVerts * 4);
  const base = new Float32Array(totalVerts * 4);
  const idx = new Uint32Array(totalIndices);

  let vo = 0, io = 0;
  for (let b = 0; b < spec.blades; b++) {
    const yaw = (b / spec.blades) * Math.PI * 2 + (rng() - 0.5) * 0.98;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const rad = Math.sqrt(rng()) * spec.spread;
    const ang = rng() * Math.PI * 2;
    const ox = Math.cos(ang) * rad;
    const oz = Math.sin(ang) * rad;

    const w = THREE.MathUtils.lerp(spec.minWidth, spec.maxWidth, rng());
    const tallBoost = rng() > 0.84 ? 1.14 : 1.0;
    const h = THREE.MathUtils.lerp(spec.minHeight, spec.maxHeight, rng()) * tallBoost;
    const arch = h * (0.22 + rng() * 0.34);
    const sideTwist = (rng() - 0.5) * 0.45;
    const hRand = rng();
    const bStart = vo;

    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const wScale = 1.0 - 0.14 * t - 0.86 * Math.pow(t, 2.35);
      const halfW = w * 0.5 * wScale;
      const bend = arch * Math.pow(t, 1.72);
      const y = h * (t - 0.13 * (arch / h) * Math.pow(t, 2.5));
      const twist = sideTwist * t;
      const rx = Math.cos(twist), rz = Math.sin(twist);

      for (const side of [-1, 1]) {
        const lx = side * halfW * rx;
        const lz = bend + side * halfW * rz;
        pos[vo * 3] = ox + lx * cy + lz * sy;
        pos[vo * 3 + 1] = y;
        pos[vo * 3 + 2] = oz - lx * sy + lz * cy;
        meta[vo * 4] = t;
        meta[vo * 4 + 1] = side;
        meta[vo * 4 + 2] = hRand;
        meta[vo * 4 + 3] = w / spec.maxWidth;
        base[vo * 4] = ox;
        base[vo * 4 + 1] = oz;
        base[vo * 4 + 2] = cy;
        base[vo * 4 + 3] = sy;
        vo++;
      }
    }
    const ty = h * (1 - 0.13 * (arch / h));
    pos[vo * 3] = ox + arch * sy;
    pos[vo * 3 + 1] = ty;
    pos[vo * 3 + 2] = oz + arch * cy;
    meta[vo * 4] = 1;
    meta[vo * 4 + 1] = 0;
    meta[vo * 4 + 2] = hRand;
    meta[vo * 4 + 3] = w / spec.maxWidth;
    base[vo * 4] = ox;
    base[vo * 4 + 1] = oz;
    base[vo * 4 + 2] = cy;
    base[vo * 4 + 3] = sy;
    vo++;

    for (let s = 0; s < segs - 1; s++) {
      const a = bStart + s * 2;
      idx[io++] = a; idx[io++] = a + 1; idx[io++] = a + 2;
      idx[io++] = a + 1; idx[io++] = a + 3; idx[io++] = a + 2;
    }
    const last = bStart + (segs - 1) * 2;
    idx[io++] = last; idx[io++] = last + 1; idx[io++] = last + 2;
  }

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('bladeMeta', new THREE.BufferAttribute(meta, 4));
  geo.setAttribute('bladeBase', new THREE.BufferAttribute(base, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));

  const n = gridCount * gridCount;
  const cells = new Float32Array(n * 2);
  let ci = 0;
  const half = gridCount * 0.5;
  for (let z = 0; z < gridCount; z++) {
    for (let x = 0; x < gridCount; x++) {
      cells[ci++] = x - half;
      cells[ci++] = z - half;
    }
  }
  geo.setAttribute('cell', new THREE.InstancedBufferAttribute(cells, 2));
  geo.instanceCount = n;
  geo.userData.spacing = spacing;
  return geo;
}

export interface MeadowOptions {
  phone: boolean;
  trail: MeadowTrail;
}

export interface MeadowSystem {
  readonly ground: THREE.Mesh;
  readonly grassGroup: THREE.Group;
  readonly ringStats: { name: string; clumps: number; trisPerClump: number }[];
  readonly uniforms: {
    time: any;
    wind: any;
    sunDir: any;
    sunColor: any;
    skyColor: any;
    density: any;
  };
  update(time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, carX: number, carZ: number, carYaw: number): void;
  setVisible(on: boolean): void;
  dispose(): void;
}

export function buildMeadow(scene: THREE.Scene, opts: MeadowOptions): MeadowSystem {
  const { phone, trail } = opts;
  const noiseTex = buildSeamlessNoiseTexture();

  const uTime = uniform(0);
  const uWind = uniform(1.0);
  const uSunDir = uniform(new THREE.Vector3(-0.55, 0.18, -0.81).normalize());
  const uSunColor = uniform(new THREE.Color(1.0, 0.68, 0.36));
  const uSkyColor = uniform(new THREE.Color(0.28, 0.40, 0.58));
  const uDensity = uniform(1.0);
  const uCarPose = uniform(new THREE.Vector4(0, 0, 0, 1)); // x, z, sin(yaw), cos(yaw)

  // ---- Ground mesh (matches exact seamless `sampleMeadowGroundAlbedo` + tire scuff).
  const segs = phone ? 96 : 160;
  const gGeo = new THREE.PlaneGeometry(420, 420, segs, segs);
  gGeo.rotateX(-Math.PI / 2);
  const gPos = gGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < gPos.count; i++) {
    gPos.setY(i, meadowHeight(gPos.getX(i), gPos.getZ(i)));
  }
  gGeo.computeVertexNormals();

  const gMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0.0 });
  gMat.colorNode = Fn(() => {
    const xz = positionWorld.xz;
    const base = sampleMeadowGroundAlbedo(noiseTex, xz, false).toVar();
    const tUv = xz.add(TRAIL_HALF).div(TRAIL_HALF * 2);
    const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
    const tr = texture(trail.texture, clamp(tUv, 0.002, 0.998));
    const scuff = tr.a.mul(inside);
    base.assign(mix(base, base.mul(vec3(0.46, 0.42, 0.34)), scuff.mul(0.76)));
    return base;
  })();
  gMat.roughnessNode = Fn(() => mix(0.97, 0.85, texture(noiseTex, positionWorld.xz.mul(0.14)).a))();
  const ground = new THREE.Mesh(gGeo, gMat);
  ground.name = 'meadow: ground';
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- Ring definitions (dense lush overlapping clumps, zero alphaTest, opaque early-Z).
  interface RingConfig {
    name: string;
    spec: ClumpSpec;
    gridCount: number;
    spacing: number;
    fadeInStart: number;
    fadeInEnd: number;
    fadeOutStart: number;
    fadeOutEnd: number;
    farWiden: number;
  }

  const rings: RingConfig[] = phone
    ? [
        {
          name: 'near',
          spec: { blades: 7, segments: 3, minWidth: 0.019, maxWidth: 0.030, minHeight: 0.27, maxHeight: 0.49, spread: 0.17, seed: 101 },
          gridCount: 48,
          spacing: 0.35,
          fadeInStart: -1,
          fadeInEnd: -1,
          fadeOutStart: 5.2,
          fadeOutEnd: 9.2,
          farWiden: 1.4,
        },
        {
          name: 'mid',
          spec: { blades: 5, segments: 2, minWidth: 0.032, maxWidth: 0.052, minHeight: 0.25, maxHeight: 0.44, spread: 0.27, seed: 202 },
          gridCount: 54,
          spacing: 0.78,
          fadeInStart: 4.6,
          fadeInEnd: 8.6,
          fadeOutStart: 13.0,
          fadeOutEnd: 24.5,
          farWiden: 1.7,
        },
        {
          name: 'far',
          spec: { blades: 3, segments: 2, minWidth: 0.058, maxWidth: 0.095, minHeight: 0.22, maxHeight: 0.36, spread: 0.45, seed: 303 },
          gridCount: 50,
          spacing: 1.70,
          fadeInStart: 12.5,
          fadeInEnd: 22.0,
          fadeOutStart: 26.0,
          fadeOutEnd: 52.0,
          farWiden: 1.9,
        },
      ]
    : [
        {
          name: 'near',
          // Ultra-lush thin curved blades: 1.8–2.8 cm foot width, 28–51 cm tall, 3 segments (5 tris/blade), 10 blades/clump!
          spec: { blades: 10, segments: 3, minWidth: 0.018, maxWidth: 0.028, minHeight: 0.28, maxHeight: 0.51, spread: 0.19, seed: 101 },
          gridCount: 98,
          spacing: 0.255,
          fadeInStart: -1,
          fadeInEnd: -1,
          fadeOutStart: 7.4,
          fadeOutEnd: 13.0,
          farWiden: 1.42,
        },
        {
          name: 'mid',
          spec: { blades: 7, segments: 2, minWidth: 0.028, maxWidth: 0.048, minHeight: 0.26, maxHeight: 0.47, spread: 0.30, seed: 202 },
          gridCount: 114,
          spacing: 0.50,
          fadeInStart: 5.8,
          fadeInEnd: 11.4,
          fadeOutStart: 16.0,
          fadeOutEnd: 31.0,
          farWiden: 1.65,
        },
        {
          name: 'far',
          spec: { blades: 5, segments: 2, minWidth: 0.050, maxWidth: 0.088, minHeight: 0.22, maxHeight: 0.39, spread: 0.48, seed: 303 },
          gridCount: 114,
          spacing: 1.22,
          fadeInStart: 15.5,
          fadeInEnd: 27.0,
          fadeOutStart: 32.0,
          fadeOutEnd: 76.0,
          farWiden: 1.95,
        },
      ];

  const grassGroup = new THREE.Group();
  grassGroup.name = 'meadow: grass';
  const ringStats: { name: string; clumps: number; trisPerClump: number }[] = [];
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  for (const cfg of rings) {
    const geo = buildClumpGeometry(cfg.spec, cfg.gridCount, cfg.spacing);
    geometries.push(geo);
    ringStats.push({
      name: cfg.name,
      clumps: cfg.gridCount * cfg.gridCount,
      trisPerClump: cfg.spec.blades * (cfg.spec.segments * 2 - 1),
    });

    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.name = `meadow: grass ${cfg.name}`;
    mat.fog = false;

    const vCol: N = varyingProperty('vec3', 'vBladeCol');
    const vDist: N = varyingProperty('float', 'vBladeDist');

    const aCell: N = attribute('cell', 'vec2');
    const aMeta: N = attribute('bladeMeta', 'vec4');
    const aBase: N = attribute('bladeBase', 'vec4');

    mat.vertexNode = Fn(() => {
      const sp = float(cfg.spacing);
      const camCell = floor(cameraPosition.xz.div(sp));
      const worldCell = camCell.add(aCell).toVar();
      const h1 = hash2(worldCell).toVar();
      const h2 = hash2(worldCell.add(vec2(37.1, 91.7))).toVar();
      const h3 = hash2(worldCell.add(vec2(-19.4, 53.3))).toVar();
      const h4 = hash2(worldCell.add(vec2(71.8, -41.2))).toVar();

      const jitter = vec2(h1, h2).sub(0.5).mul(cfg.spacing * 0.90);
      const clumpXZ = worldCell.mul(sp).add(jitter).toVar();

      // Exact matching meadow height.
      const rM = length(clumpXZ).toVar();
      const gentle = sin(clumpXZ.x.mul(0.042).add(0.4)).mul(cos(clumpXZ.y.mul(0.036).sub(0.3))).mul(0.38)
        .add(sin(clumpXZ.x.mul(0.09).sub(clumpXZ.y.mul(0.07)).add(1.1)).mul(0.14));
      const ringT = smoothstep(64, 185, rM).toVar();
      const hills = ringT.mul(ringT).mul(
        float(14.5).add(sin(clumpXZ.x.mul(0.021).add(clumpXZ.y.mul(0.015))).mul(7.5))
          .add(cos(clumpXZ.x.mul(0.034).sub(clumpXZ.y.mul(0.028))).mul(4.5)),
      );
      const groundY = gentle.add(hills).toVar();

      // Domain-warped radial distance from seamless texture breaks up circular edges completely.
      const toCam = clumpXZ.sub(cameraPosition.xz).toVar();
      const dist = length(toCam).toVar();
      const warpSample = (texture(noiseTex, clumpXZ.mul(0.024)) as N).level(0);
      const warp = warpSample.r.sub(0.5).mul(9.0).add(warpSample.g.sub(0.5).mul(4.0));
      const dW = dist.add(warp).toVar();

      const fadeIn = cfg.fadeInStart < 0 ? float(1) : smoothstep(cfg.fadeInStart, cfg.fadeInEnd, dW);
      const fadeOut = smoothstep(cfg.fadeOutEnd, cfg.fadeOutStart, dW);
      const keep = fadeIn.mul(fadeOut).mul(uDensity).toVar();
      const visMargin = keep.sub(h3.mul(0.84)).toVar();
      const clumpScale = smoothstep(0.0, 0.28, visMargin).toVar();

      // Tight frustum + behind-camera cull collapses invisible clumps outside clip volume.
      const clumpW = vec3(clumpXZ.x, groundY.add(0.28), clumpXZ.y).toVar();
      const clipC = (cameraProjectionMatrix as N).mul((cameraViewMatrix as N).mul(vec4(clumpW, 1))).toVar();
      const offScreen = clipC.w.lessThan(-0.9).or(abs(clipC.x).greaterThan(clipC.w.mul(1.16).add(0.85)));
      const cullOut = clumpScale.lessThan(0.01).or(offScreen).or(dist.greaterThan(cfg.fadeOutEnd + 5.5));

      const yaw = h4.mul(6.283185);
      const cy = cos(yaw), sy = sin(yaw);
      const t = aMeta.x.toVar();
      const side = aMeta.y.toVar();
      const hBlade = aMeta.z.toVar();

      const distNorm = clamp(dist.div(cfg.fadeOutEnd), 0, 1);
      const widen = mix(float(1.0), float(cfg.farWiden), distNorm).toVar();
      const lp = positionLocal.toVar();
      const ox = aBase.x, oz = aBase.y;
      const rx = lp.x.sub(ox).mul(widen).add(ox);
      const rz = lp.z.sub(oz).mul(widen).add(oz);
      const hMul = mix(0.76, 1.24, h1).mul(mix(0.38, 1.0, clumpScale));
      const ry = lp.y.mul(hMul);

      let lx: N = rx.mul(cy).add(rz.mul(sy));
      let lz: N = rz.mul(cy).sub(rx.mul(sy));
      lx = lx.add(h2.sub(0.5).mul(0.11).mul(t));
      lz = lz.add(h3.sub(0.5).mul(0.11).mul(t));

      // ---- Rolling wind waves sweeping across the meadow!
      const windDir = vec2(0.86, 0.51);
      const along = dot(clumpXZ, windDir).toVar();
      const crossW = dot(clumpXZ, vec2(-0.51, 0.86));
      const gustSample = (texture(noiseTex, clumpXZ.mul(0.018).sub(windDir.mul(uTime.mul(0.055)))) as N).level(0).r;
      const wave1 = sin(along.mul(0.24).sub(uTime.mul(2.4)).add(gustSample.mul(3.8))).mul(0.5).add(0.5);
      const wave2 = sin(along.mul(0.50).add(crossW.mul(0.15)).sub(uTime.mul(3.3)).add(h4.mul(1.8))).mul(0.5).add(0.5);
      const gust = pow(wave1, 1.5).mul(0.72).add(wave2.mul(0.28)).toVar();
      const flutter = sin(uTime.mul(4.9).add(hBlade.mul(12.0)).add(clumpXZ.x.mul(1.7))).mul(0.028);
      const bend = gust.mul(0.27).add(flutter).add(0.045).mul(uWind).mul(t).mul(t).toVar();
      lx = lx.add(windDir.x.mul(bend));
      lz = lz.add(windDir.y.mul(bend));
      const windDip = bend.mul(bend).mul(0.46);

      // ---- Persistent car press track (crushes blades flat & splays along tire path!).
      const tUv = clumpXZ.add(TRAIL_HALF).div(TRAIL_HALF * 2);
      const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
      const tr = (texture(trail.texture, clamp(tUv, 0.002, 0.998)) as N).level(0);
      const press = tr.r.mul(inside).toVar();
      const pushDir = tr.gb.mul(2).sub(1).toVar();
      const scuff = tr.a.mul(inside).toVar();

      const flatY = ry.mul(mix(1.0, 0.10, press)).sub(windDip).toVar();
      const pushAmt = press.mul(t).mul(0.36);
      const wx = clumpXZ.x.add(lx).add(pushDir.x.mul(pushAmt));
      const wz = clumpXZ.y.add(lz).add(pushDir.y.mul(pushAmt));
      const wy = groundY.add(max(flatY, 0.012));
      const worldPos = vec3(wx as N, wy as N, wz as N).toVar();

      // ---- Analytic oriented-box shadow under & behind the car (grounds the car into the grass, 0 extra samplers!).
      const relC = clumpXZ.sub(uCarPose.xy).toVar();
      const sunOff = uSunDir.xz.mul(-1.05 / 0.28).mul(clamp(float(0.28).div(max(uSunDir.y, 0.14)), 0.4, 2.2));
      const shP = relC.sub(sunOff.mul(0.35)).toVar();
      const scx = shP.x.mul(uCarPose.w).sub(shP.y.mul(uCarPose.z));
      const scz = shP.x.mul(uCarPose.z).add(shP.y.mul(uCarPose.w));
      const bodyShadow = smoothstep(1.22, 0.72, abs(scx)).mul(smoothstep(2.68, 1.85, abs(scz))).toVar();
      // Extended cast shadow from car body along -sunDir.
      const castP = relC.sub(sunOff.mul(0.95)).toVar();
      const ccx = castP.x.mul(uCarPose.w).sub(castP.y.mul(uCarPose.z));
      const ccz = castP.x.mul(uCarPose.z).add(castP.y.mul(uCarPose.w));
      const castShadow = smoothstep(1.28, 0.65, abs(ccx)).mul(smoothstep(2.95, 1.95, abs(ccz))).mul(0.75);
      const carLit = float(1).sub(max(bodyShadow, castShadow).mul(0.72)).toVar();

      // ---- Exact ground color match underneath this clump!
      const gCol = sampleMeadowGroundAlbedo(noiseTex, clumpXZ, true).toVar();
      const bladeTone = mix(0.86, 1.15, hBlade);
      const dryTip = smoothstep(0.66, 0.98, hBlade.mul(0.7).add(h1.mul(0.3))).mul(0.24);
      const tipLift = mix(1.48, 1.02, smoothstep(14.0, 56.0, dist));
      const rootAo = mix(0.38, 0.88, smoothstep(14.0, 56.0, dist));
      const shadeT = mix(rootAo, tipLift, pow(t, 0.76));
      const tipWarm = mix(vec3(1, 1, 1), vec3(1.16, 1.08, 0.68), t.mul(dryTip.add(0.14)));
      const albedo = gCol.mul(shadeT).mul(bladeTone).mul(tipWarm).toVar();
      albedo.assign(mix(albedo, albedo.mul(vec3(0.46, 0.42, 0.34)), scuff.mul(0.72)));

      const nUp = normalize(vec3(pushDir.x.mul(press.mul(0.5)).add(windDir.x.mul(gust.mul(0.42))), 1.0, pushDir.y.mul(press.mul(0.5)).add(windDir.y.mul(gust.mul(0.42))))).toVar();
      const bYawX = aBase.z.mul(cy).add(aBase.w.mul(sy));
      const bYawZ = aBase.z.mul(sy).negate().add(aBase.w.mul(cy));
      const foldN = normalize(nUp.add(vec3(bYawX.mul(side.mul(0.34)), 0.0, bYawZ.mul(side.mul(0.34))))).toVar();

      const viewDir = normalize(cameraPosition.sub(worldPos)).toVar();
      const ndl = clamp(dot(foldN, uSunDir).mul(0.55).add(0.45), 0.14, 1.0);
      const direct = uSunColor.mul(ndl).mul(mix(0.42, 1.14, smoothstep(0.0, 0.85, t))).mul(carLit);
      const ambient = uSkyColor.mul(mix(0.40, 0.96, t)).add(vec3(0.025, 0.032, 0.015));

      // Golden backlit translucency when looking toward the low evening sun!
      const back = pow(clamp(dot(viewDir.negate(), uSunDir), 0, 1), 3.1);
      const trans = back.mul(smoothstep(0.15, 0.95, t)).mul(mix(1.0, 0.22, press)).mul(carLit).mul(mix(1.0, 0.28, smoothstep(22, 68, dist))).toVar();

      const halfV = normalize(uSunDir.add(viewDir));
      const spec = pow(clamp(dot(foldN, halfV), 0, 1), 16.0).mul(smoothstep(0.25, 0.95, t)).mul(gust.mul(0.85).add(0.15)).mul(carLit).mul(mix(1.0, 0.18, press));

      const lit = albedo.mul(direct.add(ambient)).add(uSunColor.mul(gCol.mul(3.4).add(vec3(0.12, 0.14, 0.02))).mul(trans.mul(0.82))).add(uSunColor.mul(spec.mul(0.22)));

      vCol.assign(lit);
      vDist.assign(dist);

      const finalClip = (cameraProjectionMatrix as N).mul((cameraViewMatrix as N).mul(vec4(worldPos, 1)));
      return cullOut.select(vec4(0, 0, 2, 1), finalClip);
    })();

    mat.fragmentNode = Fn(() => {
      const fogT = smoothstep(32, 195, vDist).mul(0.48);
      const fogCol = mix(uSkyColor.mul(0.68), uSunColor.mul(0.58), 0.36);
      return vec4(mix(vCol, fogCol, fogT), 1);
    })();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `meadow: grass ${cfg.name}`;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    grassGroup.add(mesh);
    materials.push(mat);
  }

  scene.add(grassGroup);

  const update = (time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, carX: number, carZ: number, carYaw: number): void => {
    uTime.value = time;
    uSunDir.value.copy(sunDir).normalize();
    uSunColor.value.copy(sunColor);
    uSkyColor.value.copy(skyColor);
    uCarPose.value.set(carX, carZ, Math.sin(carYaw), Math.cos(carYaw));
  };

  return {
    ground,
    grassGroup,
    ringStats,
    uniforms: { time: uTime, wind: uWind, sunDir: uSunDir, sunColor: uSunColor, skyColor: uSkyColor, density: uDensity },
    update,
    setVisible: (on: boolean) => { grassGroup.visible = on; },
    dispose: () => {
      noiseTex.dispose();
      gGeo.dispose();
      gMat.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
