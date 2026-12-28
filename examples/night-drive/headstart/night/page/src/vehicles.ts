/** Stand-in vehicles: a side drawn and pulled to width. Where their lamps sit is what matters here. */
import * as THREE from 'three/webgpu';
import { attribute, mix, normalize, normalWorld, varying, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LightStrip } from './lightStrip';
import { nightLight } from './nightLight';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export interface Model {
  name: string; long: number; wide: number; tall: number;
  /** Lamp heights, half distances and faces' radii; small amber or red lamps (x, y, z from the middle, colour). */
  head: [number, number, number]; tail: [number, number, number];
  marks: [number, number, number, 'amber' | 'red'][];
}
const marks = (x: number, y: number, z: number, c: 'amber' | 'red', n: number): [number, number, number, 'amber' | 'red'][] => Array.from({ length: n }, (_, i) => [n > 1 ? -x + (2 * x * i) / (n - 1) : 0, y, z, c]);
export const MODELS: Model[] = [
  { name: 'sedan', long: 4.8, wide: 1.84, tall: 1.45, head: [0.66, 0.66, 0.075], tail: [0.86, 0.7, 0.09], marks: [] },
  { name: 'wagon', long: 4.7, wide: 1.9, tall: 1.72, head: [0.76, 0.7, 0.08], tail: [1.02, 0.76, 0.1], marks: [] },
  { name: 'pickup', long: 5.8, wide: 2.02, tall: 1.92, head: [0.94, 0.78, 0.09], tail: [1.05, 0.88, 0.1], marks: [] },
  { name: 'semi', long: 21.5, wide: 2.55, tall: 4.1, head: [1.02, 0.92, 0.1], tail: [0.95, 1.0, 0.09], marks: [...marks(0.9, 2.95, -9.4, 'amber', 5), ...marks(1.18, 4.0, 10.74, 'red', 2), ...marks(0.25, 4.02, 10.74, 'red', 3), ...[-5, 0, 5].flatMap((z) => [[-1.28, 1.15, z, 'amber'], [1.28, 1.15, z, 'amber']] as [number, number, number, 'amber'][])] },
];

function shape(index: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, r: number, gr: number, b: number, own: number) => {
    const n = g.getAttribute('position').count, c = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) c.set([r, gr, b, own], i * 4);
    g.setAttribute('aPaint', new THREE.BufferAttribute(c, 4)); g.deleteAttribute('uv');
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  /** Side outline, nose at -z; `inset` narrows it. */
  const side = (at: [number, number][], wide: number, bevel: number, c: [number, number, number, number]) => {
    const s = new THREE.Shape(at.map(([z, y]) => new THREE.Vector2(-z, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth: wide - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 4 }).translate(0, 0, -(wide / 2 - bevel)).rotateY(Math.PI / 2);
    paint(g, ...c);
  };
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, c: [number, number, number, number]) => paint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), ...c);
  const wheels = (r: number, x: number, zs: number[]) => { for (const z of zs) for (const k of [-1, 1]) paint(new THREE.CylinderGeometry(r, r, 0.24, 18).rotateZ(Math.PI / 2).translate(k * x, r, z), 0.018, 0.018, 0.018, 0); };
  const GLASS: [number, number, number, number] = [0.012, 0.014, 0.016, 0], BODY: [number, number, number, number] = [1, 1, 1, 1], DARK: [number, number, number, number] = [0.03, 0.03, 0.03, 0];
  if (index === 0) {
    side([[-2.3, 0.34], [-2.34, 0.62], [-2.05, 0.8], [-0.95, 0.94], [1.9, 0.98], [2.3, 0.92], [2.34, 0.5], [2.2, 0.32]], 1.84, 0.07, BODY);
    side([[-0.95, 0.9], [-0.2, 1.36], [0.9, 1.38], [1.75, 0.95]], 1.52, 0.09, GLASS);
    side([[-0.18, 1.34], [0.0, 1.4], [0.75, 1.41], [0.98, 1.35]], 1.4, 0.03, BODY);
    wheels(0.33, 0.8, [-1.45, 1.4]);
  } else if (index === 1) {
    side([[-2.2, 0.4], [-2.26, 0.78], [-1.95, 0.98], [-1.05, 1.08], [2.2, 1.12], [2.28, 0.6], [2.2, 0.4]], 1.9, 0.07, BODY);
    side([[-1.05, 1.04], [-0.4, 1.6], [1.75, 1.63], [2.12, 1.08]], 1.6, 0.08, GLASS);
    side([[-0.42, 1.58], [-0.2, 1.68], [1.7, 1.7], [1.85, 1.58]], 1.5, 0.03, BODY);
    wheels(0.37, 0.82, [-1.4, 1.35]);
  } else if (index === 2) {
    side([[-2.8, 0.5], [-2.85, 1.0], [-2.6, 1.16], [-1.3, 1.22], [2.8, 1.22], [2.84, 0.62], [2.7, 0.5]], 2.02, 0.06, BODY);
    side([[-1.3, 1.18], [-0.7, 1.8], [0.75, 1.82], [0.95, 1.2]], 1.7, 0.08, GLASS);
    side([[-0.72, 1.78], [-0.5, 1.9], [0.6, 1.91], [0.78, 1.78]], 1.6, 0.03, BODY);
    box(1.6, 0.08, 1.7, 0, 1.24, 1.9, DARK);
    wheels(0.41, 0.86, [-1.85, 1.75]);
  } else {
    side([[-10.6, 0.5], [-10.65, 1.5], [-10.2, 1.75], [-9.0, 1.85], [-7.2, 1.85], [-7.2, 0.5]], 2.3, 0.08, BODY);
    side([[-9.0, 1.7], [-8.75, 2.75], [-8.4, 3.3], [-6.6, 3.7], [-6.6, 1.0], [-9.0, 1.0]], 2.35, 0.08, BODY);
    box(2.0, 0.72, 0.06, 0, 2.3, -8.93, GLASS);
    box(2.55, 2.75, 16.2, 0, 2.62, 2.65, [0.62, 0.62, 0.6, 0]);
    box(1.0, 0.3, 16, 0, 1.05, 2.4, DARK);
    box(2.4, 0.12, 0.1, 0, 0.55, 10.7, [0.3, 0.3, 0.3, 0]);
    wheels(0.52, 1.1, [-9.7, -6.6, -5.3, 7.6, 8.9]);
  }
  return mergeGeometries(parts)!;
}
export const PAINTS = [0x7d8288, 0x22262b, 0xc9ccd0, 0x5d1417, 0x1b3357, 0xe6e4de, 0x3a4a3a, 0x8a6f4c];

export class Traffic {
  readonly meshes: THREE.InstancedMesh[];
  constructor(strip: LightStrip, each = 40) {
    const paint = varying(attribute('aPaint', 'vec4'), 'vPaint') as N, own = varying(attribute('aOwn', 'vec3'), 'vOwn') as N;
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.colorNode = nightLight(strip, () => ({ normal: normalize(normalWorld), albedo: mix(paint.xyz, own, paint.w), back: vec3(0.004) })) as never;
    this.meshes = MODELS.map((m, i) => {
      const geo = shape(i);
      geo.setAttribute('aOwn', new THREE.InstancedBufferAttribute(new Float32Array(each * 3), 3));
      const mesh = new THREE.InstancedMesh(geo, mat, each);
      mesh.count = 0; mesh.frustumCulled = false; mesh.name = m.name;
      return mesh;
    });
  }
  begin(): void { for (const m of this.meshes) m.count = 0; }
  put(model: number, at: THREE.Matrix4, hex: number): void {
    const m = this.meshes[model], i = m.count++;
    m.setMatrixAt(i, at);
    const c = new THREE.Color(hex);
    (m.geometry.getAttribute('aOwn') as THREE.InstancedBufferAttribute).setXYZ(i, c.r, c.g, c.b);
  }
  end(): void { for (const m of this.meshes) { m.instanceMatrix.needsUpdate = true; m.geometry.getAttribute('aOwn').needsUpdate = true; } }
}
