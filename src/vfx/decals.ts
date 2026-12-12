/**
 * Pooled GPU-Instanced Surface Decal System (`DecalSystem`) for Fresnel Engine (`v2.7.0`):
 *  - Renders up to `maxDecals` (default 384) tire skid marks, bullet holes, blast scorch craters,
 *    plasma/acid burns, and scuff marks in a **single instanced draw call**!
 *  - Ring-buffered slot allocation (zero GC, zero per-frame object creation) with automatic
 *    surface-normal alignment, polygon offset (zero z-fighting), and smooth age fade-out.
 */
import * as THREE from 'three';

export type DecalKind = 'skid' | 'bullet' | 'scorch' | 'plasma';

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

const KIND_ATLAS_OFFSET: Record<DecalKind, [number, number]> = {
  skid: [0, 0.5],
  bullet: [0.5, 0.5],
  scorch: [0, 0],
  plasma: [0.5, 0],
};

function createDecalAtlas(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 512, 512);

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
}

export class DecalSystem {
  readonly mesh: THREE.InstancedMesh;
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

  constructor(scene: THREE.Scene, maxDecals = 384) {
    this.maxDecals = Math.max(16, maxDecals);
    this.slots = Array.from({ length: this.maxDecals }, () => ({ alive: false, age: 0, life: 1, baseAlpha: 1 }));

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);

    this.atlasOff = new Float32Array(this.maxDecals * 2);
    this.alphaArr = new Float32Array(this.maxDecals);
    this.atlasAttr = new THREE.InstancedBufferAttribute(this.atlasOff, 2);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphaArr, 1);
    geo.setAttribute('aAtlasOff', this.atlasAttr);
    geo.setAttribute('aDecalAlpha', this.alphaAttr);

    this.atlasTex = createDecalAtlas();
    const mat = new THREE.MeshBasicMaterial({
      map: this.atlasTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });

    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aAtlasOff;\nattribute float aDecalAlpha;\nvarying vec2 vAtlasOff;\nvarying float vDecalAlpha;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvAtlasOff = aAtlasOff;\nvDecalAlpha = aDecalAlpha;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vAtlasOff;\nvarying float vDecalAlpha;')
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 sampledDiffuseColor = texture2D(map, vMapUv * 0.5 + vAtlasOff);
            diffuseColor *= sampledDiffuseColor;
          #endif
          diffuseColor.a *= vDecalAlpha;
          if (diffuseColor.a < 0.01) discard;`,
        );
    };
    mat.customProgramCacheKey = () => 'fresnel-instanced-decal';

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
        if (rem < 3.0) {
          this.alphaArr[i] = s.baseAlpha * (rem / 3.0);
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
