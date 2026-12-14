/**
 * Faked light as additive quads (1:1 original Curbside `render/glowSprites.ts`, on TSL): headlight cones and lamp
 * flares, tail and brake lights, light trails, wet-road smears, indicators and hazards, light-bar flares and siren
 * wash, beacons, underglow. All of them in ONE instanced mesh — one draw call — refilled each frame:
 * `begin()`, `add…()`, `end()`. Adding light this way costs no real lights, so lit materials never recompile and the
 * per-pixel lighting cost stays flat. Each quad's shape is drawn analytically in the fragment (crisp at any size, no
 * texture); colour is linear and may exceed 1 (it is added).
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, float, Fn, If, length, max, pow, smoothstep, step, uv, varying, vec2, vec4 } from 'three/tsl';

/** Where a headlight cone's two lamps sit, as a fraction of its half-width (callers size the cone to put them on the model's). */
export const BEAM_LAMP = 0.16;

/** Shapes a glow quad can take. */
export const GLOW = {
  /** Soft round blob: lamp halos, light flares, siren wash. */
  disc: 0,
  /** Headlight beam: two lamps at the near edge (v = 0) spreading forward to v = 1. */
  cone: 1,
  /** Thin soft ring. */
  ring: 2,
  /** Arrowhead pointing to +v. */
  chevron: 3,
  /** Soft rounded bar: tail-light strips. */
  bar: 4,
  /** Light shaft / streak: bright at v = 0, fading toward v = 1. */
  beam: 5,
  /** One soft cone from a point at v = 0 widening to the far end: a searchlight's beam. */
  search: 6,
} as const;
export type GlowShape = (typeof GLOW)[keyof typeof GLOW];

/** Typed loosely: TSL graphs mix many node types (checked by compiling them on both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The shape's alpha at the quad's uv (the original fragment shader, shape for shape). */
export function glowShapeAlpha(shape: N, uvNode: N): N {
  return Fn(() => {
    const p = uvNode.mul(2).sub(1);
    const a = float(0).toVar();
    If(shape.lessThan(0.5), () => {
      const d = max(float(1).sub(length(p)), 0);
      a.assign(d.mul(d));
    })
      .ElseIf(shape.lessThan(1.5), () => {
        // Beam: one cone from each lamp at ±BEAM_LAMP, spreading and merging ahead, plus a hot spot at each lamp.
        const v = uvNode.y.clamp(0, 1);
        const ax = abs(p.x);
        const cx = float(BEAM_LAMP).add(v.mul(0.12));
        const w = float(0.05).add(v.mul(0.42));
        const beam = float(1).sub(smoothstep(0.35, 1.0, abs(ax.sub(cx)).div(w))).toVar();
        // The two cones overlap in the middle; don't let the overlap double up.
        beam.assign(max(beam, float(0.8).mul(float(1).sub(smoothstep(0, cx.add(w.mul(0.6)), ax))).mul(step(0.25, v))));
        const hot = float(1).sub(smoothstep(0, 0.1, abs(ax.sub(BEAM_LAMP)).add(v.mul(0.9))));
        a.assign(beam.mul(pow(float(1).sub(v), 1.4)).mul(smoothstep(0, 0.05, v)).add(hot.mul(0.7)));
      })
      .ElseIf(shape.lessThan(2.5), () => {
        a.assign(float(1).sub(smoothstep(0, 0.12, abs(length(p).sub(0.82)))));
      })
      .ElseIf(shape.lessThan(3.5), () => {
        const qx = abs(p.x);
        const d = abs(p.y.add(qx.mul(0.9)).sub(0.35));
        a.assign(float(1).sub(smoothstep(0.08, 0.2, d)).mul(step(qx, 0.75)).mul(smoothstep(-0.8, -0.4, p.y)));
      })
      .ElseIf(shape.lessThan(4.5), () => {
        const q = abs(p).sub(vec2(0.55, 0));
        const d = length(max(q, vec2(0)));
        const b = max(float(1).sub(d.div(0.45)), 0);
        a.assign(b.mul(b));
      })
      .ElseIf(shape.lessThan(5.5), () => {
        const f = float(1).sub(uvNode.y);
        a.assign(f.mul(f).mul(float(1).sub(smoothstep(0.2, 1.0, abs(p.x)))));
      })
      .Else(() => {
        // Searchlight: a cone from the lamp, soft-edged, fading with distance.
        const v = uvNode.y.clamp(0, 1);
        const x = abs(p.x).div(float(0.06).add(v.mul(0.94)));
        a.assign(float(1).sub(smoothstep(0.3, 1.0, x)).mul(pow(float(1).sub(v), 1.2)).mul(smoothstep(0, 0.03, v)));
      });
    return a;
  })();
}

/** Below this a whole-buffer upload is cheaper than update ranges. */
const WHOLE_UPLOAD_BYTES = 8192;

function uploadRange(a: THREE.BufferAttribute | THREE.InstancedBufferAttribute, count: number): void {
  a.clearUpdateRanges();
  if ((a.array as Float32Array).byteLength > WHOLE_UPLOAD_BYTES) a.addUpdateRange(0, Math.max(1, count) * a.itemSize);
  a.needsUpdate = true;
}

/** One instanced draw of additive glow quads, refilled every frame. */
export class GlowSprites {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.MeshBasicNodeMaterial;
  /** Per instance: linear colour (rgb) and shape (w). */
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private count = 0;
  private areaNow = 0;

  constructor(readonly capacity = 640) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGlow', this.look);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    mat.name = 'fe-glow-sprites';
    mat.fog = false;
    mat.lights = false;
    const glow = varying(attribute('aGlow', 'vec4'), 'vGlow');
    const a = glowShapeAlpha(glow.w, uv());
    mat.colorNode = vec4(glow.xyz.mul(a), 1);
    mat.opacityNode = float(1);
    this.material = mat;
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'glows';
  }

  begin(): void {
    this.count = 0;
    this.areaNow = 0;
  }

  /** Glows in the current (or, between frames, the last) frame. */
  get drawn(): number {
    return this.count;
  }

  /** Their quad area, m² (the fill estimate). */
  get area(): number {
    return this.areaNow;
  }

  /**
   * A quad lying flat at height y, centred at (x, z), `length` along the heading (nose along (sin h, cos h); the
   * shape's +v points that way) and `width` across it.
   */
  addFlat(x: number, y: number, z: number, heading: number, width: number, length: number, r: number, g: number, b: number, shape: GlowShape): void {
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    this.m.set(-c * width, s * length, 0, x, 0, 0, 1, y, s * width, c * length, 0, z, 0, 0, 0, 1);
    if (this.push(r, g, b, shape)) this.areaNow += Math.abs(width * length);
  }

  /** A quad standing upright at (x, y), facing `yaw`, `width` wide and `height` tall above y. */
  addUpright(x: number, y: number, z: number, yaw: number, width: number, height: number, r: number, g: number, b: number, shape: GlowShape): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    this.m.set(c * width, 0, s, x, 0, height, 0, y + height / 2, -s * width, 0, c, z, 0, 0, 0, 1);
    if (this.push(r, g, b, shape)) this.areaNow += Math.abs(width * height);
  }

  /** The quad matrix of the last add (tests). */
  lastMatrix(out: THREE.Matrix4): THREE.Matrix4 {
    return out.copy(this.m);
  }

  /** The colour and shape written for quad `i` (tests). */
  lookAt(i: number): [number, number, number, number] {
    const a = this.look.array as Float32Array;
    return [a[i * 4], a[i * 4 + 1], a[i * 4 + 2], a[i * 4 + 3]];
  }

  end(): void {
    const n = this.count;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    uploadRange(this.mesh.instanceMatrix, n);
    uploadRange(this.look, n);
  }

  private push(r: number, g: number, b: number, shape: GlowShape): boolean {
    if (this.count >= this.capacity) return false;
    const i = this.count++;
    this.mesh.setMatrixAt(i, this.m);
    this.look.setXYZW(i, r, g, b, shape);
    return true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
