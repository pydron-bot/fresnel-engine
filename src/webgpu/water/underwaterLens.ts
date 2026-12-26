/**
 * Fresnel Engine — Underwater optics, Snell's window, light shafts, marine snow, split waterline meniscus,
 * and surfacing lens runoff drops (`src/webgpu/water/underwaterLens.ts`).
 *
 * Works cleanly on WebGPU and WebGL 2 via TSL `MeshBasicNodeMaterial`.
 * Zero extra full-screen scene copy required for the shafts, specks, meniscus band, and gravity-streaked lens drops.
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, exp, float, floor, fract, length, max, mix, pow, sin, smoothstep, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Cosine of water→air critical angle (`asin(1 / 1.333) ≈ 48.6°`). */
export const SNELL_CRITICAL_COS = Math.cos(Math.asin(1 / 1.333));

/** Pure CPU Snell's-window transmission factor (`0` total internal reflection … `1` bright window overhead). */
export function snellWindowTransmission(cosTheta: number): number {
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return sm(SNELL_CRITICAL_COS - 0.08, SNELL_CRITICAL_COS + 0.06, cosTheta);
}

/** Tracks submergence transitions and decays gravity-running lens droplets over ~3.8 s after surfacing. */
export class LensDropsController {
  private wasUnder = false;
  wetness = 0;
  age = 0;

  step(dt: number, eyeY: number, waterY: number): number {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    const isUnder = eyeY < waterY;
    if (isUnder) {
      this.wasUnder = true;
      this.wetness = 1;
      this.age = 0;
      return 0; // no lens drops while completely submerged
    }
    if (this.wasUnder) {
      this.wasUnder = false;
      this.wetness = 1;
      this.age = 0;
    }
    if (this.wetness > 0) {
      this.age += safeDt;
      this.wetness = Math.max(0, 1 - this.age / 3.8);
    }
    return this.wetness;
  }

  trigger(): void {
    this.wasUnder = false;
    this.wetness = 1;
    this.age = 0;
  }
}

export interface UnderwaterLensOptions {
  /** Number of drifting marine-snow specks (default `260`). */
  speckCount?: number;
  /** Number of volumetric sun light shafts (default `14`). */
  shaftCount?: number;
  /** Base underwater tint color (default tropical teal-blue `0x0a5a68`). */
  tintColor?: THREE.ColorRepresentation;
  /** Water level mean elevation, m (default `0`). */
  waterLevel?: number;
}

/**
 * Combined underwater & waterline camera rig:
 *  - Volumetric sun god-ray shafts (`1` draw)
 *  - Drifting marine-snow specks (`1` draw)
 *  - Screen-space waterline meniscus + underwater tint + gravity-streaking lens drops (`1` overlay quad)
 */
export class UnderwaterLensRig {
  readonly group = new THREE.Group();
  readonly overlayMesh: THREE.Mesh;
  readonly shaftsMesh: THREE.InstancedMesh;
  readonly specksPoints: THREE.Points;
  readonly drops = new LensDropsController();

  private readonly uTime = uniform(0);
  private readonly uSplitV = uniform(-0.5); // screen UV y of water surface (0 bottom .. 1 top; < 0 dry, > 1 fully under)
  private readonly uWaveAmp = uniform(0.02);
  private readonly uWaveTilt = uniform(0.0);
  private readonly uUnderAmount = uniform(0.0);
  private readonly uDrops = uniform(0.0);
  private readonly uSunTint = uniform(new THREE.Color(0.82, 0.96, 1.0));
  private readonly uWaterTint = uniform(new THREE.Color(0x0b5868));
  private readonly waterLevel: number;
  private readonly shaftBase: { x: number; z: number; scale: number; phase: number }[] = [];
  private readonly dummy = new THREE.Object3D();

  constructor(opts: UnderwaterLensOptions = {}) {
    this.waterLevel = opts.waterLevel ?? 0;
    this.uWaterTint.value.set(opts.tintColor ?? 0x0b5868);
    this.group.name = 'openWater: underwater rig';

    // 1. Volumetric god-ray sun shafts descending from surface.
    const shaftCount = opts.shaftCount ?? 14;
    const coneGeom = new THREE.CylinderGeometry(0.45, 2.8, 18, 10, 1, true);
    coneGeom.translate(0, -9, 0);
    const shaftMat = new THREE.MeshBasicNodeMaterial();
    shaftMat.transparent = true;
    shaftMat.depthWrite = false;
    shaftMat.blending = THREE.AdditiveBlending;
    shaftMat.side = THREE.DoubleSide;
    const suv = uv();
    const fadeY = smoothstep(0.0, 0.35, suv.y).mul(smoothstep(1.0, 0.72, suv.y));
    const flicker = sin(this.uTime.mul(0.8).add(suv.x.mul(18.0))).mul(0.22).add(0.78);
    shaftMat.colorNode = vec4(this.uSunTint.mul(fadeY).mul(flicker).mul(0.11).mul(this.uUnderAmount), 1);
    shaftMat.opacityNode = float(1);
    this.shaftsMesh = new THREE.InstancedMesh(coneGeom, shaftMat, shaftCount);
    this.shaftsMesh.name = 'openWater: light shafts';
    this.shaftsMesh.frustumCulled = false;
    for (let i = 0; i < shaftCount; i++) {
      const ang = (i / shaftCount) * Math.PI * 2 + (i % 3) * 0.4;
      const dist = 4 + (i % 5) * 4.5;
      this.shaftBase.push({ x: Math.cos(ang) * dist, z: Math.sin(ang) * dist, scale: 0.8 + (i % 4) * 0.35, phase: i * 1.7 });
    }
    this.group.add(this.shaftsMesh);

    // 2. Drifting marine-snow plankton/bubble specks around the camera underwater.
    const speckCount = opts.speckCount ?? 260;
    const pos = new Float32Array(speckCount * 3);
    let seed = 9187;
    const rand = () => {
      seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 3266489917) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < speckCount; i++) {
      pos[i * 3] = (rand() - 0.5) * 28;
      pos[i * 3 + 1] = -rand() * 14 - 0.25;
      pos[i * 3 + 2] = (rand() - 0.5) * 28;
    }
    const pGeom = new THREE.BufferGeometry();
    pGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pMat = new THREE.PointsNodeMaterial();
    pMat.transparent = true;
    pMat.depthWrite = false;
    pMat.sizeNode = float(2.5);
    pMat.colorNode = vec4(vec3(0.75, 0.94, 0.98), this.uUnderAmount.mul(0.55));
    this.specksPoints = new THREE.Points(pGeom, pMat);
    this.specksPoints.name = 'openWater: marine snow';
    this.specksPoints.frustumCulled = false;
    this.group.add(this.specksPoints);

    // 3. Camera-attached waterline split meniscus & gravity-running lens drop overlay (1 quad, zero scene copy).
    const qGeom = new THREE.PlaneGeometry(2, 2);
    const oMat = new THREE.MeshBasicNodeMaterial();
    oMat.transparent = true;
    oMat.depthTest = false;
    oMat.depthWrite = false;
    const p = uv();
    const t = this.uTime;
    // Live undulating waterline curve across the lens (`splitV` mapped from camera height vs wave height).
    const waveLine = this.uSplitV
      .add(p.x.sub(0.5).mul(this.uWaveTilt))
      .add(sin(p.x.mul(9.5).add(t.mul(2.1))).mul(this.uWaveAmp))
      .add(sin(p.x.mul(19.0).sub(t.mul(1.7))).mul(this.uWaveAmp.mul(0.45))).toVar();
    const below = smoothstep(waveLine.add(0.012), waveLine.sub(0.012), p.y).toVar();
    const meniscusDist = abs(p.y.sub(waveLine));
    const meniscus = float(1).sub(smoothstep(0.0, 0.018, meniscusDist)).mul(stepRange(this.uSplitV, -0.04, 1.04));

    // Gravity-running lens beads + trailing streaks after surfacing (`uDrops: 1 → 0`).
    const dCols = vec2(p.x.mul(16.0), p.y.mul(8.5).add(t.mul(0.55)));
    const cid = floor(dCols);
    const cf = fract(dCols).sub(0.5);
    const h = fract(sin(cid.x.mul(127.1).add(cid.y.mul(311.7))).mul(43758.5453));
    const beadPos = vec2(h.sub(0.5).mul(0.48), fract(t.mul(0.18 + 0.0).add(h.mul(4.1))).sub(0.5).mul(0.65));
    const dBead = length(vec2(cf.x.sub(beadPos.x).mul(1.2), cf.y.sub(beadPos.y)));
    const hasDrop = smoothstep(0.58, 0.72, h);
    const dropMask = float(1).sub(smoothstep(0.06, 0.14, dBead)).mul(hasDrop).mul(this.uDrops);
    const trail = smoothstep(0.05, 0.0, abs(cf.x.sub(beadPos.x))).mul(smoothstep(beadPos.y, beadPos.y.add(0.42), cf.y)).mul(smoothstep(0.65, 0.0, cf.y.sub(beadPos.y))).mul(hasDrop).mul(this.uDrops).mul(0.35);
    const dropHighlight = pow(clamp(float(1).sub(dBead.mul(9.0)), 0, 1), float(2.0)).mul(dropMask).mul(0.85);

    const underTint = this.uWaterTint.mul(below.mul(0.34).add(pow(clamp(float(1).sub(p.y), 0, 1), float(1.8)).mul(0.14)));
    const meniCol = vec3(0.76, 0.94, 0.96).mul(meniscus.mul(0.62));
    const dropCol = mix(vec3(0.78, 0.92, 0.98), vec3(1.0, 1.0, 1.0), dropHighlight).mul(max(dropMask.mul(0.38), trail));
    const alpha = clamp(max(max(below.mul(0.30).mul(clamp(this.uSplitV.mul(3.0), 0, 1)), meniscus.mul(0.70)), max(dropMask.mul(0.48), trail.mul(0.65))), 0, 0.85);

    oMat.colorNode = vec4(underTint.add(meniCol).add(dropCol), 1);
    oMat.opacityNode = alpha;

    this.overlayMesh = new THREE.Mesh(qGeom, oMat);
    this.overlayMesh.name = 'openWater: waterline overlay';
    this.overlayMesh.frustumCulled = false;
    this.overlayMesh.renderOrder = 999;
  }

  /** Attach overlay quad directly to the camera's near plane (`z = -0.35`). */
  attachToCamera(camera: THREE.PerspectiveCamera): void {
    this.overlayMesh.position.set(0, 0, -0.35);
    const h = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * 0.35;
    this.overlayMesh.scale.set(h * camera.aspect * 1.04, h * 1.04, 1);
    camera.add(this.overlayMesh);
  }

  update(
    dt: number,
    time: number,
    camera: THREE.PerspectiveCamera,
    sampleWaveY: (x: number, z: number) => number,
    sunDir: THREE.Vector3,
    state: number,
  ): void {
    this.uTime.value = time;
    const eye = camera.position;
    const localY = sampleWaveY(eye.x, eye.z);
    const dropWet = this.drops.step(dt, eye.y, localY);
    this.uDrops.value = dropWet;

    // Project waterline height at camera forward 0.5 m into NDC vertical coordinate `[0..1]`.
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const aheadX = eye.x + fwd.x * 1.5;
    const aheadZ = eye.z + fwd.z * 1.5;
    const waveAhead = sampleWaveY(aheadX, aheadZ);
    const dy = waveAhead - eye.y;
    const pitchBias = fwd.y;
    const ndcY = (dy / 1.5 - pitchBias) / Math.max(0.1, halfFov);
    const splitV = 0.5 + ndcY * 0.5;
    this.uSplitV.value = Math.max(-0.5, Math.min(1.6, splitV));
    this.uWaveAmp.value = 0.015 + state * 0.042;
    this.uWaveTilt.value = Math.max(-0.18, Math.min(0.18, (sampleWaveY(eye.x + 1.0, eye.z) - sampleWaveY(eye.x - 1.0, eye.z)) * 0.14));

    const under = THREE.MathUtils.clamp((localY + 0.35 - eye.y) / 0.7, 0, 1);
    this.uUnderAmount.value = under;
    this.overlayMesh.visible = this.uSplitV.value > -0.05 || dropWet > 0.01;
    this.shaftsMesh.visible = under > 0.02 && sunDir.y > 0.04;
    this.specksPoints.visible = under > 0.02;

    if (this.shaftsMesh.visible) {
      const sunQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDir.clone().normalize());
      for (let i = 0; i < this.shaftBase.length; i++) {
        const b = this.shaftBase[i];
        this.dummy.position.set(eye.x + b.x + Math.sin(time * 0.35 + b.phase) * 1.2, this.waterLevel, eye.z + b.z + Math.cos(time * 0.28 + b.phase) * 1.2);
        this.dummy.quaternion.copy(sunQ);
        this.dummy.scale.set(b.scale, 1.0, b.scale);
        this.dummy.updateMatrix();
        this.shaftsMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.shaftsMesh.instanceMatrix.needsUpdate = true;
    }
    if (this.specksPoints.visible) {
      this.specksPoints.position.set(
        eye.x + Math.sin(time * 0.15) * 0.6,
        this.waterLevel,
        eye.z + Math.cos(time * 0.12) * 0.6,
      );
    }
    void exp;
  }

  dispose(): void {
    this.overlayMesh.removeFromParent();
    this.overlayMesh.geometry.dispose();
    (this.overlayMesh.material as THREE.Material).dispose();
    this.shaftsMesh.geometry.dispose();
    (this.shaftsMesh.material as THREE.Material).dispose();
    this.specksPoints.geometry.dispose();
    (this.specksPoints.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}

function stepRange(v: N, lo: number, hi: number): N {
  return smoothstep(lo, lo + 0.02, v).mul(float(1).sub(smoothstep(hi - 0.02, hi, v)));
}
