/** The land of the meadow page, and the tracks the car presses into it (the blades are in `meadowField.ts`). */
import * as THREE from 'three/webgpu';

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
