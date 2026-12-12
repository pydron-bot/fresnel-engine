/**
 * Cascaded Shadow Maps (CSM) & Virtual Shadow Map (VSM) Sparse Page Table (`src/render/webgl/csm.ts`)
 * for Fresnel Engine (`v3.5.0`):
 *  - Practical Split Scheme (PSSM: logarithmic + uniform blend) with texel-snapped ortho bounds (zero shadow shimmer!)
 *  - Optional far-cascade staggering (updates cascade 2 every 2nd frame, cascade 3 every 4th frame)
 *  - `VsmPageTable`: sparse clipmap page allocator with per-frame dirty page budgets & LRU eviction
 */
import * as THREE from 'three';

/** Practical Split Scheme (Zhang et al.) blending logarithmic & uniform frustum splits. */
export function computeCascadeSplits(near: number, far: number, cascades = 4, lambda = 0.65): number[] {
  const n = Math.max(0.05, near);
  const f = Math.max(n + 1, far);
  const count = Math.max(1, Math.min(4, Math.round(cascades)));
  const splits: number[] = [];
  for (let i = 1; i <= count; i++) {
    const p = i / count;
    const logS = n * Math.pow(f / n, p);
    const uniS = n + (f - n) * p;
    splits.push(lambda * logS + (1 - lambda) * uniS);
  }
  return splits;
}

export interface CsmOptions {
  cascades?: number;
  maxFar?: number;
  mapSize?: number;
  lambda?: number;
  staggerFar?: boolean;
  lightIntensity?: number;
  lightColor?: THREE.ColorRepresentation;
}

export class CascadedShadowMaps {
  readonly lights: THREE.DirectionalLight[] = [];
  readonly splits: number[];
  readonly mapSize: number;
  staggerFar: boolean;
  private frameIdx = 0;
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpCenter = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();

  constructor(scene: THREE.Scene, opts: CsmOptions = {}) {
    const count = Math.max(1, Math.min(4, Math.round(opts.cascades ?? 3)));
    this.mapSize = Math.max(256, opts.mapSize ?? 1024);
    this.staggerFar = opts.staggerFar ?? true;
    const maxFar = opts.maxFar ?? 180;
    this.splits = computeCascadeSplits(0.2, maxFar, count, opts.lambda ?? 0.65);

    for (let i = 0; i < count; i++) {
      // Only cascade 0 carries primary diffuse intensity; cascades 1..N are shadow-refined helpers or split evenly
      const dl = new THREE.DirectionalLight(opts.lightColor ?? 0xfff1dc, i === 0 ? (opts.lightIntensity ?? 2.2) : 0.001);
      dl.castShadow = true;
      dl.shadow.mapSize.set(this.mapSize, this.mapSize);
      dl.shadow.bias = -0.0004 * (i + 1);
      dl.shadow.normalBias = 0.025 * (i + 1);
      dl.shadow.camera.near = 1;
      dl.shadow.camera.far = 360;
      scene.add(dl, dl.target);
      this.lights.push(dl);
    }
  }

  /** Update texel-snapped cascade frustums around the active camera along `sunDir`. */
  update(camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3): void {
    this.frameIdx++;
    this.tmpDir.copy(sunDir).normalize();
    camera.getWorldDirection(this.tmpForward);

    // Light basis for texel snapping
    this.tmpRight.crossVectors(this.tmpUp, this.tmpDir);
    if (this.tmpRight.lengthSq() < 1e-5) this.tmpRight.set(1, 0, 0);
    this.tmpRight.normalize();
    const lightUp = new THREE.Vector3().crossVectors(this.tmpDir, this.tmpRight).normalize();

    let prevSplit = camera.near;
    for (let i = 0; i < this.lights.length; i++) {
      const splitFar = this.splits[i];
      const dl = this.lights[i];
      // Cascade staggering: cascade 2 updates every 2nd frame, cascade 3 every 4th frame
      const shouldUpdate = !this.staggerFar || i <= 1 || (i === 2 && this.frameIdx % 2 === 0) || (i === 3 && this.frameIdx % 4 === 0);
      dl.shadow.autoUpdate = shouldUpdate;
      if (!shouldUpdate) {
        prevSplit = splitFar;
        continue;
      }

      const midDist = (prevSplit + splitFar) * 0.5;
      const radius = Math.max(8, (splitFar - prevSplit) * 0.68 + midDist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * 0.9);
      this.tmpCenter.copy(camera.position).addScaledVector(this.tmpForward, midDist);

      // Texel-snap cascade center in light space so shadows never swim on camera pan!
      const texelSize = (radius * 2) / this.mapSize;
      const lx = Math.floor(this.tmpCenter.dot(this.tmpRight) / texelSize) * texelSize;
      const ly = Math.floor(this.tmpCenter.dot(lightUp) / texelSize) * texelSize;
      const lz = this.tmpCenter.dot(this.tmpDir);
      this.tmpCenter
        .set(0, 0, 0)
        .addScaledVector(this.tmpRight, lx)
        .addScaledVector(lightUp, ly)
        .addScaledVector(this.tmpDir, lz);

      const cam = dl.shadow.camera;
      cam.left = -radius;
      cam.right = radius;
      cam.top = radius;
      cam.bottom = -radius;
      cam.updateProjectionMatrix();

      dl.target.position.copy(this.tmpCenter);
      dl.position.copy(this.tmpCenter).addScaledVector(this.tmpDir, 150);
      dl.shadow.needsUpdate = true;
      prevSplit = splitFar;
    }
  }

  dispose(): void {
    for (const dl of this.lights) {
      dl.shadow.map?.dispose();
      dl.target.removeFromParent();
      dl.removeFromParent();
    }
    this.lights.length = 0;
  }
}

export interface VsmPage {
  key: string;
  clipLevel: number;
  tx: number;
  ty: number;
  physSlot: number;
  dirty: boolean;
  lastFrame: number;
}

/** Sparse Virtual Shadow Map (VSM) Clipmap Page Table with per-frame dirty budget & LRU eviction. */
export class VsmPageTable {
  readonly maxPhysicalPages: number;
  readonly clipLevels: number;
  private readonly pages = new Map<string, VsmPage>();
  private nextSlot = 0;
  private frame = 0;

  constructor(opts: { maxPhysicalPages?: number; clipLevels?: number } = {}) {
    this.maxPhysicalPages = Math.max(16, opts.maxPhysicalPages ?? 256);
    this.clipLevels = Math.max(1, opts.clipLevels ?? 4);
  }

  get residentCount(): number {
    return this.pages.size;
  }

  beginFrame(): void {
    this.frame++;
  }

  /** Mark a clipmap tile `(clipLevel, tx, ty)` visible and allocate/touch its physical shadow page. */
  requestPage(clipLevel: number, tx: number, ty: number): VsmPage {
    const cl = THREE.MathUtils.clamp(Math.floor(clipLevel), 0, this.clipLevels - 1);
    const key = `${cl}:${tx}:${ty}`;
    const hit = this.pages.get(key);
    if (hit) {
      hit.lastFrame = this.frame;
      return hit;
    }
    let physSlot: number;
    if (this.nextSlot < this.maxPhysicalPages) {
      physSlot = this.nextSlot++;
    } else {
      let oldest: VsmPage | null = null;
      for (const p of this.pages.values()) {
        if (!oldest || p.lastFrame < oldest.lastFrame) oldest = p;
      }
      physSlot = oldest!.physSlot;
      this.pages.delete(oldest!.key);
    }
    const page: VsmPage = { key, clipLevel: cl, tx, ty, physSlot, dirty: true, lastFrame: this.frame };
    this.pages.set(key, page);
    return page;
  }

  /** Return up to `budget` dirty pages to rasterize this frame, marking them clean. */
  consumeDirtyPages(budget = 16): VsmPage[] {
    const out: VsmPage[] = [];
    for (const p of this.pages.values()) {
      if (!p.dirty) continue;
      p.dirty = false;
      out.push(p);
      if (out.length >= budget) break;
    }
    return out;
  }

  invalidateAll(): void {
    for (const p of this.pages.values()) p.dirty = true;
  }
}
