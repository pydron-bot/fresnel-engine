/**
 * Faint visible headlight cones in the air, adapted directly from Storm Rescue's `lights.ts` volumetric cone shader.
 * Batched into **1 single instanced draw** (`MAX_CONES = HEADLIGHT_SLOTS * 2`), hidden by day (`visible = false`).
 * Stronger in fog, rain, dust, and blackout darkness; fades softly near the camera so a cone never fills the screen.
 */
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  float,
  normalLocal,
  positionLocal,
  positionWorld,
  positionViewDirection,
  smoothstep,
  transformNormalToView,
  uniform,
  varying,
  vec4,
} from 'three/tsl';
import { NO_DEPTH } from '../../src/webgpu/core/world';
import { keepSceneVelocity } from '../../src/webgpu/post/velocity';
import { HEADLIGHT_HALF_W, HEADLIGHT_REACH_HIGH, HEADLIGHT_REACH_LOW, type HeadlightSlots } from '../../src/kits/urban/index';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const MAX_CONES = 12; // HEADLIGHT_SLOTS (6) × 2 lamps
const TIP_R = 0.22;
const END_R_LOW = 3.2;
const END_R_HIGH = 4.6;

export interface HeadlightAirState {
  night: number;
  rain: number;
  fog: number;
  dust: number;
  cityGlow: number;
}

export class HeadlightCones {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.MeshBasicNodeMaterial;
  private readonly aCone: THREE.InstancedBufferAttribute;
  private readonly level = uniform(0);
  private readonly m = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  constructor() {
    // Unit-length cone along +z from tip (z=0) to end (z=1), scaled per instance for low/high beam reach & spread.
    const geo = new THREE.CylinderGeometry(1, TIP_R / END_R_LOW, 1, 14, 1, true);
    geo.translate(0, 0.5, 0);
    geo.rotateX(Math.PI / 2);
    this.aCone = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CONES * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCone', this.aCone);

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    mat.name = 'curbside-headlight-cones';
    mat.lights = false;
    mat.fog = false;
    mat.userData.noWorldLight = true;
    // Light in the air moves with nothing: what is behind it keeps its motion.
    keepSceneVelocity(mat);

    const vCone = varying(attribute('aCone', 'vec4'), 'vHlCone') as N; // rgb = tint * strength, a = unused
    const along = positionLocal.z.clamp(0, 1) as N;
    const facing = (transformNormalToView(normalLocal) as N).dot(positionViewDirection).abs();
    const near = smoothstep(float(3.5), float(22), positionWorld.distance(cameraPosition));
    const a = facing.pow(2.2).mul(float(1).sub(along).clamp(0, 1).pow(1.9)).mul(smoothstep(0, 0.025, along)).mul(near).mul(this.level);
    mat.colorNode = vec4(vCone.xyz.mul(a), 1);

    this.material = mat;
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_CONES);
    this.mesh.name = 'curbside-headlight-cones';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 1.2;
    this.mesh.layers.set(NO_DEPTH);
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Sync cones from active `HeadlightSlots` once per frame (0 draws by day or when empty). */
  update(slots: HeadlightSlots, maxCars: number, air: HeadlightAirState): number {
    const airFactor = (0.022 + 0.036 * air.rain + 0.044 * air.fog + 0.024 * air.dust + 0.056 * (1 - air.cityGlow)) * air.night;
    this.level.value = airFactor;
    if (airFactor <= 0.004 || maxCars <= 0) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return 0;
    }

    let n = 0;
    const data = this.aCone.array as Float32Array;
    const limit = Math.min(maxCars, slots.slots.length);
    for (let i = 0; i < limit && n < MAX_CONES; i++) {
      const st = slots.slots[i];
      const eff = st.strength * st.weight;
      if (!st.key || eff <= 0.01 || st.mask <= 0) continue;
      const high = st.mode > 0.5;
      const len = high ? HEADLIGHT_REACH_HIGH * 0.44 : HEADLIGHT_REACH_LOW * 0.34;
      const endR = high ? END_R_HIGH : END_R_LOW;
      this.fwd.set(st.fx, st.fy + (high ? 0.04 : -0.04), st.fz).normalize();
      this.quat.setFromUnitVectors(this.zAxis, this.fwd);
      this.scale.set(endR, endR * (high ? 0.72 : 0.48), len);
      const gain = eff * (high ? 1.45 : 0.95);
      const r = (1.0 - 0.14 * st.colorMix) * gain;
      const g = (0.91 + 0.02 * st.colorMix) * gain;
      const b = (0.74 + 0.26 * st.colorMix) * gain;

      for (let side = 0; side < 2 && n < MAX_CONES; side++) {
        if ((st.mask & (side === 0 ? 1 : 2)) === 0) continue;
        const off = side === 0 ? -HEADLIGHT_HALF_W : HEADLIGHT_HALF_W;
        this.pos.set(st.x + st.rx * off, st.y, st.z + st.rz * off);
        this.m.compose(this.pos, this.quat, this.scale);
        this.mesh.setMatrixAt(n, this.m);
        data[n * 4] = r;
        data[n * 4 + 1] = g;
        data[n * 4 + 2] = b;
        data[n * 4 + 3] = 1;
        n++;
      }
    }

    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.aCone.needsUpdate = true;
    }
    return n;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
