/**
 * Distinct shield-break vs armour-break silhouettes (`?breaks=1`, Job 490), adapted from
 * `examples/tether-trials/fragments.ts` into a single reusable instanced batch supporting up to
 * 4 simultaneous breaks with per-instance colour AND opacity (0 draws when idle, 1 draw when active).
 *
 * - Shield break (`'shield'`, 0.62 s): thin bright segmented ring facing the viewer (billboarded per break),
 *   expanding outward while leaving the ring interior and >= 0.5° around the crosshair clear.
 * - Armour break (`'armour'`, 0.82 s): chunky heavy plates tumbling down on both left & right sides
 *   (oriented to camera right so both banks read clearly from every view angle, distinct even in grayscale).
 * - Piece caps: 18/break × 4 = 72 max on Phone, 36/break × 4 = 144 max on High/Ultra.
 * - Minimum screen thickness (~2 px) keeps shield vs armour distinct in grayscale out to 35 m+.
 */
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';

export type BreakKind = 'shield' | 'armour';

export const MAX_ACTIVE_BREAKS = 4;
export const SHIELD_BREAK_DURATION = 0.62;
export const ARMOUR_BREAK_DURATION = 0.82;
const CLEAR_ANGLE_RAD = (0.8 * Math.PI) / 180; // > 0.5° crosshair clearance at any range.
const TAN_CLEAR = Math.tan(CLEAR_ANGLE_RAD);

/** Job 490 switch (`?breaks=1`), strictly OFF by default. */
export const breaksOn = (search = typeof location === 'undefined' ? '' : location.search): boolean =>
  new URLSearchParams(search).get('breaks') === '1';

interface BreakSlot {
  active: boolean;
  kind: BreakKind;
  age: number;
  duration: number;
  origin: THREE.Vector3;
}

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _basis = new THREE.Matrix4();
const _qBill = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();

export class BreakShapes {
  readonly geometry: THREE.BoxGeometry;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly mesh: THREE.InstancedMesh;
  readonly rgbaAttr: THREE.InstancedBufferAttribute;
  readonly piecesPerBreak: number;
  readonly maxPieces: number;
  private readonly slots: BreakSlot[];
  private readonly rgba: Float32Array;
  private activePieces = 0;

  constructor(scene: THREE.Scene, phone: boolean) {
    this.piecesPerBreak = phone ? 18 : 36;
    this.maxPieces = MAX_ACTIVE_BREAKS * this.piecesPerBreak;
    this.geometry = new THREE.BoxGeometry(1, 1, 1);
    this.rgba = new Float32Array(this.maxPieces * 4);
    this.rgbaAttr = new THREE.InstancedBufferAttribute(this.rgba, 4);
    this.rgbaAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aBreakRgba', this.rgbaAttr);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const aRgba = attribute('aBreakRgba', 'vec4') as any;
    this.material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.material.name = 'tether-break-shapes';
    this.material.colorNode = aRgba.rgb;
    this.material.opacityNode = aRgba.a;

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.maxPieces);
    this.mesh.name = 'tether-break-shapes';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);

    this.slots = Array.from({ length: MAX_ACTIVE_BREAKS }, () => ({
      active: false,
      kind: 'shield' as BreakKind,
      age: 0,
      duration: SHIELD_BREAK_DURATION,
      origin: new THREE.Vector3(),
    }));
  }

  /** Number of currently active simultaneous break slots (0..4). */
  get activeBreaks(): number {
    let n = 0;
    for (const s of this.slots) if (s.active) n++;
    return n;
  }

  /** Number of live rendered piece instances from the most recent `update()`. */
  get livePieces(): number {
    return this.activePieces;
  }

  /** Trigger a break effect at `pos`. If 4 are already active, overwrites the oldest slot. */
  trigger(pos: THREE.Vector3, kind: BreakKind): void {
    let slot = this.slots.find((s) => !s.active);
    if (!slot) {
      slot = this.slots[0];
      for (let i = 1; i < this.slots.length; i++) {
        if (this.slots[i].age / this.slots[i].duration > slot.age / slot.duration) slot = this.slots[i];
      }
    }
    slot.active = true;
    slot.kind = kind;
    slot.age = 0;
    slot.duration = kind === 'shield' ? SHIELD_BREAK_DURATION : ARMOUR_BREAK_DURATION;
    slot.origin.copy(pos);
  }

  /** Advance active breaks and rebuild the single instanced buffer (0 draws when none active). */
  update(dt: number, cameraPos: THREE.Vector3, fovDeg = 75, screenH = 720): void {
    const tanHalfFov = Math.tan(((fovDeg * Math.PI) / 180) * 0.5);
    const invH = 1 / Math.max(1, screenH);
    const N = this.piecesPerBreak;
    let out = 0;

    for (const s of this.slots) {
      if (!s.active) continue;
      s.age += dt;
      const u = s.age / s.duration;
      if (u < 0 || u >= 1) {
        s.active = false;
        continue;
      }

      // Per-break billboard basis facing the viewer so ring & side banks read identically from any angle.
      _fwd.subVectors(cameraPos, s.origin);
      const dist = Math.max(0.25, _fwd.length());
      _fwd.divideScalar(dist);
      if (Math.abs(_fwd.y) > 0.96) _right.set(1, 0, 0);
      else _right.crossVectors(_worldUp, _fwd).normalize();
      _up.crossVectors(_fwd, _right).normalize();
      _basis.makeBasis(_right, _up, _fwd);
      _qBill.setFromRotationMatrix(_basis);

      // Keep pieces at least ~2 px wide on screen so 35 m grayscale silhouettes remain distinct.
      const pxWorld = 2 * dist * tanHalfFov * invH;
      const minPx = 2.0 * pxWorld;
      const clearR = dist * TAN_CLEAR;

      const shield = s.kind === 'shield';
      const alpha = 1 - u * u;
      // Shield is brighter pale cyan (high grayscale lum, thin ring); armour is darker amber (solid falling plates).
      const cr = shield ? 0.388 * 2.6 : 1.0 * 1.72;
      const cg = shield ? 0.973 * 2.6 : 0.694 * 1.72;
      const cb = shield ? 1.0 * 2.6 : 0.376 * 1.72;

      for (let i = 0; i < N; i++) {
        const a = (i * 2 * Math.PI) / N;
        if (shield) {
          const r = Math.max(0.72, clearR + 0.12) + 0.74 * (1 - (1 - u) ** 3);
          const lx = Math.cos(a) * r;
          const ly = Math.sin(a) * r;
          const lz = 0.08;
          _pos.copy(s.origin).addScaledVector(_right, lx).addScaledVector(_up, ly).addScaledVector(_fwd, lz);
          const segLen = Math.max(minPx * 1.35, ((i % 3 === 0 ? 1.08 : 0.74) * r * 4.8) / N);
          const thick = Math.max(0.052, minPx * 1.05);
          _scale.set(thick, segLen, Math.max(0.032, minPx * 0.65));
          _euler.set(0, 0, a);
          _qSpin.setFromEuler(_euler).premultiply(_qBill);
        } else {
          const side = i % 2 ? 1 : -1;
          const k = ((i * 17) % 37) / 37;
          const lx = side * Math.max(0.46 + (0.64 + k) * u, clearR + 0.12);
          const ly = 0.42 * Math.cos(a) + u * (1.15 + k) - 3.85 * u * u;
          const lz = 0.12 + 0.28 * k * u;
          _pos.copy(s.origin).addScaledVector(_right, lx).addScaledVector(_up, ly).addScaledVector(_fwd, lz);
          const pw = Math.max(0.11 + 0.08 * k, minPx * 1.85);
          const ph = Math.max(0.16 + 0.15 * k, minPx * 2.45);
          _scale.set(pw, ph, Math.max(0.055, minPx * 1.0));
          _euler.set(side * (0.25 + k + 3.8 * u), k * 2.8 * u, 1.1 * k + side * 0.6 * u);
          _qSpin.setFromEuler(_euler).premultiply(_qBill);
        }
        _mat.compose(_pos, _qSpin, _scale);
        this.mesh.setMatrixAt(out, _mat);
        const o4 = out * 4;
        this.rgba[o4] = cr;
        this.rgba[o4 + 1] = cg;
        this.rgba[o4 + 2] = cb;
        this.rgba[o4 + 3] = alpha;
        out++;
      }
    }

    this.activePieces = out;
    this.mesh.count = out;
    this.mesh.visible = out > 0;
    if (out > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.rgbaAttr.needsUpdate = true;
    }
  }

  /** Tiny off-screen proxy sharing the exact geometry & material for boot prewarm (zero mid-match compiles). */
  createPrewarmMesh(): THREE.InstancedMesh {
    const pm = new THREE.InstancedMesh(this.geometry, this.material, 1);
    pm.name = 'tether-break-shapes-prewarm';
    pm.frustumCulled = false;
    _pos.set(0, -50, 0);
    _qSpin.identity();
    _scale.setScalar(0.01);
    _mat.compose(_pos, _qSpin, _scale);
    pm.setMatrixAt(0, _mat);
    pm.count = 1;
    return pm;
  }

  clear(): void {
    for (const s of this.slots) s.active = false;
    this.activePieces = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.clear();
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
