/**
 * Dedicated local headlight-beam rain volume (`BeamLitRain`, Job 296).
 *
 * Instead of trying to brighten sparse rain drops scattered across a 44×44×26 m world box,
 * this draws a small pool of `150–250` instanced streaks (default `200`, `100` per headlamp)
 * **strictly inside** the twin forward cones `2–16 m` ahead of a pair of headlights:
 *  - **1 draw call**, additive blending, `depthWrite: false`, `0` streaks outside the beams.
 *  - Screen-space minimum width (`>= 1.8 px` at the chase camera by default) so streaks stay
 *    crisp and readable instead of vanishing between pixel centres.
 *  - Hidden (`mesh.visible = false`) whenever gain `<= 0.002` (dry, daytime, off, or no beams).
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  cross,
  float,
  Fn,
  fract,
  length,
  max,
  normalize,
  positionGeometry,
  select,
  smoothstep,
  sqrt,
  uniform,
  uv,
  vec3,
  vec4,
} from 'three/tsl';

export interface BeamLitRainOptions {
  /** Total instanced streaks split evenly between the two headlamps (default `200`). */
  streaks?: number;
  /** Near distance ahead of each headlamp in metres (default `2.0`). */
  minRange?: number;
  /** Far distance ahead of each headlamp in metres (default `16.0`). */
  maxRange?: number;
  /** Lateral separation from a car's front-bar centre to each headlamp in metres (default `0.72`). */
  halfTrack?: number;
  /** Outer cone half-angle in degrees (default `13.5`). */
  halfAngleDeg?: number;
  /** Minimum projected streak width in pixels at the camera (default `1.8`). */
  minWidthPx?: number;
  /** Seed for deterministic placement (default `296`). */
  seed?: number;
}

export interface BeamPairInput {
  /** Car front-bar midpoint (m, world space). */
  x: number;
  y: number;
  z: number;
  /** Unit forward direction of the headlights. */
  dx: number;
  dy: number;
  dz: number;
  /** Optional colour tint (linear RGB, default warm halogen `[1.0, 0.94, 0.80]`). */
  r?: number;
  g?: number;
  b?: number;
  /** Effective beam strength (default `1.0`). */
  strength?: number;
  /** Optional headlamp half-track override (m). */
  halfTrack?: number;
}

/** Deterministic PRNG (Mulberry32) so captures match frame-for-frame. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pure CPU cone-placement bounds check used by unit tests. */
export function sampleBeamStreakLocal(
  uAxial: number,
  latFrac: number,
  phase: number,
  opts: { minRange?: number; maxRange?: number; halfAngleDeg?: number } = {},
): { dist: number; lat: number; vOff: number; coneR: number; rFrac: number } {
  const minR = opts.minRange ?? 2.0;
  const maxR = opts.maxRange ?? 16.0;
  const tanHalf = Math.tan(((opts.halfAngleDeg ?? 13.5) * Math.PI) / 180);
  const dist = minR + clamp01(uAxial) * (maxR - minR);
  const coneR = 0.22 + dist * tanHalf;
  const lat = Math.max(-1, Math.min(1, latFrac)) * coneR * 0.86;
  const vertMax = Math.sqrt(Math.max(0.01, coneR * coneR - lat * lat));
  const yFrac = 1 - 2 * (((phase % 1) + 1) % 1);
  const vOff = yFrac * vertMax * 0.86;
  const rFrac = Math.hypot(lat, vOff) / coneR;
  return { dist, lat, vOff, coneR, rFrac };
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export class BeamLitRain {
  readonly count: number;
  readonly minRange: number;
  readonly maxRange: number;
  readonly halfTrack: number;
  readonly halfAngleDeg: number;
  readonly minWidthPx: number;
  readonly mesh: THREE.Mesh;

  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly mat: THREE.MeshBasicNodeMaterial;
  private readonly uTime = uniform(0);
  private readonly uGain = uniform(0);
  private readonly uPxPerMeter = uniform(0.00145);
  private readonly uColor = uniform(new THREE.Vector3(1.0, 0.94, 0.80));
  private readonly uFallDir = uniform(new THREE.Vector3(0.06, -0.996, 0.02));
  private readonly uOriginL = uniform(new THREE.Vector3(0, 0.72, 0));
  private readonly uOriginR = uniform(new THREE.Vector3(0, 0.72, 0));
  private readonly uDir = uniform(new THREE.Vector3(0, -0.04, -1));
  private readonly uRight = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uUp = uniform(new THREE.Vector3(0, 1, 0));
  private simTime = 0;

  constructor(scene: THREE.Scene, options: BeamLitRainOptions = {}) {
    this.count = Math.max(2, Math.round(options.streaks ?? 200));
    this.minRange = options.minRange ?? 2.0;
    this.maxRange = options.maxRange ?? 16.0;
    this.halfTrack = options.halfTrack ?? 0.72;
    this.halfAngleDeg = options.halfAngleDeg ?? 13.5;
    this.minWidthPx = Math.max(1.5, options.minWidthPx ?? 1.8);

    const rng = mulberry32(options.seed ?? 296);
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.attributes.position = base.attributes.position;
    this.geo.attributes.uv = base.attributes.uv;
    this.geo.instanceCount = this.count;
    base.dispose();

    // Per-streak seed: (lampSide 0|1, uAxial 0..1, latFrac -1..1, phase 0..1)
    const aBeam = new Float32Array(this.count * 4);
    // Per-streak style: (speed, length, brightness, reserved)
    const aStyle = new Float32Array(this.count * 4);
    for (let i = 0; i < this.count; i++) {
      const side = i < this.count / 2 ? 0 : 1;
      aBeam[i * 4 + 0] = side;
      aBeam[i * 4 + 1] = rng();
      aBeam[i * 4 + 2] = rng() * 2 - 1;
      aBeam[i * 4 + 3] = rng();
      aStyle[i * 4 + 0] = 1.65 + rng() * 1.1; // fall cycles / s inside local cone
      aStyle[i * 4 + 1] = 0.55 + rng() * 0.45; // streak length (m)
      aStyle[i * 4 + 2] = 0.65 + rng() * 0.35; // per-streak brightness
      aStyle[i * 4 + 3] = 0;
    }
    this.geo.setAttribute('aBeam', new THREE.InstancedBufferAttribute(aBeam, 4));
    this.geo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(aStyle, 4));

    const tanHalf = Math.tan((this.halfAngleDeg * Math.PI) / 180);
    const beamAttr = attribute('aBeam', 'vec4');
    const styleAttr = attribute('aStyle', 'vec4');

    const uMinR = float(this.minRange);
    const uMaxR = float(this.maxRange);
    const uTan = float(tanHalf);
    const uHalfPx = float(this.minWidthPx * 0.5);

    const origin = select(beamAttr.x.lessThan(0.5), this.uOriginL, this.uOriginR);
    const dist = uMinR.add(beamAttr.y.mul(uMaxR.sub(uMinR)));
    const coneR = float(0.22).add(dist.mul(uTan));
    const lat = beamAttr.z.mul(coneR).mul(0.86);
    const vertMax = sqrt(max(float(0.01), coneR.mul(coneR).sub(lat.mul(lat))));
    const yFrac = float(1.0).sub(fract(beamAttr.w.add(this.uTime.mul(styleAttr.x))).mul(2.0));
    const vOff = yFrac.mul(vertMax).mul(0.86);
    const center = origin.add(this.uDir.mul(dist)).add(this.uRight.mul(lat)).add(this.uUp.mul(vOff));

    // Radial & axial mask passed straight via a simple recomputed scalar in fragment (zero extra varyings needed).
    const rFrac = length(vec3(lat, vOff, float(0))).div(max(float(0.05), coneR));
    const axialMask = smoothstep(float(0.0), float(0.18), beamAttr.y).mul(float(1.0).sub(smoothstep(float(0.76), float(1.0), beamAttr.y)));
    const radialMask = float(1.0).sub(smoothstep(float(0.45), float(1.0), rFrac));
    // Fade streaks that cross close to the ground plane (y <= 0.15 m) so they don't poke straight through asphalt.
    const aboveRoad = smoothstep(float(0.05), float(0.45), center.y);
    const instAlpha = axialMask.mul(radialMask).mul(aboveRoad).mul(styleAttr.z);

    this.mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });

    this.mat.positionNode = Fn(() => {
      const viewDir = normalize(cameraPosition.sub(center));
      const sideRaw = cross(viewDir, this.uFallDir);
      const sideLen = max(float(0.0001), length(sideRaw));
      const side = sideRaw.div(sideLen);
      const camDist = length(cameraPosition.sub(center));
      const halfW = max(float(0.011), camDist.mul(this.uPxPerMeter).mul(uHalfPx));
      const halfL = styleAttr.y.mul(0.5);
      // positionGeometry.x in [-0.5, 0.5], .y in [-0.5, 0.5]
      return center.add(side.mul(positionGeometry.x.mul(2.0).mul(halfW))).add(this.uFallDir.mul(positionGeometry.y.mul(-2.0).mul(halfL)));
    })();

    this.mat.outputNode = Fn(() => {
      const pUv = uv();
      const crossFade = float(1.0).sub(smoothstep(float(0.18), float(0.5), abs(pUv.x.sub(0.5))));
      const alongFade = smoothstep(float(0.0), float(0.16), pUv.y).mul(smoothstep(float(1.0), float(0.24), pUv.y));
      const alpha = clamp(crossFade.mul(alongFade).mul(instAlpha).mul(this.uGain), float(0.0), float(1.0));
      return vec4(this.uColor.mul(alpha), alpha);
    })();

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'beam-lit-rain';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 16;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /**
   * Update the twin headlight beam rain volume.
   * Pass `beam = null` or `gain <= 0.002` to hide completely (`0` draw calls).
   */
  update(
    dt: number,
    beam: BeamPairInput | null,
    options: {
      rain?: number;
      night?: number;
      gain?: number;
      windX?: number;
      windZ?: number;
      heightPx?: number;
      fovDeg?: number;
    } = {},
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    this.simTime += safeDt;
    this.uTime.value = this.simTime;

    const rain = options.rain ?? 0;
    const night = options.night ?? 0;
    const g = options.gain ?? (beam ? rain * night * (beam.strength ?? 1.0) * 1.15 : 0);
    if (!beam || g <= 0.002) {
      this.uGain.value = 0;
      this.mesh.visible = false;
      return;
    }

    const dLen = Math.hypot(beam.dx, beam.dy, beam.dz) || 1;
    const fx = beam.dx / dLen;
    const fy = beam.dy / dLen;
    const fz = beam.dz / dLen;
    // right = normalize(forward x worldUp)
    let rx = -fz;
    let rz = fx;
    const rLen = Math.hypot(rx, rz) || 1;
    rx /= rLen;
    rz /= rLen;
    // up = right x forward
    const ux = rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = -rx * fy;

    const ht = beam.halfTrack ?? this.halfTrack;
    this.uOriginL.value.set(beam.x - rx * ht, beam.y, beam.z - rz * ht);
    this.uOriginR.value.set(beam.x + rx * ht, beam.y, beam.z + rz * ht);
    this.uDir.value.set(fx, fy, fz);
    this.uRight.value.set(rx, 0, rz);
    this.uUp.value.set(ux, uy, uz);

    const wx = (options.windX ?? 1.2) * 0.05;
    const wz = (options.windZ ?? 0.4) * 0.05;
    this.uFallDir.value.set(wx, -1, wz).normalize();

    const heightPx = Math.max(120, options.heightPx ?? 720);
    const fovRad = ((options.fovDeg ?? 55) * Math.PI) / 180;
    this.uPxPerMeter.value = (2 * Math.tan(fovRad * 0.5)) / heightPx;

    this.uColor.value.set(beam.r ?? 1.0, beam.g ?? 0.94, beam.b ?? 0.80);
    this.uGain.value = Math.min(1.5, Math.max(0, g));
    this.mesh.visible = true;
  }

  /** Set explicit simulation time for reproducible single-frame comparisons. */
  setTime(seconds: number): void {
    this.simTime = seconds;
    this.uTime.value = seconds;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
