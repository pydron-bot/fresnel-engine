/**
 * Pooled GPU-Instanced Surface Decal System (`DecalSystem`) for Fresnel Engine (`v2.7.0`):
 *  - Renders up to `maxDecals` (default 384) tire skid marks, bullet holes, blast scorch craters,
 *    plasma/acid burns, and scuff marks in a **single instanced draw call**!
 *  - Ring-buffered slot allocation (zero GC, zero per-frame object creation) with automatic
 *    surface-normal alignment, polygon offset (zero z-fighting), and smooth age fade-out.
 *  - WebGPU/TSL: an unlit `MeshBasicNodeMaterial` reading the per-instance atlas cell (`aAtlasOff`) and fade
 *    (`aDecalAlpha`) attributes directly (so per-frame `needsUpdate` re-uploads), tinted by the instance colour.
 */
import * as THREE from 'three/webgpu';
import { attribute, Discard, float, Fn, select, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import { registerPrewarmTextures } from '../webgpu/core/prewarmTextures';
import { textureContext } from '../core/paper';

/**
 * `spill` / `spillBrick` (v6.6.0, original Curbside `fxDecals.ts` DECAL.spill): rubble at the foot of a breached wall,
 * dust and gravel densest at the wall and thinning outward, grey concrete or red-brown brick. The quad's centre is on
 * the wall and its +v runs out from it (`angle = atan2(-nx, -nz)` for a face normal (nx, nz)); the half behind the
 * wall is empty. They fade over the last 40% of their life and darken at night (via `options.nightUniform`,
 * e.g. `worldLight.night`).
 */
export type DecalKind = 'skid' | 'bullet' | 'scorch' | 'plasma' | 'spill' | 'spillBrick';

export interface DecalSpawnOptions {
  kind: DecalKind;
  x: number;
  y: number;
  z: number;
  /** Surface normal (defaults to world up `0, 1, 0`). */
  nx?: number;
  ny?: number;
  nz?: number;
  /** Yaw / twist around surface normal (radians). */
  angle?: number;
  /** Width & length in world metres. */
  width?: number;
  length?: number;
  /** Lifetime in seconds (default 18 s). */
  life?: number;
  /** Optional tint color (hex or THREE.Color). */
  color?: THREE.ColorRepresentation;
}

/** Each kind's cell in the 4 × 2 atlas (uv offset of a 0.25 × 0.5 cell). */
const KIND_ATLAS_OFFSET: Record<DecalKind, [number, number]> = {
  skid: [0, 0.5],
  bullet: [0.25, 0.5],
  scorch: [0, 0],
  plasma: [0.25, 0],
  spill: [0.5, 0.5],
  spillBrick: [0.5, 0],
};
/** The rubble spills fade over this share of their life (the rest over their last 3 s). */
const SPILL_FADE_SHARE = 0.4;

/** A seeded stream for the atlas's gravel (the same stones every load). */
function atlasRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A rubble spill in the 256 px cell at (ox, oy): the wall along the cell's middle row, dust and gravel above it
 * (out from the wall), `dust` its sRGB colour.
 */
function drawSpill(g: CanvasRenderingContext2D, ox: number, oy: number, dust: [number, number, number], seed: number): void {
  const cx = ox + 128;
  const wallY = oy + 128;
  g.save();
  g.beginPath();
  g.rect(ox, oy, 256, 128);
  g.clip();
  // The dust body: a half-ellipse out from the wall, ragged.
  const rand = atlasRand(seed);
  for (let k = 0; k < 14; k++) {
    const px = cx + (rand() - 0.5) * 150;
    const py = wallY - rand() * 50;
    const rad = 40 + rand() * 50;
    const gr = g.createRadialGradient(px, py, 4, px, py, rad);
    gr.addColorStop(0, `rgba(${dust[0]},${dust[1]},${dust[2]},0.32)`);
    gr.addColorStop(1, `rgba(${dust[0]},${dust[1]},${dust[2]},0)`);
    g.fillStyle = gr;
    g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  // Gravel: angular stones, denser near the wall, each lit on one side with its shadow off the other.
  for (let k = 0; k < 220; k++) {
    const u = (rand() * 2 - 1);
    const v = rand();
    const d = Math.hypot(u, v / 0.7);
    if (d > 1 || rand() > 1.05 - 0.75 * d) continue;
    const x = cx + u * 112;
    const y = wallY - v * 112;
    const size = 3 + rand() * 6;
    const rot = rand() * Math.PI;
    const tone = 0.55 + 0.45 * rand();
    const sides = 4 + Math.floor(rand() * 3);
    const poly = (dx: number, dy: number) => {
      g.beginPath();
      for (let s = 0; s < sides; s++) {
        const a = rot + (s / sides) * Math.PI * 2;
        const rr = size * (0.75 + 0.35 * ((s * 7 + k) % 3) / 2);
        const px = x + dx + Math.cos(a) * rr;
        const py = y + dy + Math.sin(a) * rr * 0.8;
        if (s === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
    };
    g.fillStyle = 'rgba(8,8,8,0.55)';
    poly(2, 2);
    g.fillStyle = `rgba(${Math.round(dust[0] * tone)},${Math.round(dust[1] * tone)},${Math.round(dust[2] * tone)},1)`;
    poly(0, 0);
  }
  g.restore();
}

function createDecalAtlas(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = textureContext(c);
  if (!g) return null;
  g.clearRect(0, 0, 1024, 512);

  // Top-left (0,0 -> 256,256): Tire Skid Mark (twin rubber tread bars)
  {
    const grad = g.createLinearGradient(0, 16, 0, 240);
    grad.addColorStop(0, 'rgba(18,18,20,0)');
    grad.addColorStop(0.2, 'rgba(18,18,20,0.78)');
    grad.addColorStop(0.8, 'rgba(18,18,20,0.78)');
    grad.addColorStop(1, 'rgba(18,18,20,0)');
    g.fillStyle = grad;
    g.fillRect(62, 16, 50, 224);
    g.fillRect(144, 16, 50, 224);
  }

  // Top-right (256,0 -> 512,256): Bullet Hole / Chipped Impact
  {
    const cx = 384, cy = 128;
    const rad = g.createRadialGradient(cx, cy, 8, cx, cy, 98);
    rad.addColorStop(0, 'rgba(8,8,10,0.96)');
    rad.addColorStop(0.32, 'rgba(24,22,20,0.85)');
    rad.addColorStop(0.65, 'rgba(75,70,66,0.35)');
    rad.addColorStop(1, 'rgba(40,40,40,0)');
    g.fillStyle = rad;
    g.beginPath();
    g.arc(cx, cy, 98, 0, Math.PI * 2);
    g.fill();
  }

  // Bottom-left (0,256 -> 256,512): Blast Scorch Crater
  {
    const cx = 128, cy = 384;
    const rad = g.createRadialGradient(cx, cy, 10, cx, cy, 118);
    rad.addColorStop(0, 'rgba(10,9,8,0.94)');
    rad.addColorStop(0.42, 'rgba(28,22,18,0.78)');
    rad.addColorStop(0.74, 'rgba(55,36,24,0.32)');
    rad.addColorStop(1, 'rgba(20,14,10,0)');
    g.fillStyle = rad;
    g.beginPath();
    g.arc(cx, cy, 118, 0, Math.PI * 2);
    g.fill();
  }

  // Bottom-right (256,256 -> 512,512): Glowing Plasma / Acid Burn Ring
  {
    const cx = 384, cy = 384;
    const rad = g.createRadialGradient(cx, cy, 6, cx, cy, 112);
    rad.addColorStop(0, 'rgba(245,255,250,0.95)');
    rad.addColorStop(0.35, 'rgba(170,255,210,0.78)');
    rad.addColorStop(0.68, 'rgba(40,90,65,0.42)');
    rad.addColorStop(1, 'rgba(10,20,15,0)');
    g.fillStyle = rad;
    g.beginPath();
    g.arc(cx, cy, 112, 0, Math.PI * 2);
    g.fill();
  }

  // (512,0 -> 768,256): Rubble spill, grey concrete; (512,256 -> 768,512): the same in brick.
  drawSpill(g, 512, 0, [173, 170, 164], 11);
  drawSpill(g, 512, 256, [173, 134, 118], 23);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface Slot {
  alive: boolean;
  age: number;
  life: number;
  baseAlpha: number;
  /** Fades over this many seconds at the end of its life. */
  fade: number;
}

export interface DecalSystemOptions {
  /** Optional scalar TSL uniform in `[0, 1]` controlling night darkening of lit decals (e.g. `worldLight.night`). */
  nightUniform?: ReturnType<typeof uniform<'float'>>;
}

export class DecalSystem {
  readonly mesh: THREE.InstancedMesh;
  readonly nightUniform: ReturnType<typeof uniform<'float'>>;
  private readonly maxDecals: number;
  private readonly slots: Slot[];
  private readonly atlasOff: Float32Array;
  private readonly alphaArr: Float32Array;
  private readonly atlasAttr: THREE.InstancedBufferAttribute;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;
  private readonly atlasTex: THREE.CanvasTexture | null;
  private cursor = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpTwist = new THREE.Quaternion();
  private readonly tmpNorm = new THREE.Vector3();
  private readonly tmpCol = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene, maxDecals = 384, options?: DecalSystemOptions) {
    this.maxDecals = Math.max(16, maxDecals);
    this.nightUniform = options?.nightUniform ?? uniform(0);
    this.slots = Array.from({ length: this.maxDecals }, () => ({ alive: false, age: 0, life: 1, baseAlpha: 1, fade: 3 }));

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);

    this.atlasOff = new Float32Array(this.maxDecals * 2);
    this.alphaArr = new Float32Array(this.maxDecals);
    this.atlasAttr = new THREE.InstancedBufferAttribute(this.atlasOff, 2);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphaArr, 1);
    geo.setAttribute('aAtlasOff', this.atlasAttr);
    geo.setAttribute('aDecalAlpha', this.alphaAttr);

    this.atlasTex = createDecalAtlas();
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    mat.name = 'fresnel-instanced-decal';
    registerPrewarmTextures(mat, this.atlasTex);
    mat.lights = false;
    const atlasOff = attribute<'vec2'>('aAtlasOff', 'vec2');
    const decalAlpha = attribute<'float'>('aDecalAlpha', 'float');
    const atlasNode = this.atlasTex ? texture(this.atlasTex) : null;
    // Instance colour (tint) is multiplied in by three after this node.
    mat.colorNode = Fn(() => {
      const c = atlasNode ? atlasNode.sample(uv().mul(vec2(0.25, 0.5)).add(atlasOff)) : vec4(0.1, 0.1, 0.1, 0.8);
      const a = c.a.mul(decalAlpha);
      Discard(a.lessThan(0.01));
      // The rubble spills (the atlas's third column) are lit stone: darker at night.
      const night = select(atlasOff.x.greaterThan(0.4), float(1).sub(this.nightUniform.mul(0.7)), float(1));
      return vec4(c.rgb.mul(night), a);
    })();
    mat.opacityNode = float(1);

    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxDecals);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'fresnel-decals';

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxDecals; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, this.tmpCol.setHex(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
  }

  get activeCount(): number {
    let n = 0;
    for (const s of this.slots) if (s.alive) n++;
    return n;
  }

  spawn(opts: DecalSpawnOptions): void {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxDecals;

    const s = this.slots[idx];
    s.alive = true;
    s.age = 0;
    s.life = Math.max(0.5, opts.life ?? 18);
    s.baseAlpha = 0.92;
    s.fade = opts.kind === 'spill' || opts.kind === 'spillBrick' ? s.life * SPILL_FADE_SHARE : 3;

    this.tmpNorm.set(opts.nx ?? 0, opts.ny ?? 1, opts.nz ?? 0).normalize();
    this.tmpPos.set(opts.x, opts.y, opts.z).addScaledVector(this.tmpNorm, 0.025);
    this.tmpQuat.setFromUnitVectors(this.up, this.tmpNorm);
    if (opts.angle) {
      this.tmpTwist.setFromAxisAngle(this.up, opts.angle);
      this.tmpQuat.multiply(this.tmpTwist);
    }
    this.tmpScale.set(opts.width ?? 1.2, 1, opts.length ?? opts.width ?? 1.2);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.mesh.setMatrixAt(idx, this.tmpMat);
    this.mesh.instanceMatrix.needsUpdate = true;

    const defaultTint = opts.kind === 'plasma' ? 0x80ffd4 : 0xffffff;
    this.mesh.setColorAt(idx, this.tmpCol.set(opts.color ?? defaultTint));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    const [ox, oy] = KIND_ATLAS_OFFSET[opts.kind];
    this.atlasOff[idx * 2] = ox;
    this.atlasOff[idx * 2 + 1] = oy;
    this.alphaArr[idx] = s.baseAlpha;
    this.atlasAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }

  update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.maxDecals; i++) {
      const s = this.slots[i];
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        this.alphaArr[i] = 0;
        dirty = true;
      } else {
        const rem = s.life - s.age;
        if (rem < s.fade) {
          this.alphaArr[i] = s.baseAlpha * (rem / s.fade);
          dirty = true;
        }
      }
    }
    if (dirty) this.alphaAttr.needsUpdate = true;
  }

  clear(): void {
    for (let i = 0; i < this.maxDecals; i++) {
      this.slots[i].alive = false;
      this.alphaArr[i] = 0;
    }
    this.alphaAttr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.atlasTex?.dispose();
  }
}
