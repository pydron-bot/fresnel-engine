/**
 * Unified 2D Vector Wind Field & Radial Gust Motor (`WindField`).
 * Shared across foliage shaders, grass blades, water waves, particles, and character bracing
 * so gusts visibly sweep across meadow -> trees -> lake in unison. The GPU side is a set of TSL uniform nodes
 * (`uniforms`) read by `FoliageSystem`'s node-material wind features.
 */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

export class WindField {
  strength = 0.85;
  readonly direction = new THREE.Vector2(0.86, 0.51).normalize();
  /**
   * Shared GPU uniforms consumed by the foliage & grass shaders. They are TSL uniform nodes (use them directly in
   * node graphs); each also has the `{ value }` shape of a classic three uniform, so legacy GLSL code that does
   * `Object.assign(shader.uniforms, wind.uniforms)` keeps working.
   */
  readonly uniforms = {
    uWindTime: uniform(0),
    uWindStrength: uniform(0.85),
    uWindDir: uniform(new THREE.Vector2(0.86, 0.51)),
    /** Active radial gust: (x, z, radius, amplitude). */
    uGust: uniform(new THREE.Vector4(0, 0, 1, 0)),
  };

  private gustAge = 99;
  private gustPeak = 0;

  triggerGust(x: number, z: number, amplitude = 2.4): void {
    this.uniforms.uGust.value.set(x, z, 2.0, amplitude);
    this.gustAge = 0;
    this.gustPeak = amplitude;
  }

  update(dt: number): void {
    this.uniforms.uWindTime.value += dt;
    this.uniforms.uWindStrength.value = this.strength;
    this.uniforms.uWindDir.value.copy(this.direction);

    if (this.gustAge < 4.5) {
      this.gustAge += dt;
      const radius = 2.0 + this.gustAge * 14.0;
      const amp = this.gustPeak * Math.exp(-this.gustAge * 0.95);
      this.uniforms.uGust.value.z = radius;
      this.uniforms.uGust.value.w = amp;
    } else {
      this.uniforms.uGust.value.w = 0;
    }
  }

  /** Sample wind vector at world (x, z) on CPU (for character bracing / particle physics). */
  sampleAt(x: number, z: number, out = new THREE.Vector2()): THREE.Vector2 {
    const t = this.uniforms.uWindTime.value;
    const wave = 0.72 + 0.28 * Math.sin(x * 0.06 + z * 0.04 - t * 1.4);
    out.copy(this.direction).multiplyScalar(this.strength * wave);
    const g = this.uniforms.uGust.value;
    if (g.w > 0.02) {
      const dx = x - g.x;
      const dz = z - g.z;
      const dist = Math.hypot(dx, dz) + 0.01;
      const band = Math.exp(-Math.pow((dist - g.z) * 0.14, 2));
      out.x += (dx / dist) * g.w * band;
      out.y += (dz / dist) * g.w * band;
    }
    return out;
  }
}
