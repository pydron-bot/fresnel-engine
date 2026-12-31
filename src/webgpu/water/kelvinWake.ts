/**
 * The wake of a boat under way (`KelvinWakeField`): not only foam, the water itself rises. Two arms at 19.5°, the
 * waves between them, the ridge the bow pushes up and the propeller's wash, worked out on the processor into a small
 * texture (height, two slopes, foam) that `StormSea`'s `pro` hooks read, so it is the same on WebGPU and WebGL 2.
 *
 * It is drawn for the course and speed of the moment, so in a tight turn the arms swing round with the hull. The foam
 * that stays where it was made is `FoamField`'s.
 *
 * `createHullCutoutController` leaves the water out inside an open hull, so that no wave stands in the cockpit.
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, float, max, smoothstep, texture, uniform, vec2,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface KelvinBoatInput {
  x: number;
  z: number;
  /** Heading radians: bow points along `(sin yaw, cos yaw)`. */
  yaw: number;
  /** Speed through the water, m/s. */
  speed: number;
  /** Hull length and beam, m. */
  length: number;
  beam: number;
}

/** The wake at a place: how far the water is raised, m, and its foam 0 … 1. Pass `out` to make no new object. */
export function evalKelvinWake(px: number, pz: number, boat: KelvinBoatInput, time: number, out = { height: 0, foam: 0 }): { height: number; foam: number } {
  out.height = out.foam = 0;
  const spd = Math.max(0, boat.speed);
  if (spd < 0.25) return out;
  const fx = Math.sin(boat.yaw), fz = Math.cos(boat.yaw);
  const rx = fz, rz = -fx;
  const dx = px - boat.x, dz = pz - boat.z;
  // Local coordinates: `along` positive ahead of bow, negative astern; `side` starboard.
  const along = dx * fx + dz * fz;
  const side = dx * rx + dz * rz;
  const absSide = Math.abs(side);
  const halfLen = boat.length * 0.5;
  const halfBeam = boat.beam * 0.5;
  const spdNorm = Math.min(1.25, Math.pow(spd / 13.0, 0.72));
  const foamNorm = Math.max(0, Math.min(1.15, (spd - 1.4) / 10.5));

  // Bow pushed ridge flaring smoothly from the stem into the twin V-arms (low & realistic, never as high as the hull).
  const bowDist = Math.hypot(along - halfLen * 0.88, side * 1.35);
  const bowH = Math.exp(-bowDist * bowDist * 0.48) * 0.28 * spdNorm;
  const bowFoam = Math.exp(-bowDist * bowDist * 0.72) * 0.56 * foamNorm;

  out.height = bowH;
  out.foam = Math.min(1, bowFoam);
  if (along > halfLen + 4) return out;
  // Anchor the V vertex cleanly right at the bow shoulder so both arms meet at a sharp apex.
  const astern = Math.max(0, halfLen * 0.88 - along);
  if (astern <= 0 || astern > 110) return out;

  // Classic Kelvin wedge half-angle: tan(19.47°) ≈ 0.3536.
  const armCenter = astern * 0.3536 + Math.min(halfBeam * 0.36, astern * 0.22);
  const armWidth = 0.62 + astern * 0.036;
  const armDist = absSide - armCenter;
  const decay = Math.exp(-astern * 0.015) * spdNorm;
  // Foam clings strictly to freshly breaking cusp crests near the boat (wave slopes stay clear lit/shaded water!).
  const foamDecay = Math.exp(-astern * 0.035) * foamNorm;
  const ridgeEnv = Math.exp(-(armDist * armDist) / (armWidth * armWidth));
  // Steep outer trough right beside the raised crest makes one face catch bright sun & the back drop into dark shade.
  const outerDist = absSide - (armCenter + armWidth * 1.42);
  const outerWave = -Math.exp(-(outerDist * outerDist) / (armWidth * armWidth * 1.10)) * 0.60;
  // Continuous cusp arm + crisp en echelon wavelets.
  const feather = 0.78 + 0.22 * Math.cos(armDist * 1.95 + astern * 0.58 - time * 3.6);
  const armH = (ridgeEnv * feather + outerWave) * 0.56 * decay;
  const crestCap = Math.pow(ridgeEnv, 3.2);
  const armFoam = crestCap * (0.72 + 0.28 * Math.max(0, Math.cos(armDist * 1.95 + astern * 0.58 - time * 3.6))) * 0.86 * foamDecay;

  // Curved transverse stern wave arcs strictly inside the wedge.
  const insideMask = absSide < armCenter - armWidth * 0.45 ? 1 - Math.pow(absSide / Math.max(armCenter, 0.6), 2) : 0;
  const arcDist = Math.hypot(astern, side * 0.55);
  const trans = Math.sin(arcDist * 0.88 - time * 3.4) * insideMask * 0.19 * decay;
  // Narrow central prop-wash turbulence ribbon strictly behind the transom (clear water separates prop & V arms).
  const pastStern = Math.max(0, -halfLen * 0.85 - along);
  const sternOn = along < -halfLen * 0.65 ? Math.min(1, (-halfLen * 0.65 - along) / 1.5) : 0;
  const washWidth = 0.48 + pastStern * 0.030;
  const washFoam = sternOn * Math.exp(-(absSide * absSide) / (washWidth * washWidth)) * Math.exp(-pastStern * 0.048) * 0.58 * foamNorm;

  out.height = bowH + armH + trans;
  out.foam = Math.min(1, Math.max(bowFoam, armFoam, washFoam));
  return out;
}

/**
 * Pure CPU check: true if `(px, pz)` lies strictly inside the rounded boat hull footprint (used to keep open
 * cockpits 100% dry).
 */
export function insideHullFootprint(px: number, pz: number, boat: Pick<KelvinBoatInput, 'x' | 'z' | 'yaw' | 'length' | 'beam'>, inset = 0.08): boolean {
  const fx = Math.sin(boat.yaw), fz = Math.cos(boat.yaw);
  const rx = fz, rz = -fx;
  const dx = px - boat.x, dz = pz - boat.z;
  const along = dx * fx + dz * fz;
  const side = Math.abs(dx * rx + dz * rz);
  const hl = Math.max(0.2, boat.length * 0.5 - inset);
  const hb = Math.max(0.2, boat.beam * 0.5 - inset);
  if (Math.abs(along) > hl) return false;
  // Tapered pointed bow for `along > 0`, fuller stern transom for `along <= 0`.
  const widthHere = along > 0 ? hb * Math.sqrt(Math.max(0, 1 - Math.pow(along / hl, 1.8))) : hb * (1 - 0.12 * Math.pow(-along / hl, 3));
  return side < widthHere;
}

/**
 * TSL shader cutout returning `0` strictly inside the boat's tapered hull footprint and `1` everywhere outside.
 */
export function createHullCutoutController(): {
  cutoutNode: (worldXZ: N) => N;
  /** Null: no boat, and no hole. */
  update: (boat: KelvinBoatInput | null) => void;
} {
  const uPos = uniform(new THREE.Vector2(0, 0));
  const uFwd = uniform(new THREE.Vector2(0, 1));
  const uDims = uniform(new THREE.Vector2(4.2, 1.6)); // halfLen, halfBeam
  const uOn = uniform(0);
  const cutoutNode = (worldXZ: N): N => {
    const rel = worldXZ.sub(uPos).toVar();
    const along = rel.x.mul(uFwd.x).add(rel.y.mul(uFwd.y)).toVar();
    const side = abs(rel.x.mul(uFwd.y).sub(rel.y.mul(uFwd.x))).toVar();
    const tBow = clamp(along.div(uDims.x), 0, 1);
    const tStern = clamp(along.negate().div(uDims.x), 0, 1);
    const wMax = along.greaterThan(0)
      .select(uDims.y.mul(clamp(float(1).sub(tBow.mul(tBow)), 0, 1).sqrt()), uDims.y.mul(float(1).sub(tStern.mul(tStern).mul(0.12))));
    const inLen = smoothstep(uDims.x.add(0.08), uDims.x.sub(0.06), abs(along));
    const inWid = smoothstep(wMax.add(0.06), max(wMax.sub(0.12), float(0.05)), side);
    return float(1).sub(inLen.mul(inWid).mul(uOn));
  };
  return {
    cutoutNode,
    update(boat: KelvinBoatInput | null): void {
      uOn.value = boat ? 1 : 0;
      if (!boat) return;
      uPos.value.set(boat.x, boat.z);
      uFwd.value.set(Math.sin(boat.yaw), Math.cos(boat.yaw));
      uDims.value.set(Math.max(0.5, boat.length * 0.5 - 0.14), Math.max(0.35, boat.beam * 0.5 - 0.12));
    },
  };
}

/** A square of water that travels with the boat, `res` × `res` cells of 8 bytes, sent whole when it has moved. */
export class KelvinWakeField {
  readonly span: number;
  readonly res: number;
  readonly texture: THREE.DataTexture;
  readonly uCenter = uniform(new THREE.Vector2(0, 0));
  /** 0 none, 1 there; in between it fades. */
  readonly uActive = uniform(0);
  private readonly half: Uint16Array;
  private readonly heights: Float32Array;
  private readonly foams: Float32Array;
  private readonly here = { height: 0, foam: 0 };

  constructor(span = 120, res = 128) {
    this.span = span;
    this.res = res;
    this.heights = new Float32Array(res * res);
    this.foams = new Float32Array(res * res);
    this.half = new Uint16Array(res * res * 4);
    this.texture = new THREE.DataTexture(this.half, res, res, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.name = 'openWater: kelvin wake height';
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
    this.texture.userData.keepCpuData = true;
  }

  update(boat: KelvinBoatInput, time: number): void {
    if (boat.speed < 0.25) {
      this.uActive.value = 0;
      return;
    }
    this.uActive.value = 1;
    const fx = Math.sin(boat.yaw), fz = Math.cos(boat.yaw);
    const cx = boat.x - fx * 38;
    const cz = boat.z - fz * 38;
    this.uCenter.value.set(cx, cz);

    const n = this.res;
    const cell = this.span / n;
    const x0 = cx - this.span * 0.5;
    const z0 = cz - this.span * 0.5;
    for (let j = 0; j < n; j++) {
      const wz = z0 + (j + 0.5) * cell;
      const row = j * n;
      for (let i = 0; i < n; i++) {
        const wx = x0 + (i + 0.5) * cell;
        const r = evalKelvinWake(wx, wz, boat, time, this.here);
        this.heights[row + i] = r.height;
        this.foams[row + i] = r.foam;
      }
    }
    const inv2c = 1 / (2 * cell);
    for (let j = 0; j < n; j++) {
      const jm = Math.max(0, j - 1), jp = Math.min(n - 1, j + 1);
      for (let i = 0; i < n; i++) {
        const im = Math.max(0, i - 1), ip = Math.min(n - 1, i + 1);
        const h = this.heights[j * n + i];
        const sx = (this.heights[j * n + ip] - this.heights[j * n + im]) * inv2c * 2.9;
        const sz = (this.heights[jp * n + i] - this.heights[jm * n + i]) * inv2c * 2.9;
        const fm = this.foams[j * n + i];
        const o = (j * n + i) * 4;
        this.half[o] = THREE.DataUtils.toHalfFloat(h);
        this.half[o + 1] = THREE.DataUtils.toHalfFloat(sx);
        this.half[o + 2] = THREE.DataUtils.toHalfFloat(sz);
        this.half[o + 3] = THREE.DataUtils.toHalfFloat(fm);
      }
    }
    this.texture.needsUpdate = true;
    this.texture.userData.keepCpuData = true;
  }

  /** No boat any more: the water comes to rest over two seconds. Call it each frame in place of `update`. */
  rest(dt: number): void {
    this.uActive.value = Math.max(0, this.uActive.value - Math.max(0, dt) / 2);
  }

  sampleNode(worldXZ: N): { height: N; sx: N; sz: N; foam: N; mask: N } {
    const tNode = texture(this.texture, vec2(0));
    const rel = worldXZ.sub(this.uCenter).toVar();
    const uv = rel.div(this.span).add(0.5);
    const inside = smoothstep(0.5, 0.44, max(abs(rel.x), abs(rel.y)).div(this.span)).mul(this.uActive);
    const s = tNode.sample(uv).level(float(0)).toVar();
    return {
      height: s.x.mul(inside),
      sx: s.y.mul(inside),
      sz: s.z.mul(inside),
      foam: s.w.mul(inside),
      mask: inside,
    };
  }

  /** Bilinear CPU sample of the Kelvin V-wake height delta (m) so floating buoys ride the boat's wake waves! */
  sampleHeight(worldX: number, worldZ: number): number {
    if (this.uActive.value <= 0) return 0;
    const u = ((worldX - this.uCenter.value.x) / this.span + 0.5) * this.res - 0.5;
    const v = ((worldZ - this.uCenter.value.y) / this.span + 0.5) * this.res - 0.5;
    if (u < 0 || v < 0 || u >= this.res - 1 || v >= this.res - 1) return 0;
    const i = Math.floor(u), j = Math.floor(v);
    const fx = u - i, fz = v - j;
    const n = this.res;
    const a = this.heights[j * n + i] * (1 - fx) + this.heights[j * n + i + 1] * fx;
    const b = this.heights[(j + 1) * n + i] * (1 - fx) + this.heights[(j + 1) * n + i + 1] * fx;
    return (a * (1 - fz) + b * fz) * this.uActive.value;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
