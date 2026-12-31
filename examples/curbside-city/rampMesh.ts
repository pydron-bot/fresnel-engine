/**
 * Curbside stunt-ramp drawing (`examples/curbside-city/rampMesh.ts`) — v6.1.0, port of the original's
 * `render/rampMesh.ts` on node materials:
 *  - until props.glb's `ramp` / `kicker` / `pier_ramp` models are in (the prop instancer draws those, one
 *    instanced batch per kind), every ramp as one instanced wedge: one draw call. The slope is painted with
 *    yellow-and-black chevrons pointing up it and a white lip, the sides with hazard stripes, and the yellow
 *    glows a little at night, so a ramp reads from 60 m up at speed;
 *  - always: three pulsing amber chevrons on the road in front of each ramp pointing the way in (the original's
 *    `GLOW.chevron` glow quads), all in one instanced additive draw.
 * Both are in the scene from the start (so the load-time prewarm compiles them); with no ramps (the City) they
 * are hidden and draw nothing, and the chevrons only draw with a ramp within `CHEVRON_RANGE` of the action.
 */
import * as THREE from 'three/webgpu';
import { NO_CUT, setShadowCut } from '../../src/webgpu/core/shadowCut';
import { abs, attribute, float, fract, max, mix, sin, smoothstep, step, uniform, uv, vec3 } from 'three/tsl';
import type { Ramp } from '../../src/kits/vehicles/index';

/** A unit wedge: footprint 1×1 centred on the origin, rising from 0 at z = -0.5 to 1 at z = +0.5 (`aFace`: 0 slope, 1 sides, 2 back). */
function wedge(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const face: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], f: number) => {
    // a-b-c-d counter-clockwise seen from outside; uv (0,0) (1,0) (1,1) (0,1).
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    for (let i = 0; i < 6; i++) face.push(f);
  };
  const tri = (a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[], f: number) => {
    pos.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
    for (let i = 0; i < 3; i++) face.push(f);
  };
  const h = 0.5;
  // Slope: low edge at z = -h, lip at z = +h, y = 1.
  quad([h, 0, -h], [-h, 0, -h], [-h, 1, h], [h, 1, h], 0);
  // Back (the drop), facing +z.
  quad([-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h], 2);
  // Sides.
  tri([h, 0, -h], [h, 1, h], [h, 0, h], [0, 0], [1, 1], [1, 0], 1);
  tri([-h, 0, -h], [-h, 0, h], [-h, 1, h], [0, 0], [1, 0], [1, 1], 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  g.setAttribute('aFace', new THREE.BufferAttribute(new Float32Array(face), 1));
  g.computeVertexNormals();
  return g;
}

/** Approach chevrons per ramp, their spacing back from the ramp's foot and their size (the original's `drawGlows`). */
const CHEVRONS = 3;
const CHEVRON_BACK = 3;
const CHEVRON_STEP = 2.6;
const CHEVRON_WIDTH = 2.2;
const CHEVRON_LENGTH = 1.6;
/** The chevrons draw only while a ramp is this close to the focus (m): no draw call across the rest of the map. */
const CHEVRON_RANGE = 160;

export class CurbsideRampMesh {
  /** The painted wedges (until the GLB models take over). */
  readonly wedges: THREE.InstancedMesh;
  /** The approach chevrons on the road. */
  readonly chevrons: THREE.InstancedMesh;
  private readonly uNight = uniform(0);
  private readonly uTime = uniform(0);
  private readonly wedgeMat: THREE.MeshStandardNodeMaterial;
  private readonly chevronMat: THREE.MeshBasicNodeMaterial;
  private readonly ramps: readonly Ramp[];

  constructor(scene: THREE.Scene, ramps: readonly Ramp[]) {
    this.ramps = ramps;
    // --- Wedges: the slope painted in the shader ---
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0.05 });
    mat.name = 'curbside-ramps';
    const face = attribute('aFace', 'float');
    const ru = uv();
    const yellow = vec3(1.0, 0.72, 0.06);
    const dark = vec3(0.07, 0.07, 0.08);
    // Slope: chevrons pointing up it, a white lip at the top and white edges.
    const chev = step(0.5, fract(ru.y.mul(3).add(abs(ru.x.sub(0.5)).mul(1.6))));
    const edge = step(0.9, ru.y).add(step(ru.x, 0.06)).add(step(0.94, ru.x)).clamp(0, 1);
    const slope = mix(mix(dark, yellow, chev), vec3(0.95), edge);
    // Sides: hazard stripes.
    const stripe = step(0.5, fract(ru.x.add(ru.y).mul(4)));
    const side = mix(dark, yellow, stripe);
    const isSlope = step(face, 0.5);
    const isSide = step(face, 1.5).sub(isSlope);
    const colour = slope.mul(isSlope).add(side.mul(isSide)).add(vec3(0.16, 0.16, 0.18).mul(float(1).sub(isSlope).sub(isSide)));
    const mark = chev.mul(isSlope).add(stripe.mul(isSide));
    mat.colorNode = colour;
    setShadowCut(mat, NO_CUT);
    // The yellow glows a little at night, so a ramp still reads in the dark.
    mat.emissiveNode = colour.mul(mark).mul(this.uNight.mul(0.35).add(0.12));
    this.wedgeMat = mat;
    this.wedges = new THREE.InstancedMesh(wedge(), mat, Math.max(1, ramps.length));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3();
    const at = new THREE.Vector3();
    ramps.forEach((r, i) => {
      q.setFromAxisAngle(yAxis, r.heading);
      m.compose(at.set(r.x, 0, r.z), q, scale.set(r.width, r.height, r.length));
      this.wedges.setMatrixAt(i, m);
    });
    this.wedges.count = ramps.length;
    this.wedges.visible = ramps.length > 0;
    this.wedges.castShadow = true;
    this.wedges.receiveShadow = true;
    this.wedges.name = 'ramps';
    this.wedges.computeBoundingSphere();
    scene.add(this.wedges);

    // --- Approach chevrons: flat additive quads, local +Z (uv v) along the ramp's heading ---
    const quadGeo = new THREE.PlaneGeometry(1, 1);
    // Facing up (it is drawn from that side only), its uv v still along +Z.
    quadGeo.rotateX(-Math.PI / 2).rotateY(Math.PI);
    const n = ramps.length * CHEVRONS;
    const kAttr = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n)), 1);
    const cmat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending, fog: false });
    cmat.name = 'curbside-ramp-chevrons';
    const k = attribute('aChevron', 'float');
    // Chevron pointing to +v (the original's glow shape 3).
    const p = uv().mul(2).sub(1);
    const qx = abs(p.x);
    const d = abs(p.y.add(qx.mul(0.9)).sub(0.35));
    const shape = float(1).sub(smoothstep(0.08, 0.2, d)).mul(step(qx, 0.75)).mul(smoothstep(-0.8, -0.4, p.y));
    // Pulsing toward the ramp: the nearest chevron (k = 0) leads.
    const pulse = max(sin(this.uTime.mul(5).sub(k.mul(1.1))), 0).mul(0.65).add(0.35);
    cmat.colorNode = vec3(1.3, 0.85, 0.12).mul(shape.mul(pulse));
    cmat.opacityNode = float(1);
    this.chevronMat = cmat;
    this.chevrons = new THREE.InstancedMesh(quadGeo, cmat, Math.max(1, n));
    quadGeo.setAttribute('aChevron', kAttr);
    const s2 = new THREE.Vector3(CHEVRON_WIDTH, 1, CHEVRON_LENGTH);
    let i = 0;
    for (const r of ramps) {
      const fx = Math.sin(r.heading);
      const fz = Math.cos(r.heading);
      q.setFromAxisAngle(yAxis, r.heading);
      for (let c = 0; c < CHEVRONS; c++) {
        const back = r.length / 2 + CHEVRON_BACK + c * CHEVRON_STEP;
        m.compose(at.set(r.x - fx * back, 0.08, r.z - fz * back), q, s2);
        this.chevrons.setMatrixAt(i, m);
        kAttr.setX(i, c);
        i++;
      }
    }
    this.chevrons.count = n;
    this.chevrons.visible = n > 0;
    this.chevrons.renderOrder = 2;
    this.chevrons.name = 'ramp-chevrons';
    this.chevrons.computeBoundingSphere();
    scene.add(this.chevrons);
  }

  /** props.glb's ramp models are drawn now (the prop instancer): the painted wedges go, as in the original. */
  useGlbModels(): void {
    if (!this.wedges.parent) return;
    this.wedges.removeFromParent();
    this.wedges.geometry.dispose();
    this.wedgeMat.dispose();
  }

  /** Once a frame: `time` (s) pulses the chevrons, `night` (0..1) lifts the wedges' glow; (`x`, `z`): the focus. */
  update(time: number, night: number, x: number, z: number): void {
    this.uTime.value = time;
    this.uNight.value = night;
    let near = false;
    for (const r of this.ramps) {
      if (Math.abs(r.x - x) < CHEVRON_RANGE && Math.abs(r.z - z) < CHEVRON_RANGE) {
        near = true;
        break;
      }
    }
    this.chevrons.visible = near;
  }

  dispose(): void {
    this.useGlbModels();
    this.chevrons.removeFromParent();
    this.chevrons.geometry.dispose();
    this.chevronMat.dispose();
  }
}
