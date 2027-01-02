/**
 * Fresnel Engine — SFX Lab Flipbook Layer (`src/vfx/sfxFlipbook.ts`):
 *
 * Plays 8×8 premultiplied-alpha flipbook atlases baked from `octopus7/rustlab/sfxlab`
 * (MIT licence) inside `EffectsSystem`'s post-TAA `LateLayer`:
 * - One pooled `InstancedMesh` per effect kind (0 draws when idle, 1 draw per active kind
 *   regardless of how many simultaneous instances of that kind are playing).
 * - Per-instance frame index with smooth bilinear temporal frame blending (`mix(frameA, frameB, frac)`).
 * - Soft-particle depth fade against `LateLayer.sceneDepth`.
 * - Premultiplied HDR output (`One, OneMinusSrcAlpha`), no velocity write, drawn after TAA and before bloom.
 * - Tier-aware atlas resolution: `128px` cells (`1024×1024`) on phone/low/medium, `256px` cells
 *   (`2048×2048`) on high/ultra.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraFar, cameraNear, clamp, cos, dot, float, floor, Fn, mix, mod,
  perspectiveDepthToViewZ, positionGeometry, positionView, sin, smoothstep, texture,
  uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { pictureLoader } from '../core/pictureLoader';
import type { QualityTier } from '../core/quality';
import { declareTwinShape, idOf } from '../webgpu/core/twinShape';
import { billboardCorner } from './particles';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type SfxFlipbookKind = 'explosion' | 'burning' | 'smoke' | 'sparks' | 'shockwave' | 'muzzle';

export interface SfxFlipbookSpec {
  kind: SfxFlipbookKind;
  sourceEffect: string;
  cols: number;
  rows: number;
  frames: number;
  fps: number;
  loop: boolean;
  /** Default world-space billboard size in metres. */
  defaultSize: number;
  /** Default HDR emissive multiplier (lets fireballs/sparks/muzzle flashes bloom cleanly). */
  hdrBoost: number;
  /** Soft-particle depth fade factor (× size). */
  softFactor: number;
  /** Vertical anchor offset in units of billboard size (0 = centered, 0.35 = sits on ground). */
  yAnchor: number;
  /** Fade in with distance from the camera over these view depths, m (default 0.25 → 1.4; a muzzle flash sits closer). */
  nearFade?: readonly [number, number];
  /**
   * Play the atlas as brightness only, coloured by the instance tint (default `defaultTint`): for bakes whose colour
   * does not suit (the `spiral-flare` sparks and `airburst` flash bake cyan and green; a car's sparks are orange).
   */
  mono?: boolean;
  /** Tint when a spawn gives none (linear RGB, default white). */
  defaultTint?: readonly [number, number, number];
}

export const SFX_FLIPBOOK_SPECS: Record<SfxFlipbookKind, SfxFlipbookSpec> = {
  explosion: {
    kind: 'explosion',
    sourceEffect: 'flashover',
    cols: 8,
    rows: 8,
    frames: 64,
    fps: 42,
    loop: false,
    defaultSize: 8.5,
    hdrBoost: 2.8,
    softFactor: 0.16,
    yAnchor: 0.36,
  },
  burning: {
    kind: 'burning',
    sourceEffect: 'inferno',
    cols: 8,
    rows: 8,
    frames: 64,
    fps: 32,
    loop: true,
    defaultSize: 4.8,
    hdrBoost: 2.2,
    softFactor: 0.18,
    yAnchor: 0.34,
  },
  smoke: {
    kind: 'smoke',
    sourceEffect: 'wildfire-wall',
    cols: 8,
    rows: 8,
    frames: 64,
    fps: 28,
    loop: true,
    defaultSize: 6.2,
    hdrBoost: 1.15,
    softFactor: 0.28,
    yAnchor: 0.38,
  },
  sparks: {
    kind: 'sparks',
    sourceEffect: 'spiral-flare',
    cols: 8,
    rows: 8,
    frames: 64,
    fps: 40,
    loop: false,
    defaultSize: 4.4,
    hdrBoost: 3.2,
    softFactor: 0.08,
    yAnchor: 0.15,
    mono: true,
    defaultTint: [1, 0.55, 0.2],
  },
  shockwave: {
    kind: 'shockwave',
    sourceEffect: 'airburst',
    cols: 8,
    rows: 8,
    frames: 64,
    fps: 44,
    loop: false,
    defaultSize: 9.5,
    hdrBoost: 2.4,
    softFactor: 0.12,
    yAnchor: 0.2,
    mono: true,
    defaultTint: [1, 0.74, 0.46],
  },
  muzzle: {
    kind: 'muzzle',
    sourceEffect: 'catalyst-flare',
    cols: 8,
    rows: 8,
    frames: 64,
    fps: 64,
    loop: false,
    defaultSize: 1.4,
    hdrBoost: 3.6,
    softFactor: 0.05,
    yAnchor: 0.0,
    nearFade: [0.03, 0.12],
  },
};

export const SFX_FLIPBOOK_KINDS: readonly SfxFlipbookKind[] = [
  'explosion',
  'burning',
  'smoke',
  'sparks',
  'shockwave',
  'muzzle',
];

export interface FlipbookFrameSample {
  frameA: number;
  frameB: number;
  blend: number;
  done: boolean;
}

/**
 * Compute the pair of frames and interpolation factor for temporal flipbook blending.
 * Pure function so it can be unit-tested deterministically.
 */
export function computeFlipbookFrame(
  age: number,
  fps: number,
  frames: number,
  loop: boolean,
): FlipbookFrameSample {
  const safeFrames = Math.max(1, Math.floor(frames));
  const f = Math.max(0, age * fps);
  if (loop) {
    const wrapped = f % safeFrames;
    const frameA = Math.floor(wrapped) % safeFrames;
    const frameB = (frameA + 1) % safeFrames;
    const blend = wrapped - Math.floor(wrapped);
    return { frameA, frameB, blend, done: false };
  }
  if (f >= safeFrames - 1) {
    return { frameA: safeFrames - 1, frameB: safeFrames - 1, blend: 0, done: f >= safeFrames };
  }
  const frameA = Math.floor(f);
  const frameB = Math.min(safeFrames - 1, frameA + 1);
  const blend = f - frameA;
  return { frameA, frameB, blend, done: false };
}

/**
 * Compute UV rect `[u0, v0, uScale, vScale]` for a 0-based frame index in a top-to-bottom atlas
 * (matching Three.js `flipY = true`).
 */
export function computeFlipbookCellUv(
  frameIndex: number,
  cols: number,
  rows: number,
): [number, number, number, number] {
  const col = frameIndex % cols;
  const row = Math.floor(frameIndex / cols);
  const uScale = 1 / cols;
  const vScale = 1 / rows;
  const u0 = col * uScale;
  const v0 = 1 - (row + 1) * vScale;
  return [u0, v0, uScale, vScale];
}

/** Choose atlas cell resolution (`128` or `256`) for a quality tier. */
export function flipbookCellSizeForTier(tier: QualityTier): 128 | 256 {
  return tier === 'high' || tier === 'ultra' ? 256 : 128;
}

export interface SfxFlipbookSpawnOptions {
  size?: number;
  fps?: number;
  loop?: boolean;
  /** HDR brightness multiplier (defaults to spec.hdrBoost). */
  hdrBoost?: number;
  /** RGB tint (linear, defaults to 1,1,1). */
  tint?: [number, number, number];
  /** Opacity multiplier (0..1, defaults to 1). */
  alpha?: number;
  /** Z-plane rotation in radians (defaults to 0). */
  rotation?: number;
  /** Optional random starting phase (0..1) for looping effects so multiple fires don't sync. */
  phase?: number;
  /** Play only frames `[frameStart, frameEnd)` of the atlas (default all): e.g. a muzzle flash's burst. */
  frameStart?: number;
  frameEnd?: number;
}

/** Options for {@link SfxFlipbookLayer.loadAtlases}. */
export interface SfxAtlasLoadOptions {
  /** three's `KTX2Loader` (transcoder path set, `detectSupport(renderer)` called): load the `.ktx2` atlases. */
  ktx2?: { loadAsync(url: string): Promise<THREE.Texture> } | null;
}

export interface SfxFlipbookLayerOptions {
  /** Scene depth node (`LateLayer.sceneDepth`). */
  sceneDepth: N;
  /** Quality tier (controls atlas resolution and pool capacity). */
  tier?: QualityTier;
  /** Max simultaneous instances per effect kind (default 32). */
  capacityPerKind?: number;
  /** Base URL where `explosion-128.webp` etc. live (default `'./assets/vfx/sfxlab'`). */
  baseUrl?: string;
  /** The kinds to make pools for (default all six); the others cost no draw, texture or download. */
  kinds?: readonly SfxFlipbookKind[];
}

interface FlipbookSlot {
  handle: number;
  alive: boolean;
  stopping: boolean;
  fadeOut: number;
  x: number;
  y: number;
  z: number;
  size: number;
  age: number;
  fps: number;
  loop: boolean;
  r: number;
  g: number;
  b: number;
  alpha: number;
  baseAlpha: number;
  rot: number;
  /** First frame and frame count played. */
  f0: number;
  nf: number;
}

interface AtlasPool {
  spec: SfxFlipbookSpec;
  mesh: THREE.InstancedMesh;
  texNode: N;
  texture: THREE.Texture;
  /** Is `texture` its atlas, and not the placeholder? */
  loaded: boolean;
  slots: FlipbookSlot[];
  aPos: Float32Array;
  aFrame: Float32Array;
  aTint: Float32Array;
  attrs: THREE.InstancedBufferAttribute[];
  drawn: number;
  cursor: number;
  sortKeys: Uint32Array;
  tmpSort: Float32Array;
}

function makePlaceholderAtlas(): THREE.DataTexture {
  const data = new Uint8Array(4); // 1x1 transparent black
  const t = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  t.name = 'sfxlab: placeholder';
  t.needsUpdate = true;
  return t;
}

export class SfxFlipbookLayer {
  readonly group = new THREE.Group();
  readonly tier: QualityTier;
  readonly cellSize: 128 | 256;
  readonly capacityPerKind: number;
  private readonly pools = new Map<SfxFlipbookKind, AtlasPool>();
  private readonly loader = pictureLoader();
  private readonly camPos = new THREE.Vector3();
  private readonly camFwd = new THREE.Vector3();
  private nextHandle = 1;
  private atlasesLoaded = false;

  constructor(o: SfxFlipbookLayerOptions) {
    this.tier = o.tier ?? 'high';
    this.cellSize = flipbookCellSizeForTier(this.tier);
    this.capacityPerKind = Math.max(4, Math.min(256, o.capacityPerKind ?? (this.tier === 'phone' ? 16 : 32)));
    this.group.name = 'vfx: sfxlab flipbooks';

    for (const kind of o.kinds ?? SFX_FLIPBOOK_KINDS) {
      const spec = SFX_FLIPBOOK_SPECS[kind];
      const pool = this.createPool(spec, o.sceneDepth);
      this.pools.set(kind, pool);
      this.group.add(pool.mesh);
    }

    if (o.baseUrl !== undefined) {
      void this.loadAtlases(o.baseUrl);
    }
  }

  /**
   * Load all 6 flipbook atlases for the current tier (`128` or `256` px cells). With a `ktx2` loader (three's
   * `KTX2Loader`, its transcoder set and `detectSupport` done) the GPU-compressed `<kind>-<cell>.ktx2` copies are tried
   * first (Basis ETC1S, transcoded to BC7 / ASTC / ETC2: a quarter of the RGBA8 memory; stored flipped, so they sample
   * like the WebP with `flipY`), falling back to the WebP. Load before the pipeline's prewarm so the prewarm draws them.
   */
  async loadAtlases(baseUrl = './assets/vfx/sfxlab', cellSize: 128 | 256 = this.cellSize, o: SfxAtlasLoadOptions = {}): Promise<void> {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const formats: string[] = [];
    await Promise.all(
      [...this.pools.keys()].map(async (kind) => {
        const pool = this.pools.get(kind);
        if (!pool) return;
        let tex: THREE.Texture | null = null;
        if (o.ktx2) {
          try {
            tex = await o.ktx2.loadAsync(`${cleanBase}/${kind}-${cellSize}.ktx2`);
            tex.generateMipmaps = false;
            formats.push('ktx2');
          } catch (err) {
            console.warn(`[SfxFlipbookLayer] ${kind}-${cellSize}.ktx2 failed, using the WebP:`, err);
            tex = null;
          }
        }
        const url = `${cleanBase}/${kind}-${cellSize}.webp`;
        if (!tex) {
          try {
            tex = await this.loader.loadAsync(url);
            tex.generateMipmaps = true;
            formats.push('webp');
          } catch (err) {
            console.warn(`[SfxFlipbookLayer] Failed to load ${url}:`, err);
            return;
          }
        }
        tex.name = `sfxlab: ${kind}-${cellSize}`;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        const prev = pool.texture;
        pool.texture = tex;
        pool.texNode.value = tex;
        pool.loaded = true;
        prev.dispose();
      }),
    );
    this.atlasFormat = formats.length === 0 ? 'none' : formats.every((f) => f === 'ktx2') ? 'ktx2' : formats.every((f) => f === 'webp') ? 'webp' : 'mixed';
    this.atlasesLoaded = true;
  }

  /**
   * Take over the atlases of a layer that is about to be disposed, instead of loading the same pictures again. False
   * (and nothing is taken) unless it has all of this layer's, in the same size.
   */
  takeAtlases(from: SfxFlipbookLayer): boolean {
    if (!from.atlasesLoaded || from.cellSize !== this.cellSize) return false;
    const pairs = [...this.pools].map(([kind, mine]) => ({ mine, theirs: from.pools.get(kind) }));
    if (!pairs.every(({ theirs }) => theirs?.loaded)) return false;
    for (const { mine, theirs } of pairs) {
      mine.texture.dispose();
      mine.texNode.value = mine.texture = theirs!.texture;
      mine.loaded = true;
      theirs!.texNode.value = theirs!.texture = makePlaceholderAtlas();
      theirs!.loaded = false;
    }
    this.atlasFormat = from.atlasFormat;
    from.atlasFormat = 'none';
    from.atlasesLoaded = false;
    return this.atlasesLoaded = true;
  }

  /** What the atlases were loaded as (`'none'` before {@link loadAtlases}). */
  atlasFormat: 'none' | 'ktx2' | 'webp' | 'mixed' = 'none';

  get loaded(): boolean {
    return this.atlasesLoaded;
  }

  /** Total active flipbook instances across all 6 atlases. */
  get activeCount(): number {
    let total = 0;
    for (const p of this.pools.values()) total += p.drawn;
    return total;
  }

  /** Number of draw calls currently active (1 per atlas kind with >= 1 visible instance). */
  get activeDrawCalls(): number {
    let draws = 0;
    for (const p of this.pools.values()) if (p.drawn > 0) draws++;
    return draws;
  }

  /** Spawn a flipbook instance. Returns a handle that can be passed to {@link stop}. */
  spawn(kind: SfxFlipbookKind, x: number, y: number, z: number, opts: SfxFlipbookSpawnOptions = {}): number {
    const pool = this.pools.get(kind);
    if (!pool) return -1;
    const spec = pool.spec;
    const n = pool.slots.length;
    let idx = -1;
    for (let k = 0; k < n; k++) {
      const j = (pool.cursor + k) % n;
      if (!pool.slots[j].alive) { idx = j; break; }
    }
    if (idx < 0) idx = pool.cursor;
    pool.cursor = (idx + 1) % n;

    const slot = pool.slots[idx];
    const handle = this.nextHandle++;
    const size = opts.size ?? spec.defaultSize;
    const hdr = opts.hdrBoost ?? spec.hdrBoost;
    const tint = opts.tint ?? spec.defaultTint ?? [1, 1, 1];
    const fps = opts.fps ?? spec.fps;
    const loop = opts.loop ?? spec.loop;
    const phase = opts.phase ?? 0;

    slot.handle = handle;
    slot.alive = true;
    slot.stopping = false;
    slot.fadeOut = 1;
    slot.x = x;
    slot.y = y + size * spec.yAnchor;
    slot.z = z;
    slot.size = size;
    slot.f0 = Math.max(0, Math.min(spec.frames - 1, Math.floor(opts.frameStart ?? 0)));
    slot.nf = Math.max(1, Math.min(spec.frames, Math.floor(opts.frameEnd ?? spec.frames)) - slot.f0);
    slot.age = loop ? (phase * slot.nf) / Math.max(1, fps) : 0;
    slot.fps = fps;
    slot.loop = loop;
    slot.r = tint[0] * hdr;
    slot.g = tint[1] * hdr;
    slot.b = tint[2] * hdr;
    slot.alpha = slot.baseAlpha = opts.alpha ?? 1;
    slot.rot = opts.rotation ?? 0;
    return handle;
  }

  /** Stop a looping flipbook by handle (fades out cleanly over 0.35s). */
  stop(handle: number): void {
    if (handle <= 0) return;
    for (const pool of this.pools.values()) {
      for (const slot of pool.slots) {
        if (slot.alive && slot.handle === handle) {
          slot.stopping = true;
          return;
        }
      }
    }
  }

  /** Move a playing flipbook (a fire on a rolling car). */
  move(handle: number, x: number, y: number, z: number): void {
    const slot = this.find(handle);
    if (!slot) return;
    const pool = this.poolOf(slot);
    slot.x = x;
    slot.y = y + slot.size * (pool?.spec.yAnchor ?? 0);
    slot.z = z;
  }

  /** Fade a playing flipbook (0..1 of its spawn opacity): a fire burning up or dying down. */
  setAlpha(handle: number, alpha: number): void {
    const slot = this.find(handle);
    if (slot) slot.alpha = Math.max(0, Math.min(1, alpha)) * slot.baseAlpha;
  }

  /** True while the flipbook with this handle is playing (or fading out). */
  isPlaying(handle: number): boolean {
    return this.find(handle) !== null;
  }

  private find(handle: number): FlipbookSlot | null {
    if (handle <= 0) return null;
    for (const pool of this.pools.values()) for (const slot of pool.slots) if (slot.alive && slot.handle === handle) return slot;
    return null;
  }

  private poolOf(slot: FlipbookSlot): AtlasPool | null {
    for (const pool of this.pools.values()) if (pool.slots.includes(slot)) return pool;
    return null;
  }

  /** Advance all flipbooks, sort back-to-front per atlas, and upload dirty instance attributes. */
  update(dt: number, camera: THREE.Camera): void {
    camera.getWorldPosition(this.camPos);
    camera.getWorldDirection(this.camFwd);
    const cx = this.camPos.x, cy = this.camPos.y, cz = this.camPos.z;
    const fx = this.camFwd.x, fy = this.camFwd.y, fz = this.camFwd.z;

    for (const pool of this.pools.values()) {
      const spec = pool.spec;
      let count = 0;
      for (let i = 0; i < pool.slots.length; i++) {
        const s = pool.slots[i];
        if (!s.alive) continue;
        s.age += dt;
        if (s.stopping) {
          s.fadeOut = Math.max(0, s.fadeOut - dt / 0.35);
          if (s.fadeOut <= 0) {
            s.alive = false;
            continue;
          }
        }
        const sample = computeFlipbookFrame(s.age, s.fps, s.nf, s.loop);
        if (sample.done) {
          s.alive = false;
          continue;
        }
        // Smooth fade-in on first 2 frames and fade-out on last 4 frames for one-shots.
        let env = s.fadeOut;
        if (!s.loop) {
          const progress = s.age * s.fps / s.nf;
          // A slice that starts mid-bake (a muzzle flash's burst) is already lit: no fade-in.
          if (progress < 0.04 && s.f0 === 0) env *= progress / 0.04;
          if (progress > 0.88) env *= Math.max(0, (1 - progress) / 0.12);
        }

        const o = count * 4;
        pool.aPos[o] = s.x;
        pool.aPos[o + 1] = s.y;
        pool.aPos[o + 2] = s.z;
        pool.aPos[o + 3] = s.size;

        pool.aFrame[o] = s.f0 + sample.frameA;
        pool.aFrame[o + 1] = s.f0 + sample.frameB;
        pool.aFrame[o + 2] = sample.blend;
        pool.aFrame[o + 3] = s.rot;

        pool.aTint[o] = s.r;
        pool.aTint[o + 1] = s.g;
        pool.aTint[o + 2] = s.b;
        pool.aTint[o + 3] = s.alpha * env;

        const d = (s.x - cx) * fx + (s.y - cy) * fy + (s.z - cz) * fz;
        const q = Math.max(0, Math.min(0xfffff, Math.round(d * 256)));
        pool.sortKeys[count] = ((0xfffff - q) * 4096 + count) >>> 0;
        count++;
      }

      if (count > 1) this.sortPool(pool, count);
      pool.drawn = count;
      pool.mesh.count = count;
      pool.mesh.visible = count > 0;
      if (count > 0) {
        for (const a of pool.attrs) {
          a.needsUpdate = true;
          a.clearUpdateRanges();
          a.addUpdateRange(0, count * 4);
        }
      }
    }
  }

  /** Prewarm: temporarily draw 1 transparent instance per atlas so pipelines compile up front. */
  forPrewarm(): () => void {
    const saved: Array<{ pool: AtlasPool; vis: boolean; cnt: number }> = [];
    for (const pool of this.pools.values()) {
      saved.push({ pool, vis: pool.mesh.visible, cnt: pool.mesh.count });
      if (pool.mesh.count === 0) {
        pool.aPos.fill(0, 0, 4);
        pool.aFrame.fill(0, 0, 4);
        pool.aTint.fill(0, 0, 4);
        for (const a of pool.attrs) a.needsUpdate = true;
      }
      pool.mesh.visible = true;
      pool.mesh.count = Math.max(1, pool.mesh.count);
    }
    return () => {
      for (const s of saved) {
        s.pool.mesh.visible = s.vis;
        s.pool.mesh.count = s.cnt;
      }
    };
  }

  /** Kill every active flipbook instance immediately. */
  clear(): void {
    for (const pool of this.pools.values()) {
      for (const s of pool.slots) s.alive = false;
      pool.drawn = 0;
      pool.mesh.count = 0;
      pool.mesh.visible = false;
    }
  }

  dispose(): void {
    for (const pool of this.pools.values()) {
      pool.mesh.removeFromParent();
      pool.mesh.geometry.dispose();
      (pool.mesh.material as THREE.Material).dispose();
      pool.texture.dispose();
    }
    this.pools.clear();
  }

  private sortPool(pool: AtlasPool, count: number): void {
    const keys = pool.sortKeys.subarray(0, count);
    keys.sort();
    const tmp = pool.tmpSort;
    for (const arr of [pool.aPos, pool.aFrame, pool.aTint]) {
      tmp.set(arr.subarray(0, count * 4));
      for (let j = 0; j < count; j++) {
        const src = (keys[j] & 4095) * 4;
        const dst = j * 4;
        arr[dst] = tmp[src];
        arr[dst + 1] = tmp[src + 1];
        arr[dst + 2] = tmp[src + 2];
        arr[dst + 3] = tmp[src + 3];
      }
    }
  }

  private createPool(spec: SfxFlipbookSpec, sceneDepth: N): AtlasPool {
    const n = this.capacityPerKind;
    const aPos = new Float32Array(n * 4);
    const aFrame = new Float32Array(n * 4);
    const aTint = new Float32Array(n * 4);

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.deleteAttribute('normal');
    const mk = (arr: Float32Array, name: string) => {
      const a = new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    const attrs = [mk(aPos, 'aPos'), mk(aFrame, 'aFrame'), mk(aTint, 'aTint')];

    const placeholder = makePlaceholderAtlas();
    const texNode = texture(placeholder);
    const mat = this.buildMaterial(spec, texNode, sceneDepth);
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = `vfx: sfxlab ${spec.kind}`;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;

    const slots: FlipbookSlot[] = [];
    for (let i = 0; i < n; i++) {
      slots.push({
        handle: 0,
        alive: false,
        stopping: false,
        fadeOut: 1,
        x: 0,
        y: 0,
        z: 0,
        size: spec.defaultSize,
        age: 0,
        fps: spec.fps,
        loop: spec.loop,
        r: spec.hdrBoost,
        g: spec.hdrBoost,
        b: spec.hdrBoost,
        alpha: 1,
        baseAlpha: 1,
        rot: 0,
        f0: 0,
        nf: spec.frames,
      });
    }

    return {
      spec,
      mesh,
      texNode,
      texture: placeholder,
      loaded: false,
      slots,
      aPos,
      aFrame,
      aTint,
      attrs,
      drawn: 0,
      cursor: 0,
      sortKeys: new Uint32Array(n),
      tmpSort: new Float32Array(n * 4),
    };
  }

  private buildMaterial(spec: SfxFlipbookSpec, texNode: N, sceneDepth: N): THREE.MeshBasicNodeMaterial {
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    mat.name = `vfx: sfxlab ${spec.kind}`;
    mat.forceSinglePass = true;
    // Premultiplied "over" (rgb * a, a) matching FxParticleBatch in LateLayer.
    mat.blending = THREE.CustomBlending;
    mat.blendEquation = mat.blendEquationAlpha = THREE.AddEquation;
    mat.blendSrc = mat.blendSrcAlpha = THREE.OneFactor;
    mat.blendDst = mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    mat.lights = false;
    mat.fog = false;
    mat.toneMapped = false;

    const aPos = attribute<'vec4'>('aPos', 'vec4');
    const aFrame = attribute<'vec4'>('aFrame', 'vec4');
    const aTint = attribute<'vec4'>('aTint', 'vec4');

    const cols = uniform(spec.cols);
    const rows = uniform(spec.rows);
    const softFactor = uniform(spec.softFactor);
    const nearLo = uniform(spec.nearFade?.[0] ?? 0.25);
    const nearHi = uniform(spec.nearFade?.[1] ?? 1.4);
    const mono = uniform(spec.mono ? 1 : 0);

    mat.positionNode = Fn(() => {
      const size = aPos.w;
      const center = aPos.xyz;
      const corner = positionGeometry.xy;
      const c = cos(aFrame.w);
      const s = sin(aFrame.w);
      const spun = vec2(corner.x.mul(c).sub(corner.y.mul(s)), corner.x.mul(s).add(corner.y.mul(c))).mul(size);
      return billboardCorner(center, spun);
    })();

    mat.colorNode = Fn(() => {
      const localUv = uv();
      const cellUv = (idx: N) => {
        const col = mod(idx, cols);
        const row = floor(idx.div(cols));
        // flipY = true: row 0 is at the top of the texture (v = 1 - 1/rows .. 1)
        const u = col.add(localUv.x).div(cols);
        const v = rows.sub(1).sub(row).add(localUv.y).div(rows);
        return vec2(u, v);
      };

      const sA = texNode.sample(cellUv(aFrame.x));
      const sB = texNode.sample(cellUv(aFrame.y));
      const blended: N = mix(sA, sB, aFrame.z);

      // Soft particles: fade smoothly where the quad intersects world geometry & near camera.
      const sceneZ = perspectiveDepthToViewZ(sceneDepth.r, cameraNear, cameraFar);
      const soft = clamp(aPos.w.mul(softFactor), float(0.05), float(1.4));
      const fade = clamp(positionView.z.sub(sceneZ).div(soft), 0, 1).mul(
        smoothstep(nearLo, nearHi, positionView.z.negate()),
      );

      // The baked WebP stores straight RGB + smooth alpha; convert to premultiplied HDR here.
      const alpha = blended.a.mul(aTint.w).mul(fade);
      const luma = vec3(dot(blended.rgb, vec3(0.2126, 0.7152, 0.0722)).mul(1.35));
      const src: N = mix(blended.rgb, luma, mono);
      const premulRgb = src.mul(aTint.rgb).mul(alpha);
      return vec4(premulRgb, alpha);
    })();

    // All flipbook kinds share one shader build; only their atlas texture and scalar parameters differ.
    declareTwinShape(mat, `sfxlab-${idOf(sceneDepth)}`, { nodes: [texNode, cols, rows, softFactor, nearLo, nearHi, mono] });

    return mat;
  }
}
