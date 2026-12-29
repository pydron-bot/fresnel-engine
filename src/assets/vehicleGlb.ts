/**
 * Reusable Multi-Archetype Blender Vehicle GLB Loader (`VehicleGlbLibrary`) for Fresnel Engine:
 *  - Loads a multi-car `vehicles.glb` pack (each archetype as a root child) + optional `vehicle_decals.png`
 *  - Produces single-draw vertex-tagged `BufferGeometry` per archetype for `TrafficSystem.attachVehicleArchetypes`
 *  - Clones individual hero / pursuit / parked 3D car instances with steering front-wheel pivots, glossy paint,
 *    decal overlay, glowing headlights/taillights & flashing police siren bars!
 *  - WebGPU-native node materials (`CarPartMaterial`, `shaderfx` decal feature); WebGL 2 backend as fallback.
 */
import * as THREE from 'three/webgpu';
import { materialMetalness, materialRoughness, mix, positionLocal, texture, uniform, uv, vec3, vec4 } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCarDetailPbrMaps, createUrbanMetalPbrMaps, type PbrTextureSet } from './carPbrMaps';
import { inSteps, type Rest, type Steps } from '../core/steps';
import { fx } from '../webgpu/core/shaderfx';
import { NO_CUT, setShadowCut } from '../webgpu/core/shadowCut';
import { declareTwinShape } from '../webgpu/core/twinShape';
import { CarPartMaterial, carPartColor, PART, perPart, perPartEmissive, rollWheels, steerWheels } from './carShading';
import { applyCarWear } from './carWear';

/** Node materials created by the library (`createBatchMaterial`). */
export type VehicleMaterial = THREE.MeshStandardNodeMaterial;

/** A node-material copy of a (GLTF-loaded) `MeshStandardMaterial`: every standard property carried over. */
function toStandardNode(src: THREE.Material): VehicleMaterial {
  if ((src as { isNodeMaterial?: boolean }).isNodeMaterial) return src.clone() as VehicleMaterial;
  const m = new THREE.MeshStandardNodeMaterial();
  // MeshStandardMaterial.copy only touches properties the node material shares (colour, maps, PBR scalars, flags).
  THREE.MeshStandardMaterial.prototype.copy.call(m as unknown as THREE.MeshStandardMaterial, src as THREE.MeshStandardMaterial);
  return m;
}

let cachedCarPbr: { paint: PbrTextureSet; tire: PbrTextureSet; trim: PbrTextureSet } | null = null;
function getCarPbr(): { paint: PbrTextureSet; tire: PbrTextureSet; trim: PbrTextureSet } {
  if (!cachedCarPbr) {
    const dt = createCarDetailPbrMaps(128);
    cachedCarPbr = { paint: dt.paint, tire: dt.tire, trim: createUrbanMetalPbrMaps(128) };
  }
  return cachedCarPbr;
}

function ensureBoxUvs(geo: THREE.BufferGeometry, scale = 1.4): void {
  if (geo.getAttribute('uv')) return;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) return;
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
    if (ay >= ax && ay >= az) { uvs[i * 2] = px * scale; uvs[i * 2 + 1] = pz * scale; }
    else if (ax >= az) { uvs[i * 2] = pz * scale; uvs[i * 2 + 1] = py * scale; }
    else { uvs[i * 2] = px * scale; uvs[i * 2 + 1] = py * scale; }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export const CAR_PART_KIND = {
  paint: 0,
  glass: 1,
  headlight: 2,
  taillight: 3,
  tyre: 4,
  trim: 5,
  sirenBlue: 6,
  sirenRed: 7,
  other: 8,
} as const;

export function classifyCarMaterial(name: string): number {
  switch (name) {
    case 'paint': return CAR_PART_KIND.paint;
    case 'glass': return CAR_PART_KIND.glass;
    case 'headlight': return CAR_PART_KIND.headlight;
    case 'taillight': return CAR_PART_KIND.taillight;
    case 'tyre': return CAR_PART_KIND.tyre;
    case 'trim': return CAR_PART_KIND.trim;
    case 'siren_blue': return CAR_PART_KIND.sirenBlue;
    case 'siren_red': return CAR_PART_KIND.sirenRed;
    default: return CAR_PART_KIND.other;
  }
}

export interface VehicleInstanceHandle {
  root: THREE.Group;
  frontWheels: THREE.Object3D[];
  seatAnchor: THREE.Vector3 | null;
  /**
   * Materials whose `color` / `emissiveIntensity` the game drives. Plain `MeshStandardMaterial`s (the WebGPU renderer
   * builds node versions of them; on the single-draw path they are state proxies feeding the car's TSL uniforms).
   */
  paintMats: THREE.MeshStandardMaterial[];
  headMats: THREE.MeshStandardMaterial[];
  tailMats: THREE.MeshStandardMaterial[];
  sirenBlueMats: THREE.MeshStandardMaterial[];
  sirenRedMats: THREE.MeshStandardMaterial[];
  /**
   * v6.3.0: the car's wear-shader input (wear, damage, seed, charred: `applyCarWear`), read every frame. Games set
   * it from the car's state (`carWear`, `bodyworkDamage`, `wearSeed`, 1 once it has blown up). Single-draw cars only
   * (the per-mesh clone fallback ignores it).
   */
  wear: THREE.Vector4;
  /**
   * Detach `root` and free every material created for THIS instance (shared archetype geometry and
   * library textures are left alone — they belong to `VehicleGlbLibrary.dispose()`). Idempotent.
   */
  dispose(): void;
}

/**
 * Scale a loaded texture's image down (in place) so neither side exceeds `maxSize`, keeping its aspect, through a
 * canvas with high-quality smoothing. Does nothing where there is no canvas (tests, workers without OffscreenCanvas)
 * or when the image already fits. Returns whether it scaled.
 */
export function downscaleImage(t: THREE.Texture, maxSize: number): boolean {
  const img = t.image as { width?: number; height?: number } | null;
  const w = img?.width ?? 0, h = img?.height ?? 0;
  if (!img || w <= maxSize && h <= maxSize || w === 0 || h === 0) return false;
  const k = maxSize / Math.max(w, h);
  const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
  const canvas: (HTMLCanvasElement | OffscreenCanvas) | null = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(cw, ch)
    : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: cw, height: ch }) : null;
  const ctx = canvas?.getContext('2d') as (CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) | null | undefined;
  if (!canvas || !ctx) return false;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img as CanvasImageSource, 0, 0, cw, ch);
  t.image = canvas;
  t.needsUpdate = true;
  return true;
}

/** Thrown by `VehicleGlbLibrary.load(..., { strict: true })` when the vehicle pack cannot be loaded. */
export class VehicleGlbLoadError extends Error {
  readonly url: string;
  override readonly cause: unknown;
  constructor(url: string, cause: unknown) {
    super(`[VehicleGlbLibrary] failed to load vehicle pack "${url}": ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'VehicleGlbLoadError';
    this.url = url;
    this.cause = cause;
  }
}

function makeInstanceDisposer(root: THREE.Object3D, materials: Iterable<THREE.Material>): () => void {
  let done = false;
  const mats = [...materials];
  return () => {
    if (done) return;
    done = true;
    root.removeFromParent();
    for (const m of mats) m.dispose();
  };
}

// A multi-material glTF mesh loads as a group of submeshes. Its group
// carries the axle pivot. Trucks can have additional rear axles (RL2, RL3).
const wheelName = /_wheel_[FR][LR]\d*$/;

/**
 * Merge one vehicle archetype (a GLB root) into ONE vertex-tagged geometry: `aPartColor`, `aPartKind`,
 * `aWheelPivot` (hub x/z, z = 1 on steered wheels, -1 on rear wheels) and `aDecalUv` (-1 = none), interleaved in one buffer.
 */
export function buildTaggedArchetypeGeometry(root: THREE.Object3D): THREE.BufferGeometry | null {
  const savedPos = root.position.clone();
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const hasDecals = root.userData?.decals === 1;
  const parts: THREE.BufferGeometry[] = [];
  const toRoot = new THREE.Matrix4();
  const pivot = new THREE.Vector3();
  let wheelRadius = 0;
  let fixedTrack = false;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    if (!mat) return;
    toRoot.multiplyMatrices(invRoot, mesh.matrixWorld);

    let g = mesh.geometry.clone();
    const kind = classifyCarMaterial(mat.name);
    const keepUv = hasDecals && kind === CAR_PART_KIND.paint && g.getAttribute('uv') !== undefined;
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && !(keepUv && attr === 'uv')) {
        g.deleteAttribute(attr);
      }
    }
    if (g.index) g = g.toNonIndexed();
    g.applyMatrix4(toRoot);
    if (!g.getAttribute('normal')) g.computeVertexNormals();

    const n = g.getAttribute('position').count;
    const cArr = new Float32Array(n * 3);
    const kArr = new Float32Array(n).fill(kind);
    const wArr = new Float32Array(n * 3);
    const dArr = new Float32Array(n * 2).fill(-1);

    const col = mat.color ?? new THREE.Color(0xffffff);
    const owner = wheelName.test(mesh.name) ? mesh : mesh.parent;
    const wheel = owner && wheelName.test(owner.name) ? owner : null;
    const front = wheel && /_wheel_F/.test(wheel.name);
    if (wheel) {
      pivot.setFromMatrixPosition(wheel.matrixWorld).applyMatrix4(invRoot);
      // A ski may steer but must never roll. The sled's rear track is fixed.
      if (front) wheelRadius = pivot.y;
      else if (pivot.y <= 0) fixedTrack = true;
    }
    const uvAttr = keepUv ? (g.getAttribute('uv') as THREE.BufferAttribute) : null;
    if (uvAttr) g.deleteAttribute('uv');

    for (let i = 0; i < n; i++) {
      cArr[i * 3] = col.r;
      cArr[i * 3 + 1] = col.g;
      cArr[i * 3 + 2] = col.b;
      if (wheel) {
        wArr[i * 3] = pivot.x;
        wArr[i * 3 + 1] = pivot.z;
        wArr[i * 3 + 2] = front ? 1 : -1;
      }
      if (uvAttr) {
        dArr[i * 2] = uvAttr.getX(i);
        dArr[i * 2 + 1] = uvAttr.getY(i);
      }
    }
    g.setAttribute('aPartColor', new THREE.BufferAttribute(cArr, 3));
    g.setAttribute('aPartKind', new THREE.BufferAttribute(kArr, 1));
    g.setAttribute('aWheelPivot', new THREE.BufferAttribute(wArr, 3));
    g.setAttribute('aDecalUv', new THREE.BufferAttribute(dArr, 2));
    parts.push(g);
  });

  root.position.copy(savedPos);
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (merged) {
    interleavePartAttributes(merged);
    if (wheelRadius > 0 && !fixedTrack) merged.userData.wheelRadius = wheelRadius;
  }
  return merged;
}

/** Per-vertex part tags, interleaved into ONE vertex buffer (WebGPU allows only 8 vertex buffers per pipeline). */
const PART_ATTRIBUTES: ReadonlyArray<readonly [string, number]> = [['aPartColor', 3], ['aPartKind', 1], ['aWheelPivot', 3], ['aDecalUv', 2]];

function interleavePartAttributes(geo: THREE.BufferGeometry): void {
  const n = geo.getAttribute('position').count;
  const stride = PART_ATTRIBUTES.reduce((a, [, size]) => a + size, 0);
  const data = new Float32Array(n * stride);
  const buffer = new THREE.InterleavedBuffer(data, stride);
  let offset = 0;
  for (const [name, size] of PART_ATTRIBUTES) {
    const src = geo.getAttribute(name) as THREE.BufferAttribute;
    for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) data[i * stride + offset + c] = src.array[i * size + c];
    geo.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset));
    offset += size;
  }
}

/** The shared single-draw car material's per-draw uniforms (object group: set per mesh in `onBeforeRender`). */
function makeSingleCarUniforms() {
  return {
    paint: uniform(new THREE.Color(0xffffff)),
    steer: uniform(0),
    roll: uniform(new THREE.Vector3(1, 0, 0)),
    head: uniform(3.0),
    tail: uniform(2.2),
    blue: uniform(1.5),
    red: uniform(1.5),
    wear: uniform(new THREE.Vector4()),
  };
}
type SingleCarUniforms = ReturnType<typeof makeSingleCarUniforms>;

export class VehicleGlbLibrary {
  readonly roots = new Map<string, THREE.Object3D>();
  readonly instancedGeometries = new Map<string, THREE.BufferGeometry>();
  decals: THREE.Texture | null = null;
  /** Set when `load()` degraded to an empty library (missing / broken `vehicles.glb`). */
  loadError: VehicleGlbLoadError | null = null;
  private disposed = false;

  /** True when no archetypes are available (load failed or empty pack) — callers keep procedural cars. */
  get isEmpty(): boolean {
    return this.roots.size === 0;
  }

  /**
   * Load a multi-archetype vehicle pack. By default a missing/broken pack (e.g. HTTP 404) does NOT reject:
   * it logs a clear warning and resolves to an EMPTY library (`isEmpty`, `loadError` set) so callers keep
   * their procedural fallback (`TrafficSystem`'s built-in cars; `createInstance` returns `null`).
   * Pass `{ strict: true }` to reject with a typed `VehicleGlbLoadError` instead.
   * `decalMaxSize` (6.17.4): scale the decal atlas down to at most this many pixels a side before upload (the
   * 2048×1536 atlas is 16 MB of GPU memory with its mips; 1024 is 4 MB, plenty at a phone's resolution).
   * `rest`: called after each vehicle taken in; what it returns is waited for (a game being played goes on meanwhile).
   */
  static async load(vehiclesGlbUrl: string, decalsUrl?: string, opts: { strict?: boolean; decalMaxSize?: number; rest?: Rest; worker?: boolean } = {}): Promise<VehicleGlbLibrary> {
    const lib = new VehicleGlbLibrary();
    const texLoader = new THREE.TextureLoader();

    const decalsPromise = decalsUrl
      ? texLoader.loadAsync(decalsUrl).then(
          (t) => {
            if (opts.decalMaxSize) downscaleImage(t, opts.decalMaxSize);
            t.colorSpace = THREE.SRGBColorSpace;
            t.flipY = false;
            t.anisotropy = 4;
            return t;
          },
          () => null,
        )
      : Promise.resolve(null);

    const useWorker = opts.worker !== false && typeof Worker !== 'undefined';
    if (useWorker) {
      const absUrl = typeof location !== 'undefined' ? new URL(vehiclesGlbUrl, location.href).href : vehiclesGlbUrl;
      const packed = await VehicleGlbLibrary.loadViaWorker(absUrl).catch(() => null);
      if (packed) {
        lib.decals = await decalsPromise;
        for (const arch of packed) {
          const stub = new THREE.Group();
          stub.name = arch.name;
          stub.userData.decals = arch.hasDecals ? 1 : 0;
          lib.roots.set(arch.name, stub);
          lib.seats.set(
            arch.name,
            arch.seatAnchor ? new THREE.Vector3(arch.seatAnchor[0], arch.seatAnchor[1], arch.seatAnchor[2]) : null,
          );
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(arch.position, 3));
          geo.setAttribute('normal', new THREE.BufferAttribute(arch.normal, 3));
          const ib = new THREE.InterleavedBuffer(arch.interleaved, 9);
          geo.setAttribute('aPartColor', new THREE.InterleavedBufferAttribute(ib, 3, 0));
          geo.setAttribute('aPartKind', new THREE.InterleavedBufferAttribute(ib, 1, 3));
          geo.setAttribute('aWheelPivot', new THREE.InterleavedBufferAttribute(ib, 3, 4));
          geo.setAttribute('aDecalUv', new THREE.InterleavedBufferAttribute(ib, 2, 7));
          if (arch.wheelRadius > 0) geo.userData.wheelRadius = arch.wheelRadius;
          if (arch.wheelParts) geo.userData.wheelParts = arch.wheelParts;
          geo.computeBoundingSphere();
          lib.instancedGeometries.set(arch.name, geo);
        }
        return lib;
      }
    }

    const gltfLoader = new GLTFLoader();
    const [gltf, decals] = await Promise.all([
      gltfLoader.loadAsync(vehiclesGlbUrl).catch((err: unknown) => {
        const e = new VehicleGlbLoadError(vehiclesGlbUrl, err);
        if (opts.strict) throw e;
        console.warn(`${e.message} — falling back to procedural vehicles.`);
        lib.loadError = e;
        return null;
      }),
      decalsPromise,
    ]);
    if (!gltf) {
      decals?.dispose();
      return lib;
    }
    lib.decals = decals;

    await inSteps(lib.takeIn(gltf.scene), opts.rest);
    return lib;
  }

  private static loadViaWorker(url: string): Promise<{
    name: string;
    hasDecals: boolean;
    position: Float32Array;
    normal: Float32Array;
    interleaved: Float32Array;
    wheelRadius: number;
    seatAnchor: [number, number, number] | null;
    wheelParts: { key: 'fl' | 'fr' | 'rl' | 'rr'; hub: [number, number, number]; begin: number; end: number }[] | null;
  }[] | null> {
    return new Promise((resolve) => {
      let worker: Worker;
      try {
        worker = new Worker(new URL('./vehicleGlb.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        resolve(null);
        return;
      }
      const finish = (val: {
        name: string;
        hasDecals: boolean;
        position: Float32Array;
        normal: Float32Array;
        interleaved: Float32Array;
        wheelRadius: number;
        seatAnchor: [number, number, number] | null;
        wheelParts: { key: 'fl' | 'fr' | 'rl' | 'rr'; hub: [number, number, number]; begin: number; end: number }[] | null;
      }[] | null) => {
        worker.terminate();
        resolve(val);
      };
      worker.onmessage = (ev: MessageEvent<{ ok: true; archetypes: NonNullable<Parameters<typeof finish>[0]> } | { ok: false; message: string }>) => {
        finish(ev.data.ok ? ev.data.archetypes : null);
      };
      worker.onerror = () => finish(null);
      worker.postMessage({ url });
    });
  }

  private *takeIn(scene: THREE.Object3D): Steps<void> {
    for (const child of [...scene.children]) {
      child.position.set(0, 0, 0);
      this.roots.set(child.name, child);
      const geo = buildTaggedArchetypeGeometry(child);
      if (geo) this.instancedGeometries.set(child.name, geo);
      yield `models: ${child.name}`;
    }
  }

  get archetypeNames(): string[] {
    return [...this.roots.keys()];
  }

  private readonly seats = new Map<string, THREE.Vector3 | null>();

  /**
   * Where a ridden vehicle's rider sits (its `<arch>_seat` empty, in the archetype root's space: where the rider's
   * hips go), or null if the model has none. Cached; don't mutate the result.
   */
  seatOf(archetype: string): THREE.Vector3 | null {
    if (this.seats.has(archetype)) return this.seats.get(archetype)!;
    const src = this.roots.get(archetype);
    let seat: THREE.Vector3 | null = null;
    if (src) {
      src.position.set(0, 0, 0);
      src.updateMatrixWorld(true);
      const seatObj = src.getObjectByName(`${archetype}_seat`);
      if (seatObj) {
        const m = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(src.matrixWorld).invert(), seatObj.matrixWorld);
        seat = new THREE.Vector3().setFromMatrixPosition(m);
      }
    }
    this.seats.set(archetype, seat);
    return seat;
  }

  /**
   * Create an individual high-detail 3D vehicle in a SINGLE draw call (merged vertex-tagged geometry
   * with GPU front-wheel steering, crisp `vehicle_decals.png` overlay, lights & red/blue siren bars!).
   */
  private singleCar: { mat: CarPartMaterial; u: SingleCarUniforms } | null = null;

  /** The single-draw cars' shared node material (built once, on the first `createInstance`). */
  private singleCarMaterial(): { mat: CarPartMaterial; u: SingleCarUniforms } {
    if (this.singleCar) return this.singleCar;
    const u = makeSingleCarUniforms();
    const decalsTex = this.decals;
    const mat = new CarPartMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.22 });
    mat.name = `fe-single-car-${decalsTex ? 'dec' : 'plain'}`;
    // Not instanced: steering can live in positionNode (so the shadow pass steers the wheels too).
    mat.positionNode = steerWheels(rollWheels(positionLocal, u.roll), u.steer);
    mat.wheelRollNode = u.roll;
    mat.steerNormalNode = u.steer;
    mat.colorNode = carPartColor(u.paint, decalsTex);
    mat.roughnessNode = perPart({ [PART.paint]: 0.28, [PART.glass]: 0.08, [PART.tyre]: 0.88, [PART.trim]: 0.52 }, materialRoughness);
    mat.metalnessNode = perPart({ [PART.paint]: 0.22, [PART.glass]: 0.85, [PART.tyre]: 0.05 }, materialMetalness);
    mat.emissiveNode = perPartEmissive({
      [PART.headlight]: vec3(1.0, 0.94, 0.78).mul(u.head),
      [PART.taillight]: vec3(1.0, 0.09, 0.06).mul(u.tail),
      [PART.sirenBlue]: vec3(0.18, 0.52, 1.0).mul(u.blue),
      [PART.sirenRed]: vec3(1.0, 0.14, 0.14).mul(u.red),
    });
    applyCarWear(mat, u.wear, decalsTex !== null);
    mat.userData.prePassSkipColor = true;
    setShadowCut(mat, NO_CUT);
    this.singleCar = { mat, u };
    return this.singleCar;
  }

  createInstance(archetype: string, paintHex?: number): VehicleInstanceHandle | null {
    if (this.disposed) return null;
    const src = this.roots.get(archetype);
    if (!src) return null;

    src.position.set(0, 0, 0);
    src.updateMatrixWorld(true);
    const seatObj = src.getObjectByName(`${archetype}_seat`);
    let seatAnchor: THREE.Vector3 | null = null;
    if (seatObj) {
      const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
      const m = new THREE.Matrix4().multiplyMatrices(inv, seatObj.matrixWorld);
      seatAnchor = new THREE.Vector3().setFromMatrixPosition(m);
    }

    const mergedGeo = this.instancedGeometries.get(archetype);
    if (mergedGeo) {
      const root = new THREE.Group();
      const wheelProxy = new THREE.Object3D();
      const radius = mergedGeo.userData.wheelRadius ?? 0;
      wheelProxy.userData.wheelRadius = radius;
      // Proxies: never rendered, they hold the state games drive (`color`, `emissiveIntensity`, wheel yaw).
      const paintMatProxy = new THREE.MeshStandardMaterial({ color: paintHex ?? 0xffffff });
      const headMatProxy = new THREE.MeshStandardMaterial({ emissive: 0xffe8c2, emissiveIntensity: 3.0 });
      const tailMatProxy = new THREE.MeshStandardMaterial({ emissive: 0xff1e16, emissiveIntensity: 2.2 });
      const sirenBlueProxy = new THREE.MeshStandardMaterial({ emissive: 0x2563eb, emissiveIntensity: 1.5 });
      const sirenRedProxy = new THREE.MeshStandardMaterial({ emissive: 0xef4444, emissiveIntensity: 1.5 });

      const wear = new THREE.Vector4(0, 0, 0, 0);
      // One node material for every single-draw car (6.5.1): its uniforms are object-group uniforms, set per draw from
      // this instance's proxies in `onBeforeRender` (every pass: scene, pre-pass, shadows). A material per instance
      // made each new car (a police unit switching to SWAT, a carjacked ride) build its node graph on first sight —
      // a main-thread stall after warm-up even with the pipeline already compiled.
      const shared = this.singleCarMaterial();
      const u = shared.u;
      const mesh = new THREE.Mesh(mergedGeo, shared.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.onBeforeRender = () => {
        u.paint.value.copy(paintMatProxy.color);
        u.steer.value = wheelProxy.rotation.y;
        // SportDrive runs per-corner suspension and wheel roll on its own
        // deformed geometry. Do not apply the shared rigid-body roll twice.
        const phase = radius && mesh.geometry === mergedGeo ? wheelProxy.rotation.x : 0;
        u.roll.value.set(Math.cos(phase), Math.sin(phase), radius);
        u.head.value = headMatProxy.emissiveIntensity;
        u.tail.value = tailMatProxy.emissiveIntensity;
        u.blue.value = sirenBlueProxy.emissiveIntensity;
        u.red.value = sirenRedProxy.emissiveIntensity;
        u.wear.value.copy(wear);
      };
      root.add(mesh);
      return {
        root,
        frontWheels: [wheelProxy],
        seatAnchor,
        paintMats: [paintMatProxy],
        headMats: [headMatProxy],
        tailMats: [tailMatProxy],
        sirenBlueMats: [sirenBlueProxy],
        sirenRedMats: [sirenRedProxy],
        wear,
        // The shared material stays (the library's `dispose` frees it).
        dispose: makeInstanceDisposer(root, [paintMatProxy, headMatProxy, tailMatProxy, sirenBlueProxy, sirenRedProxy]),
      };
    }

    const clone = src.clone(true);
    clone.position.set(0, 0, 0);
    const root = new THREE.Group();
    root.add(clone);

    const frontWheels: THREE.Object3D[] = [];
    const paintMats: THREE.MeshStandardMaterial[] = [];
    const headMats: THREE.MeshStandardMaterial[] = [];
    const tailMats: THREE.MeshStandardMaterial[] = [];
    const sirenBlueMats: THREE.MeshStandardMaterial[] = [];
    const sirenRedMats: THREE.MeshStandardMaterial[] = [];
    const clonedMats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const hasDecals = src.userData?.decals === 1 && this.decals !== null;

    clone.traverse((obj) => {
      if (/_wheel_F[LR]$/.test(obj.name)) {
        frontWheels.push(obj);
      }
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      ensureBoxUvs(mesh.geometry, 1.8);

      const wrapMat = (orig: THREE.Material): THREE.MeshStandardMaterial => {
        let m = clonedMats.get(orig);
        if (m) return m;
        m = (orig as THREE.MeshStandardMaterial).clone();
        const kind = classifyCarMaterial(m.name);
        const carPbr = getCarPbr();
        if (kind === CAR_PART_KIND.paint) {
          if (paintHex !== undefined) m.color.setHex(paintHex);
          m.roughness = 0.32;
          m.roughnessMap = carPbr.paint.roughnessMap;
          m.bumpMap = carPbr.paint.bumpMap;
          m.bumpScale = 0.008;
          // Moderate dielectric/clearcoat metalness so crisp white police paint (#f2f2f2) & yellow taxis stay bright!
          m.metalness = 0.22;
          if (hasDecals && this.decals) {
            // Composite subtle crisp decals (panel seams, grille, plates) over paint via shader
            const decTex = this.decals;
            // Decals need a node material: same properties, plus the decal feature on the colour slot. It is
            // handed out with the plain-material type (it has the same `color` / `emissive*` / PBR fields).
            const nm = toStandardNode(m);
            m.dispose();
            const dec = texture(decTex, uv());
            fx(nm).add({
              id: 'car-decals',
              slots: { color: (prev) => vec4(mix(prev.rgb, dec.rgb, dec.a.mul(0.92)), prev.a) },
            });
            m = nm as unknown as THREE.MeshStandardMaterial;
          }
          paintMats.push(m);
        } else if (kind === CAR_PART_KIND.glass) {
          m.color.setHex(0x0c1624);
          m.roughness = 0.06;
          m.metalness = 0.90;
        } else if (kind === CAR_PART_KIND.tyre) {
          m.map = carPbr.tire.map;
          m.roughnessMap = carPbr.tire.roughnessMap;
          m.bumpMap = carPbr.tire.bumpMap;
          m.bumpScale = 0.04;
          m.roughness = 1.0;
          m.metalness = 0.06;
        } else if (kind === CAR_PART_KIND.trim) {
          m.map = carPbr.trim.map;
          m.roughnessMap = carPbr.trim.roughnessMap;
          m.bumpMap = carPbr.trim.bumpMap;
          m.bumpScale = 0.025;
          m.roughness = 1.0;
          m.metalness = 0.36;
        } else if (kind === CAR_PART_KIND.headlight) {
          m.emissive.setHex(0xffe8c2);
          m.emissiveIntensity = 3.2;
          headMats.push(m);
        } else if (kind === CAR_PART_KIND.taillight) {
          m.emissive.setHex(0xff1e16);
          m.emissiveIntensity = 2.4;
          tailMats.push(m);
        } else if (kind === CAR_PART_KIND.sirenBlue) {
          m.emissive.setHex(0x2563eb);
          m.emissiveIntensity = 2.5;
          sirenBlueMats.push(m);
        } else if (kind === CAR_PART_KIND.sirenRed) {
          m.emissive.setHex(0xef4444);
          m.emissiveIntensity = 2.5;
          sirenRedMats.push(m);
        }
        clonedMats.set(orig, m);
        return m;
      };

      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(wrapMat)
        : wrapMat(mesh.material);
    });

    return {
      root,
      frontWheels,
      seatAnchor,
      paintMats,
      headMats,
      tailMats,
      sirenBlueMats,
      sirenRedMats,
      wear: new THREE.Vector4(),
      // Cloned meshes share the library's geometry & PBR textures: only the per-instance materials are freed.
      dispose: makeInstanceDisposer(root, clonedMats.values()),
    };
  }

  /**
   * Create a single-draw node material for `instancedGeometries` (e.g. parked Police HQ / Fire / Ambulance fleets)
   * that properly shades `aPartKind` (paint vs dark trim/tyres/glass/lights) and composites `vehicle_decals.png`!
   */
  createBatchMaterial(paintHex: number): VehicleMaterial {
    const decalsTex = this.decals;
    const mat = new CarPartMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.24,
    });
    mat.name = `fe-civic-batch-${decalsTex ? 'dec' : 'plain'}`;
    const paintUniform = uniform(new THREE.Color(paintHex));
    mat.colorNode = carPartColor(paintUniform, decalsTex);
    declareTwinShape(mat, mat.name, { nodes: [paintUniform], textures: decalsTex ? [decalsTex] : [] });
    mat.userData.prePassSkipColor = true;
    setShadowCut(mat, NO_CUT);
    return mat;
  }


  /**
   * Free the merged archetype geometries, source GLB meshes/materials and the decal texture. Instances
   * created earlier share these, so dispose them (or stop rendering them) first. Idempotent.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.singleCar?.mat.dispose();
    this.singleCar = null;
    for (const g of this.instancedGeometries.values()) g.dispose();
    this.instancedGeometries.clear();
    const seen = new Set<object>();
    for (const root of this.roots.values()) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (!seen.has(mesh.geometry)) {
          seen.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (!m || seen.has(m)) continue;
          seen.add(m);
          const sm = m as THREE.MeshStandardMaterial;
          // Shared procedural car PBR maps (module cache) are reused across libraries: don't free those.
          if (sm.map && !seen.has(sm.map) && sm.map !== this.decals) {
            seen.add(sm.map);
            sm.map.dispose();
          }
          m.dispose();
        }
      });
    }
    this.roots.clear();
    this.decals?.dispose();
    this.decals = null;
  }
}
