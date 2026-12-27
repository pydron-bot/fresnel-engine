/**
 * Faked light as additive quads (1:1 original Curbside `render/glowSprites.ts`, on TSL): headlight cones and lamp
 * flares, tail and brake lights, light trails, wet-road smears, indicators and hazards, light-bar flares and siren
 * wash, beacons, underglow. All of them in ONE instanced mesh — one draw call — refilled each frame:
 * `begin()`, `add…()`, `end()`. Adding light this way costs no real lights, so lit materials never recompile and the
 * per-pixel lighting cost stays flat. Each quad's shape is drawn analytically in the fragment (crisp at any size, no
 * texture); colour is linear and may exceed 1 (it is added).
 *
 * v6.6.1: they read right from any camera, not only the original's high one. The light on the road (`addFlat`: beams,
 * washes, pools, smears) fades out toward a grazing view, per pixel, and every shape fades to nothing at its quad's
 * edges (no hard line where a beam or a smear starts); the lights themselves (`addFacing`: lamp and light-bar flares,
 * tail lights, light trails, blinkers) lie flat for a camera looking down, as in the original, and turn to face a low
 * camera (about one axis or both), pulled a little toward it so the bodywork they sit on doesn't cut them.
 */
import * as THREE from 'three/webgpu';
import { keepSceneVelocity } from '../webgpu/post/velocity';
import { abs, attribute, cameraPosition, exp, float, Fn, If, length, max, mix, positionWorld, pow, sin, smoothstep, step, uniform, uv, varying, vec2, vec4 } from 'three/tsl';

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
  /** Two rear tail/brake lamp washes widening and fading quickly astern with organic ripple breakup (never a straight bar). */
  tailWash: 7,
} as const;
export type GlowShape = (typeof GLOW)[keyof typeof GLOW];

/** How a facing glow ({@link GlowSprites.addFacing}) turns toward a low camera. */
export type GlowFacing = 'across' | 'along' | 'both';

/** Added to a quad's shape id: it faces the camera (no grazing fade). */
const FACING_FLAG = 8;
/** Looking down steeper than this (sine of the angle below the horizon) a facing glow lies flat, as the original's. */
const FACE_FLAT_FROM = 0.97;
/** …and faces the camera fully below this. */
const FACE_FULL_BELOW = 0.82;
/** Facing a low camera fully, a light's glow is this much of its top-down size (the original sized them for a camera 26+ m up). */
const FACE_SIZE = 0.62;
/** Light on the road fades out toward a grazing view: gone below this sine of the view's angle, full above the second. */
export const GLOW_GRAZE: readonly [number, number] = [0.03, 0.2];

/** Typed loosely: TSL graphs mix many node types (checked by compiling them on both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The shape's alpha at the quad's uv (the original fragment shader, shape for shape, plus optional twin-lamp tail wash). */
export function glowShapeAlpha(shape: N, uvNode: N, timeNode?: N): N {
  return Fn(() => {
    // A var declared before the branches: built inline, TSL declared it in the first branch that read it (the disc),
    // so every later shape read it as 0 there (rings drew nothing, bars filled their whole quad).
    const p = uvNode.mul(2).sub(1).toVar();
    const a = float(0).toVar();
    If(shape.lessThan(0.5), () => {
      const d = max(float(1).sub(length(p)), 0);
      a.assign(d.mul(d));
    })
      .ElseIf(shape.lessThan(1.5), () => {
        // Beam: one cone from each lamp at ±BEAM_LAMP, spreading and merging ahead, plus a hot spot at each lamp.
        const v = uvNode.y.clamp(0, 1);
        const ax = abs(p.x);
        // Each lamp's pool has a bell cross-section that widens with distance, so there is no edge to see; the two
        // merge into one a few metres out. It fades in off the bumper and out well before the quad's far edge.
        const w = float(0.1).add(v.mul(0.3));
        const cx = float(BEAM_LAMP).add(v.mul(0.06));
        const near = ax.sub(cx).div(w), far = ax.add(cx).div(w);
        const pool = exp(near.mul(near).mul(-1.6)).add(exp(far.mul(far).mul(-1.6))).min(1);
        const along = smoothstep(0, 0.22, v).mul(pow(float(1).sub(v), 1.7));
        a.assign(pool.mul(along).mul(1.35).mul(float(1).sub(smoothstep(0.7, 1, ax))));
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
        // v6.6.1: soft start (v = 0 used to be full strength right at the quad's edge).
        a.assign(f.mul(f).mul(float(1).sub(smoothstep(0.2, 1.0, abs(p.x)))).mul(smoothstep(0, 0.12, uvNode.y)));
      })
      .ElseIf(shape.lessThan(6.5), () => {
        // Searchlight: a cone from the lamp, soft-edged, fading with distance.
        const v = uvNode.y.clamp(0, 1);
        const x = abs(p.x).div(float(0.06).add(v.mul(0.94)));
        a.assign(float(1).sub(smoothstep(0.3, 1.0, x)).mul(pow(float(1).sub(v), 1.2)).mul(smoothstep(0, 0.03, v)));
      })
      .Else(() => {
        // Twin tail/brake wash: two distinct lamps widening outward and fading quickly astern with water-ripple breakup.
        const v = uvNode.y.clamp(0, 1);
        const ax = abs(p.x);
        const cx = float(0.36).add(v.mul(0.24));
        const w = float(0.14).add(v.mul(0.26));
        const d1 = ax.sub(cx).div(w);
        const d2 = ax.add(cx).div(w);
        const lamps = exp(d1.mul(d1).mul(-1.9)).add(exp(d2.mul(d2).mul(-1.9))).min(1.0);
        const along = smoothstep(0.0, 0.14, v).mul(pow(float(1).sub(v), 2.2));
        const edge = float(1).sub(smoothstep(0.62, 1.0, ax));
        const t = timeNode ?? float(0);
        const wp = positionWorld.xz;
        const w1 = float(0.5).add(sin(wp.y.mul(9.5).add(sin(wp.x.mul(3.1).add(t.mul(1.7))).mul(2.0)).add(t.mul(3.2))).mul(0.5));
        const w2 = float(0.5).add(sin(wp.x.mul(10.8).sub(wp.y.mul(5.2)).sub(t.mul(2.3))).mul(0.5));
        const breakup = float(0.42).add(w1.mul(0.64).add(w2.mul(0.36)).mul(0.58));
        a.assign(lamps.mul(along).mul(edge).mul(breakup).mul(1.15));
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
  private readonly uTime = uniform(0);
  private readonly m = new THREE.Matrix4();
  private count = 0;
  private areaNow = 0;
  private eyeSet = false;
  private readonly eye = new THREE.Vector3();

  constructor(readonly capacity = 640) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGlow', this.look);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    mat.name = 'fe-glow-sprites';
    // v6.6.2: one pass (three draws a transparent double-sided material twice, back faces then front): additive flat
    // quads need no face order.
    mat.forceSinglePass = true;
    // v6.6.2: additive light leaves the motion of what it lies on.
    keepSceneVelocity(mat);
    mat.fog = false;
    mat.lights = false;
    const glow = varying(attribute('aGlow', 'vec4'), 'vGlow');
    const facing = step(FACING_FLAG - 0.5, glow.w);
    const a = glowShapeAlpha(glow.w.sub(facing.mul(FACING_FLAG)), uv(), this.uTime);
    // Light lying on the road fades toward a grazing view (a flat quad seen edge-on reads as a hard-edged slab).
    const toEye = cameraPosition.sub(positionWorld);
    const graze = abs(toEye.y).div(max(length(toEye), 1e-3));
    const fade = mix(smoothstep(GLOW_GRAZE[0], GLOW_GRAZE[1], graze), float(1), facing);
    mat.colorNode = vec4(glow.xyz.mul(a).mul(fade), 1);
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

  /** Current simulation time (s) for shimmering ripple breakup on `GLOW.tailWash`. */
  setTime(t: number): void {
    this.uTime.value = t;
  }

  /** Where the camera is this frame (facing glows turn toward it); without one they lie flat. */
  setEye(x: number, y: number, z: number): void {
    this.eye.set(x, y, z);
    this.eyeSet = true;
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

  /**
   * How far a facing glow at (x, y, z) turns toward the camera: 0 for a camera looking down on it (it lies flat, the
   * original's look), 1 for a low one (it stands facing it). 0 with no eye set.
   */
  faceAmount(x: number, y: number, z: number): number {
    if (!this.eyeSet) return 0;
    const dx = this.eye.x - x;
    const dy = this.eye.y - y;
    const dz = this.eye.z - z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-4) return 1;
    const t = Math.min(1, Math.max(0, (FACE_FLAT_FROM - dy / d) / (FACE_FLAT_FROM - FACE_FULL_BELOW)));
    return t * t * (3 - 2 * t);
  }

  /** 0..1: how close a low camera is to a light at (x, y, z): 1 within 6 m, 0 past 26 m or looking down. */
  nearness(x: number, y: number, z: number): number {
    if (!this.eyeSet) return 0;
    const t = Math.min(1, Math.max(0, (26 - Math.hypot(this.eye.x - x, this.eye.y - y, this.eye.z - z)) / 20));
    return t * t * (3 - 2 * t) * this.faceAmount(x, y, z);
  }

  /**
   * 0..1: how much of a lamp at (`x`, `y`, `z`) shining along (`dirX`, `dirZ`) the camera sees: all of it from in
   * front or from above, none from behind (a headlight's flare doesn't show through the car). 1 before an eye is set.
   */
  lampFacing(x: number, y: number, z: number, dirX: number, dirZ: number): number {
    if (!this.eyeSet) return 1;
    const dx = this.eye.x - x;
    const dz = this.eye.z - z;
    const c = (dx * dirX + dz * dirZ) / Math.max(1e-4, Math.hypot(dx, dz));
    const t = Math.min(1, Math.max(0, (c + 0.1) / 0.45));
    return 1 - this.faceAmount(x, y, z) * (1 - t * t * (3 - 2 * t));
  }

  /**
   * A light itself (a lamp's or light bar's flare, a tail light, a light trail, a blinker): laid out as
   * {@link addFlat} (flat, exactly the original's, for a camera looking down), but turned to face a low camera —
   * about its width axis (`'across'`: a tail-light bar stands up behind the car), its length axis (`'along'`: a
   * light trail), or both (`'both'`: a round flare) — and pulled toward it by half its size so the bodywork it sits
   * on doesn't cut it. Seen edge-on about its axis, it fades out.
   */
  addFacing(x: number, y: number, z: number, heading: number, width: number, length: number, r: number, g: number, b: number, shape: GlowShape, facing: GlowFacing): void {
    if (!this.eyeSet) {
      this.addFlat(x, y, z, heading, width, length, r, g, b, shape);
      return;
    }
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    // Unit width (W) and length (L) axes of the flat quad; view direction v.
    const wx = -c, wz = s;
    const lx = s, lz = c;
    let vx = this.eye.x - x;
    let vy = this.eye.y - y;
    let vz = this.eye.z - z;
    const dist = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (dist < 1e-4) return;
    vx /= dist;
    vy /= dist;
    vz /= dist;
    // 0: lie flat (looking down, the original's look); 1: face the camera.
    const k = this.faceAmount(x, y, z);
    // The facing normal n (in the plane across the axis it turns about), blended from straight up.
    let nx = vx, ny = vy, nz = vz;
    let seen = 1;
    if (facing === 'across') {
      const d = vx * wx + vz * wz;
      nx -= d * wx;
      nz -= d * wz;
    } else if (facing === 'along') {
      const d = vx * lx + vz * lz;
      nx -= d * lx;
      nz -= d * lz;
    }
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (facing !== 'both') {
      // Edge-on about its axis: fade it out (a tail-light bar seen from the side).
      const e = Math.min(1, Math.max(0, (nl - 0.12) / 0.3));
      seen = 1 - k + k * e * e * (3 - 2 * e);
      if (seen <= 0.01) return;
    }
    if (nl > 1e-4) {
      nx = (nx / nl) * k;
      ny = (ny / nl) * k + (1 - k);
      nz = (nz / nl) * k;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    const n2 = Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx /= n2;
    ny /= n2;
    nz /= n2;
    // The in-plane axes: L = n × W (about W), W = L × n (about L), or W from L × n then L = n × W (both).
    let ax: number, ay: number, az: number, bx: number, by: number, bz: number;
    if (facing === 'along') {
      bx = lx; by = 0; bz = lz;
      ax = by * nz - bz * ny;
      ay = bz * nx - bx * nz;
      az = bx * ny - by * nx;
    } else {
      if (facing === 'both') {
        ax = 0 * nz - lz * ny;
        ay = lz * nx - lx * nz;
        az = lx * ny - 0 * nx;
        const al = Math.sqrt(ax * ax + ay * ay + az * az);
        if (al < 1e-4) {
          ax = wx; ay = 0; az = wz;
        } else {
          ax /= al; ay /= al; az /= al;
        }
      } else {
        ax = wx; ay = 0; az = wz;
      }
      bx = ny * az - nz * ay;
      by = nz * ax - nx * az;
      bz = nx * ay - ny * ax;
    }
    // Smaller up close to it, and pulled toward the camera (only as it turns to face it: looking down nothing changes).
    const size = 1 - (1 - FACE_SIZE) * k;
    width *= size;
    length *= size;
    const pull = Math.min(0.5 * Math.min(Math.abs(width), Math.abs(length)), dist * 0.4) * k;
    const px = x + vx * pull;
    const py = y + vy * pull;
    const pz = z + vz * pull;
    this.m.set(ax * width, bx * length, nx, px, ay * width, by * length, ny, py, az * width, bz * length, nz, pz, 0, 0, 0, 1);
    if (this.push(r * seen, g * seen, b * seen, shape + FACING_FLAG)) this.areaNow += Math.abs(width * length);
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

  private push(r: number, g: number, b: number, shape: number): boolean {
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
