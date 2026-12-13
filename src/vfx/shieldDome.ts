/**
 * Fresnel Energy-Lattice Protective Shield Domes (`ShieldDomes`), ported from Exo Genesis into Fresnel Engine:
 *  - Additive translucent hemisphere/sphere glowing sharply along the Fresnel grazing rim (`pow(1 - |N·V|, 2.4)`)
 *    with a slowly drifting latitude/longitude holographic lattice.
 *  - Automatically detects drops in `charge` between frames to trigger an impact flash pulse (`hit`).
 *
 * WebGPU / TSL: one unlit `MeshBasicNodeMaterial` per dome (additive, two-sided, no depth write) whose `colorNode`
 * is the Fresnel + lattice term; charge / hit / time are uniforms, so nothing recompiles while domes pulse. The
 * lattice is in the dome's object space (unit sphere), the Fresnel term in world space, both per fragment.
 */
import * as THREE from 'three/webgpu';
import { abs, atan, dot, float, Fn, fract, max, min, normalize, normalWorld, positionGeometry, positionWorld, cameraPosition, pow, smoothstep, uniform, vec4 } from 'three/tsl';

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Per-dome uniforms (exposed for tests and tooling). */
export interface ShieldUniforms {
  readonly color: THREE.UniformNode<'color', THREE.Color>;
  readonly charge: THREE.UniformNode<'float', number>;
  readonly hit: THREE.UniformNode<'float', number>;
  readonly time: THREE.UniformNode<'float', number>;
}

/**
 * The shield dome material: additive Fresnel rim + drifting lat/long lattice, brightened by `hit`, dimmed by low
 * `charge` (`a = (0.05 + rim·0.55 + grid·(0.25 + rim))·(0.35 + 0.65·charge) + hit·(0.25 + rim·0.6)`).
 */
export function createShieldMaterial(color: THREE.ColorRepresentation): { material: THREE.MeshBasicNodeMaterial; uniforms: ShieldUniforms } {
  const uColor = uniform(new THREE.Color(color));
  const uCharge = uniform(1);
  const uHit = uniform(0);
  const uTime = uniform(0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  mat.name = 'shield dome';
  mat.fog = false;
  mat.lights = false;
  mat.colorNode = Fn(() => {
    const local = positionGeometry as N;
    const view = normalize((cameraPosition as N).sub(positionWorld));
    // |N·V| is two-sided: the inside of the dome (back faces) gets the same rim.
    const rim = pow(max(float(1).sub(abs(dot(normalize(normalWorld as N), view))), 0.0), 2.4);
    const lat = abs(fract(local.y.mul(6.0).sub((uTime as N).mul(0.15))).sub(0.5));
    const lon = abs(fract(atan(local.z, local.x).mul(3.8197).add((uTime as N).mul(0.05))).sub(0.5));
    // GLSL original: smoothstep(0.06, 0.0, d) — written with ascending edges (WGSL needs low < high).
    const grid = float(1).sub(smoothstep(0.0, 0.06, min(lat, lon).sub(0.01))).mul(0.35);
    const a = float(0.05).add(rim.mul(0.55)).add(grid.mul(rim.add(0.25)))
      .mul((uCharge as N).mul(0.65).add(0.35))
      .add((uHit as N).mul(rim.mul(0.6).add(0.25)));
    return vec4((uColor as N).mul((uHit as N).mul(1.5).add(1.0)), a);
  })();
  return {
    material: mat,
    uniforms: {
      color: uColor as unknown as ShieldUniforms['color'],
      charge: uCharge as unknown as ShieldUniforms['charge'],
      hit: uHit as unknown as ShieldUniforms['hit'],
      time: uTime as unknown as ShieldUniforms['time'],
    },
  };
}

interface Entry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicNodeMaterial;
  u: ShieldUniforms;
  lastCharge: number;
  hit: number;
}

export interface ShieldLook {
  id: string;
  x: number;
  y?: number;
  z: number;
  radius: number;
  /** `0..1` current shield charge; dropping triggers an automatic impact flash. */
  charge: number;
  up: boolean;
}

export class ShieldDomes {
  readonly group = new THREE.Group();
  private readonly entries = new Map<string, Entry>();
  private readonly geo = new THREE.SphereGeometry(1, 36, 18);
  private readonly color: THREE.Color;
  private readonly heightAt?: (x: number, z: number) => number;

  constructor(options: { color?: THREE.ColorRepresentation; heightAt?: (x: number, z: number) => number } = {}) {
    this.group.name = 'fresnel-shields';
    this.color = new THREE.Color(options.color ?? '#7fe8ff');
    this.heightAt = options.heightAt;
  }

  get activeCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.mesh.visible) n++;
    return n;
  }

  /** Current impact-flash level (`0..1`) of dome `id` (0 if unknown). */
  hitLevel(id: string): number {
    return this.entries.get(id)?.hit ?? 0;
  }

  /** The uniforms of dome `id` (for tooling / tests), if it exists. */
  uniformsOf(id: string): ShieldUniforms | undefined {
    return this.entries.get(id)?.u;
  }

  /** Sync all active domes for this frame (any omitted IDs are disposed & removed). */
  sync(shields: readonly ShieldLook[], timeSec: number, dt: number): void {
    const seen = new Set<string>();
    for (const s of shields) {
      seen.add(s.id);
      let e = this.entries.get(s.id);
      if (!e) {
        const { material, uniforms } = createShieldMaterial(this.color);
        const mesh = new THREE.Mesh(this.geo, material);
        mesh.name = `shield ${s.id}`;
        mesh.renderOrder = 5;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        e = { mesh, mat: material, u: uniforms, lastCharge: s.charge, hit: 0 };
        this.entries.set(s.id, e);
      }
      if (s.charge < e.lastCharge - 1e-4) e.hit = 1;
      e.lastCharge = s.charge;
      e.hit = Math.max(0, e.hit - dt * 3);
      e.mesh.visible = s.up;
      if (!s.up) continue;

      const y = s.y ?? (this.heightAt ? this.heightAt(s.x, s.z) : 0);
      e.mesh.position.set(s.x, y, s.z);
      e.mesh.scale.setScalar(s.radius);
      e.u.charge.value = s.charge;
      e.u.hit.value = e.hit;
      e.u.time.value = timeSec;
    }

    for (const [id, e] of this.entries) {
      if (seen.has(id)) continue;
      this.group.remove(e.mesh);
      e.mat.dispose();
      this.entries.delete(id);
    }
  }

  dispose(): void {
    for (const e of this.entries.values()) {
      this.group.remove(e.mesh);
      e.mat.dispose();
    }
    this.entries.clear();
    this.geo.dispose();
  }
}
