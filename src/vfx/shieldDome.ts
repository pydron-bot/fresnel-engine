/**
 * Fresnel Energy-Lattice Protective Shield Domes (`ShieldDomes`), ported from Exo Genesis into Fresnel Engine:
 *  - Additive translucent hemisphere/sphere glowing sharply along the Fresnel grazing rim (`pow(1 - |N·V|, 2.4)`)
 *    with a slowly drifting latitude/longitude holographic lattice.
 *  - Automatically detects drops in `charge` between frames to trigger an impact flash pulse (`uHit`).
 */
import * as THREE from 'three';

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN;
varying vec3 vView;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vView = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

const FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uCharge;
uniform float uHit;
uniform float uTime;
varying vec3 vN;
varying vec3 vView;
varying vec3 vLocal;
void main() {
  #include <logdepthbuf_fragment>
  float rim = 1.0 - abs(dot(normalize(vN), normalize(vView)));
  rim = pow(rim, 2.4);
  float lat = abs(fract(vLocal.y * 6.0 - uTime * 0.15) - 0.5);
  float lon = abs(fract(atan(vLocal.z, vLocal.x) * 3.8197 + uTime * 0.05) - 0.5);
  float grid = smoothstep(0.06, 0.0, min(lat, lon) - 0.01) * 0.35;
  float a = (0.05 + rim * 0.55 + grid * (0.25 + rim)) * (0.35 + 0.65 * uCharge) + uHit * (0.25 + rim * 0.6);
  gl_FragColor = vec4(uColor * (1.0 + uHit * 1.5), a);
}`;

interface Entry {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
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

  /** Sync all active domes for this frame (any omitted IDs are disposed & removed). */
  sync(shields: readonly ShieldLook[], timeSec: number, dt: number): void {
    const seen = new Set<string>();
    for (const s of shields) {
      seen.add(s.id);
      let e = this.entries.get(s.id);
      if (!e) {
        const mat = new THREE.ShaderMaterial({
          vertexShader: VERT,
          fragmentShader: FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uColor: { value: this.color.clone() },
            uCharge: { value: 1 },
            uHit: { value: 0 },
            uTime: { value: 0 },
          },
        });
        const mesh = new THREE.Mesh(this.geo, mat);
        mesh.renderOrder = 5;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        e = { mesh, mat, lastCharge: s.charge, hit: 0 };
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
      e.mat.uniforms.uCharge.value = s.charge;
      e.mat.uniforms.uHit.value = e.hit;
      e.mat.uniforms.uTime.value = timeSec;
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
