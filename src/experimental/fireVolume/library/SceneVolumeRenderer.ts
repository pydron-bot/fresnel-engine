/*
 * Adapted from threejs-fire-pro (https://github.com/dgreenheck/threejs-fire-pro, commit c284f0b).
 * Copyright (c) 2026 Daniel Greenheck
 * Licensed under the MIT License (full text in ASSETS_CREDITS.md under "Code attributions").
 */
import { GPUBufferUsage, GPUTextureUsage, type GPUBuffer, type GPUTexture, type GPUSampler } from '../engine/gpuTypes';
import { BufferUploads } from '../engine/BufferUploads';
import {
  BackSide,
  BoxGeometry,
  Camera,
  Color,
  CustomBlending,
  DepthTexture,
  ExternalTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  NodeMaterial,
  Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RedFormat,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGPURenderer,
  type AmbientLight,
  type Data3DTexture,
  type DirectionalLight,
  type Node,
  type Scene,
} from 'three/webgpu';
import {
  sampler,
  screenUV,
  texture,
  texture3D,
  uniform,
  viewportDepthTexture,
  wgsl,
  wgslFn,
} from 'three/tsl';
import { FluidSimulation } from '../engine/FluidSimulation';
import { VolumeLighting } from '../engine/VolumeLighting';
import { SLICE_PARAMS, VolumeSlices } from '../engine/VolumeSlices';
import { createBlackbodyTexture } from '../engine/BlackbodyLut';
import { SHADOW_STEPS, type RenderSettings } from '../engine/types';
import {
  DEBUG_FIELDS,
  DEBUG_SCALES,
  type DebugField,
  type ResolvedSimulationOptions,
  type Vec3,
} from './options';
import { sceneVolumeWgsl as source } from '../engine/shaders/sceneVolume';
import { fireEmissionWgsl as emissionSource } from '../engine/shaders/fireEmission';
import { volumeReconstructionWgsl as reconstructionSource } from '../engine/shaders/volumeReconstruction';
import { volumeMarchWgsl as marchSource } from '../engine/shaders/volumeMarch';
import { volumeBricksWgsl as bricksSource } from '../engine/shaders/volumeBricks';
import { poolWgsl as poolSource } from '../engine/shaders/pool';
import type { Turns } from '../../../webgpu/core/inTurns';

const fireEmission = wgsl(emissionSource);
const shadeVolume = wgslFn(source.slice(source.indexOf('fn fireProSceneVolume')), [
  fireEmission,
  wgsl(poolSource),
  wgsl(bricksSource),
  wgsl(reconstructionSource),
  wgsl(marchSource),
]);

/** Pixels the half-resolution march takes the picture for, at most (`640×360` slices at 1080p: ~10.5 MiB, 2.25× faster). */
const MOST_SLICED_PIXELS = 1280 * 720;

const _vp = new Matrix4();
const _corner = new Vector4();

/** Draws into a LateLayer or application render pipeline with premultiplied volume radiance. */
export class SceneVolumeRenderer extends Mesh<BoxGeometry, NodeMaterial> {
  private readonly params: GPUBuffer;
  private readonly values = new Float32Array(20);
  private readonly gpuSampler: GPUSampler;
  private readonly blackbody: GPUTexture;
  private lighting!: VolumeLighting;
  private slicer!: VolumeSlices;
  /** Placeholder bound while the half-resolution march is off or empty. */
  private readonly emptySlices: GPUTexture;
  private readonly sliceParams = new Float32Array(SLICE_PARAMS);
  private uploads?: BufferUploads;
  private readonly wrappers = new Map<GPUTexture, ExternalTexture>();
  private readonly field = texture3D(null as unknown as Data3DTexture);
  private readonly pages = texture(null as unknown as Texture);
  private readonly boxes = texture(null as unknown as Texture);
  private readonly smokeField = texture3D(null as unknown as Data3DTexture);
  private readonly smokeDivisor = uniform(1);
  private readonly velocityDivisor = uniform(1);
  private readonly velocity = texture3D(null as unknown as Data3DTexture);
  private readonly solverField = texture3D(null as unknown as Data3DTexture);
  private debugField: DebugField = 'beauty';
  private readonly incident = texture3D(null as unknown as Data3DTexture);
  private readonly occupancy = texture3D(null as unknown as Data3DTexture);
  private readonly slices = texture3D(null as unknown as Data3DTexture);
  private readonly halfResolution = uniform(0);
  /** Voxel size, log2 of field brick size, box count, fog start distance (m). */
  private readonly grid = uniform(new Vector4());
  private readonly inverseVP = uniform(new Matrix4());
  private readonly optical = uniform(new Vector4());
  private readonly light = uniform(new Vector4());
  private readonly smoke = uniform(new Vector4());
  private readonly fire = uniform(new Vector4());
  private readonly sootGlow = uniform(0.25);
  private readonly sampling = uniform(new Vector2());
  private readonly viewport = uniform(new Vector2());
  private readonly sceneLight = uniform(new Vector4());
  private readonly ambient = uniform(new Vector4());
  private readonly fogColor = uniform(new Vector4(0, 0, 0, 0));
  private readonly sliceBounds = uniform(new Vector4(0, 0, 1, 1));
  /** Scale and offset from the picture to the slices, which hold only the part the volume covers. */
  private readonly sliceArea = uniform(new Vector4(1, 1, 0, 0));
  private readonly displayField = uniform(0);
  private readonly debugScale = uniform(new Vector2(1, 0));
  private readonly reconstructionFilter = uniform(2);
  private readonly depth: DepthTexture | null;
  private readonly direction = new Vector3();
  private readonly tmpTarget = new Vector2();
  private externalLighting: { dir: Vec3; direct: Vec3; ambient: Vec3 } | null = null;
  private disposed = false;
  private previousField?: GPUTexture;
  private previousSmoke?: GPUTexture;
  private fitted = -1;
  private boxMin: Vec3 = [0, 0, 0];
  private boxMax: Vec3 = [0, 0, 0];
  private hasBoxes = false;
  private wantHalfRes = false;
  /** Fraction (0..1) of the half-res target marched by the last slice pass. */
  lastSliceRectFraction = 0;

  private constructor(
    private readonly owner: WebGPURenderer,
    private readonly simulation: FluidSimulation,
    private readonly options: () => ResolvedSimulationOptions,
    sceneDepthNode?: Node | null,
  ) {
    const geometry = new BoxGeometry(1, 1, 1);
    const material = new NodeMaterial();
    Object.assign(material, {
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: BackSide,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    });
    super(geometry, material);
    this.name = 'FireVolume renderer';
    this.visible = false;
    this.frustumCulled = false;
    this.depth = sceneDepthNode ? null : new DepthTexture();
    const device = simulation.device;
    this.params = device.createBuffer({
      label: 'Scene volume parameters',
      size: this.values.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.gpuSampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    this.blackbody = createBlackbodyTexture(device);
    this.emptySlices = device.createTexture({
      label: 'Empty depth slices',
      size: [1, 1, 1],
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    const depthExpr = sceneDepthNode
      ? (sceneDepthNode as unknown as { r: Node }).r
      : (viewportDepthTexture as unknown as (uv: Node, level: null, depth: DepthTexture) => Node)(
          screenUV,
          null,
          this.depth!,
        );
    material.fragmentNode = shadeVolume({
      fields: this.field,
      smokeField: this.smokeField,
      smokeDivisor: this.smokeDivisor,
      velocityDivisor: this.velocityDivisor,
      pages: this.pages,
      boxes: this.boxes,
      grid: this.grid,
      reconstructionFilter: this.reconstructionFilter,
      velocityField: this.velocity,
      solverField: this.solverField,
      linearSampler: sampler(this.field),
      lighting: this.incident,
      occupancy: this.occupancy,
      lut: texture(this.wrap(this.blackbody)),
      slices: this.slices,
      halfResolution: this.halfResolution,
      inverseViewProjection: this.inverseVP,
      optical: this.optical,
      light: this.light,
      smoke: this.smoke,
      fire: this.fire,
      sootGlow: this.sootGlow,
      sampling: this.sampling,
      viewport: this.viewport,
      sceneDepth: depthExpr,
      uv: screenUV,
      sceneLight: this.sceneLight,
      ambientLight: this.ambient,
      displayField: this.displayField,
      debugScale: this.debugScale,
      fogColor: this.fogColor,
      sliceBounds: this.sliceBounds,
      sliceArea: this.sliceArea,
    });
    this.onBeforeRender = (renderer, scene, camera) => {
      if (this.disposed) return;
      if ((renderer as unknown) !== this.owner)
        throw new Error('Render FireSimulation with its initialization renderer.');
      this.prepare(camera, scene);
    };
  }

  static async create(
    renderer: WebGPURenderer,
    simulation: FluidSimulation,
    _parent: Object3D,
    options: () => ResolvedSimulationOptions,
    field: DebugField,
    sceneDepthNode?: Node | null,
    turns: Turns = {},
  ): Promise<SceneVolumeRenderer> {
    const result = new SceneVolumeRenderer(renderer, simulation, options, sceneDepthNode);
    try {
      result.lighting = await VolumeLighting.create(
        simulation.device,
        result.params,
        result.gpuSampler,
        result.blackbody,
        turns,
      );
      result.slicer = await VolumeSlices.create(simulation.device, result.gpuSampler);
      result.setDebug(field);
      result.update();
      return result;
    } catch (error) {
      result.dispose();
      throw error;
    }
  }

  setExternalLighting(dir: Vec3, directColor: Vec3, ambientColor: Vec3): void {
    this.externalLighting = { dir: [...dir], direct: [...directColor], ambient: [...ambientColor] };
  }

  clearExternalLighting(): void {
    this.externalLighting = null;
  }

  setFog(color: Vec3, density: number, startDistance = 0): void {
    this.fogColor.value.set(color[0], color[1], color[2], Math.max(0, density));
    this.grid.value.w = Math.max(0, startDistance);
  }

  private fit(): void {
    this.lighting.sync(this.simulation);
    if (this.lighting.version === this.fitted) return;
    this.fitted = this.lighting.version;
    const boxes = this.lighting.boxList;
    this.hasBoxes = boxes.length > 0;
    this.visible = this.hasBoxes;
    if (!this.hasBoxes) return;
    const size = this.simulation.brickCells * this.simulation.voxelSize;
    const lo: Vec3 = [
      Math.min(...boxes.map((b) => b.lo[0])) * size,
      Math.min(...boxes.map((b) => b.lo[1])) * size,
      Math.min(...boxes.map((b) => b.lo[2])) * size,
    ];
    const hi: Vec3 = [
      (Math.max(...boxes.map((b) => b.hi[0])) + 1) * size,
      (Math.max(...boxes.map((b) => b.hi[1])) + 1) * size,
      (Math.max(...boxes.map((b) => b.hi[2])) + 1) * size,
    ];
    this.boxMin = lo;
    this.boxMax = hi;
    this.position.set((lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5, (lo[2] + hi[2]) * 0.5);
    this.scale.set(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    this.updateMatrix();
  }

  setDebug(field: DebugField): void {
    this.debugField = field;
    this.displayField.value = DEBUG_FIELDS.indexOf(field);
    if (field !== 'beauty') {
      const { range, signed } = DEBUG_SCALES[field];
      this.debugScale.value.set(range, Number(signed));
    }
  }

  invalidate(): void {
    this.lighting?.invalidate();
  }

  reset(): void {
    this.fitted = -1;
    this.hasBoxes = false;
    this.visible = false;
    this.invalidate();
  }

  private wrap(source: GPUTexture): ExternalTexture {
    let wrapper = this.wrappers.get(source);
    if (!wrapper) {
      const float = source.format === 'r32float' || source.format === 'rgba32float';
      wrapper = new ExternalTexture(source);
      Object.assign(wrapper, {
        is3DTexture: source.dimension === '3d',
        image: { width: source.width, height: source.height, depth: source.depthOrArrayLayers },
        type: float ? FloatType : HalfFloatType,
        ...(['r32float', 'r16float'].includes(source.format) ? { format: RedFormat } : {}),
        minFilter: float ? NearestFilter : LinearFilter,
        magFilter: float ? NearestFilter : LinearFilter,
        generateMipmaps: false,
      });
      wrapper.needsUpdate = true;
      this.wrappers.set(source, wrapper);
    }
    return wrapper;
  }

  private renderSettings(): RenderSettings {
    const { flame, smoke } = this.options();
    return {
      fireIntensity: flame.brightness,
      flameOpacity: flame.opacity,
      smokeDensity: smoke.density,
      scattering: smoke.scattering,
      shadowDensity: smoke.shadowDensity,
      temperature: flame.temperature,
      smokeColor: new Color(smoke.color).toArray() as Vec3,
      fireColor: new Color(flame.color).toArray() as Vec3,
      sootGlow: flame.sootGlow,
    };
  }

  private readSceneLighting(scene?: Scene): void {
    if (this.externalLighting) {
      const { dir, direct, ambient } = this.externalLighting;
      this.direction.set(dir[0], dir[1], dir[2]);
      if (this.direction.lengthSq() < 1e-12) this.direction.set(0, 1, 0);
      else this.direction.normalize();
      const brightest = Math.max(direct[0], direct[1], direct[2]);
      this.light.value.set(this.direction.x, this.direction.y, this.direction.z, brightest);
      if (brightest > 1e-6) {
        this.sceneLight.value.set(direct[0] / brightest, direct[1] / brightest, direct[2] / brightest, 0);
      } else {
        this.sceneLight.value.set(0, 0, 0, 0);
      }
      this.ambient.value.set(ambient[0], ambient[1], ambient[2], 0);
      return;
    }
    this.direction.set(0, 1, 0);
    this.sceneLight.value.set(0, 0, 0, 0);
    this.ambient.value.set(0, 0, 0, 0);
    let brightest = 0;
    scene?.traverseVisible((object) => {
      if ('isAmbientLight' in object) {
        const light = object as AmbientLight;
        this.ambient.value.x += light.color.r * light.intensity;
        this.ambient.value.y += light.color.g * light.intensity;
        this.ambient.value.z += light.color.b * light.intensity;
      }
      if ('isDirectionalLight' in object) {
        const light = object as DirectionalLight;
        if (light.intensity <= brightest) return;
        light.updateWorldMatrix(true, false);
        light.target.updateWorldMatrix(true, false);
        this.direction
          .setFromMatrixPosition(light.matrixWorld)
          .sub(new Vector3().setFromMatrixPosition(light.target.matrixWorld));
        if (this.direction.lengthSq() < 1e-12) this.direction.set(0, 1, 0);
        brightest = light.intensity;
        this.sceneLight.value.set(light.color.r, light.color.g, light.color.b, 0);
      }
    });
    this.light.value.set(this.direction.x, this.direction.y, this.direction.z, brightest);
  }

  private writeParameters(settings: RenderSettings): void {
    const simulation = this.simulation;
    this.values.set([
      simulation.voxelSize,
      simulation.brickShift,
      SHADOW_STEPS,
      settings.flameOpacity,
      settings.smokeDensity,
      settings.fireIntensity,
      settings.shadowDensity,
      settings.scattering,
      ...this.light.value.toArray(),
      ...settings.smokeColor,
      settings.sootGlow,
      ...settings.fireColor,
      settings.temperature,
    ]);
    this.uploads ??= new BufferUploads(simulation.device.queue);
    this.uploads.write(this.params, this.values);
  }

  /** Project the active brick AABB onto half-res pixel coordinates `[minX, minY, maxX, maxY]`. */
  private projectSliceRect(camera: Camera, halfW: number, halfH: number): [number, number, number, number] {
    if (!this.hasBoxes) return [0, 0, 0, 0];
    const [x0, y0, z0] = this.boxMin;
    const [x1, y1, z1] = this.boxMax;
    const cp = camera.position;
    // If camera is inside (or touching) the active bounding box, march the full half-res target.
    const margin = this.simulation.brickCells * this.simulation.voxelSize;
    if (
      cp.x >= x0 - margin && cp.x <= x1 + margin &&
      cp.y >= y0 - margin && cp.y <= y1 + margin &&
      cp.z >= z0 - margin && cp.z <= z1 + margin
    ) {
      return [0, 0, halfW, halfH];
    }
    _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (let i = 0; i < 8; i++) {
      _corner.set(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0, 1).applyMatrix4(_vp);
      if (_corner.w <= 0.05) return [0, 0, halfW, halfH];
      const invW = 1 / _corner.w;
      const u = _corner.x * invW * 0.5 + 0.5;
      const v = -_corner.y * invW * 0.5 + 0.5;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const pad = 4;
    const rx = Math.max(0, Math.floor(minU * halfW) - pad);
    const ry = Math.max(0, Math.floor(minV * halfH) - pad);
    const rmx = Math.min(halfW, Math.ceil(maxU * halfW) + pad);
    const rmy = Math.min(halfH, Math.ceil(maxV * halfH) + pad);
    if (rmx <= rx || rmy <= ry) return [0, 0, 0, 0];
    return [rx, ry, rmx, rmy];
  }

  update(): void {
    if (this.disposed || !this.lighting || !this.slicer) return;
    this.slicer.beginFrame(this.owner.info.frame, this.options().rendering.halfResolution || this.wantHalfRes);
    this.fit();
  }

  /** Nothing has burned for a while: give back the slices. */
  trim(): void {
    if (!this.disposed && !this.visible) this.slicer?.trim();
  }

  get sliceBytes(): number {
    return this.slicer?.targetBytes ?? 0;
  }

  get memoryBytes(): number {
    const textureBytes = (t: GPUTexture) => t.width * t.height * t.depthOrArrayLayers * 8;
    return (
      this.params.size +
      textureBytes(this.blackbody) +
      textureBytes(this.emptySlices) +
      (this.lighting?.memoryBytes ?? 0) +
      (this.slicer?.memoryBytes ?? 0)
    );
  }

  private prepare(camera?: Camera, scene?: Scene): void {
    const simulation = this.simulation;
    const settings = this.renderSettings();
    const { filter, raySteps, halfResolution, lightingDivisor } = this.options().rendering;
    this.fit();
    // Job 95: smooth proximity LOD when the camera enters the smoke plume (keeps cost <= ~3 ms without a visible pop).
    let inSmoke = 0;
    if (camera && this.hasBoxes) {
      const cp = camera.position;
      const outX = Math.max(this.boxMin[0] - cp.x, cp.x - this.boxMax[0], 0);
      const outY = Math.max(this.boxMin[1] - cp.y, cp.y - this.boxMax[1], 0);
      const outZ = Math.max(this.boxMin[2] - cp.z, cp.z - this.boxMax[2], 0);
      const outDist = Math.hypot(outX, outY, outZ);
      const pLin = Math.max(0, Math.min(1, 1 - (outDist - 0.5) / 5.5));
      inSmoke = pLin * pLin * (3 - 2 * pLin);
    }
    const effectiveSteps = Math.max(6, Math.round(raySteps + (6 - raySteps) * inSmoke));
    const effectiveHalfRes = halfResolution || inSmoke > 0.05;
    this.wantHalfRes = effectiveHalfRes;
    const effectiveFilter = inSmoke > 0.35 ? 0 : ['trilinear', 'quadratic', 'cubic'].indexOf(filter);
    this.slicer.beginFrame(this.owner.info.frame, effectiveHalfRes);
    this.reconstructionFilter.value = effectiveFilter;
    this.readSceneLighting(scene);
    this.writeParameters(settings);
    const encoder = simulation.device.createCommandEncoder({ label: 'Prepare volume lighting' });
    const sceneKey = [
      this.light.value.x,
      this.light.value.y,
      this.light.value.z,
      Number(this.light.value.w > 0),
    ].join(',');
    if (this.lighting.encode(encoder, simulation, settings, sceneKey, lightingDivisor))
      simulation.device.queue.submit([encoder.finish()]);
    const lighting = this.lighting;
    const useRenderFields = this.debugField === 'beauty' || this.debugField === 'density';
    this.field.value = this.wrap(
      useRenderFields ? lighting.fields : simulation.field,
    ) as unknown as Data3DTexture;
    this.smokeField.value = this.wrap(
      useRenderFields ? lighting.smoke : simulation.smoke,
    ) as unknown as Data3DTexture;
    this.smokeDivisor.value = simulation.smokeDivisor;
    this.velocityDivisor.value = simulation.velocityDivisor;
    this.pages.value = this.wrap(lighting.pages);
    this.boxes.value = this.wrap(lighting.boxes);
    this.velocity.value = this.wrap(simulation.velocity) as unknown as Data3DTexture;
    const solverField =
      this.debugField === 'expansion' ? simulation.expansionRate : simulation.solverFieldTexture;
    this.solverField.value = this.wrap(solverField) as unknown as Data3DTexture;
    this.incident.value = this.wrap(lighting.light) as unknown as Data3DTexture;
    this.occupancy.value = this.wrap(lighting.occupancy) as unknown as Data3DTexture;
    const fogStart = this.grid.value.w;
    this.grid.value.set(simulation.voxelSize, simulation.brickShift, lighting.boxList.length, fogStart);
    this.optical.value.set(
      settings.smokeDensity,
      settings.fireIntensity,
      settings.shadowDensity,
      settings.scattering,
    );
    this.smoke.value.set(...settings.smokeColor, settings.flameOpacity);
    this.fire.value.set(...settings.fireColor, settings.temperature);
    this.sootGlow.value = settings.sootGlow;
    this.sampling.value.set(effectiveSteps, simulation.time);
    if (camera) {
      this.inverseVP.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
      this.owner.getDrawingBufferSize(this.viewport.value);
    }
    let slices = this.emptySlices;
    this.lastSliceRectFraction = 0;
    const target = this.owner.getRenderTarget();
    const size = target ? this.tmpTarget.set(target.width, target.height) : this.viewport.value;
    if (effectiveHalfRes && camera && this.hasBoxes && size.x >= 64 && size.y >= 64) {
      const less = Math.min(1, Math.sqrt(MOST_SLICED_PIXELS / (size.x * size.y)));
      const width = Math.floor(size.x * less);
      const height = Math.floor(size.y * less);
      const halfW = Math.max(1, Math.ceil(width / 2));
      const halfH = Math.max(1, Math.ceil(height / 2));
      const rect = this.projectSliceRect(camera, halfW, halfH);
      if (rect[2] > rect[0] && rect[3] > rect[1]) {
        this.lastSliceRectFraction = ((rect[2] - rect[0]) * (rect[3] - rect[1])) / (halfW * halfH);
        const p = this.sliceParams;
        p.set(this.inverseVP.value.elements, 0);
        for (const [offset, value] of [
          [16, this.optical.value],
          [20, this.light.value],
          [24, this.smoke.value],
          [28, this.fire.value],
          [32, this.grid.value],
          [36, this.sceneLight.value],
          [40, this.ambient.value],
        ] as const)
          p.set([value.x, value.y, value.z, value.w], offset);
        p.set([effectiveSteps, simulation.time, this.reconstructionFilter.value, settings.sootGlow], 44);
        p.set(rect, 48);
        p.set([halfW, halfH, this.velocityDivisor.value, 0], 52);
        this.sliceBounds.value.set(
          (rect[0] + 0.5) / halfW,
          (rect[1] + 0.5) / halfH,
          (rect[2] - 0.5) / halfW,
          (rect[3] - 0.5) / halfH,
        );
        slices = this.slicer.march({
          frame: this.owner.info.frame,
          width,
          height,
          params: p,
          fields: lighting.fields,
          smokeField: lighting.smoke,
          velocityField: simulation.velocity,
          pages: lighting.pages,
          boxes: lighting.boxes,
          lighting: lighting.light,
          occupancy: lighting.occupancy,
          lut: this.blackbody,
          rect,
        });
        this.sliceArea.value.set(
          halfW / slices.width,
          halfH / slices.height,
          -rect[0] / slices.width,
          -rect[1] / slices.height,
        );
      }
    }
    this.halfResolution.value = Number(slices !== this.emptySlices);
    this.slices.value = this.wrap(slices) as unknown as Data3DTexture;
    const live = new Set([
      simulation.field,
      simulation.smoke,
      ...(this.previousSmoke ? [this.previousSmoke] : []),
      ...(this.previousField ? [this.previousField] : []),
      simulation.velocity,
      solverField,
      this.blackbody,
      lighting.pages,
      lighting.boxes,
      lighting.light,
      lighting.fields,
      lighting.smoke,
      lighting.occupancy,
      this.emptySlices,
      ...this.slicer.textures(),
    ]);
    for (const [gpu, wrapper] of this.wrappers)
      if (!live.has(gpu)) {
        wrapper.dispose();
        this.wrappers.delete(gpu);
      }
    this.previousField = simulation.field;
    this.previousSmoke = simulation.smoke;
  }

  /** Pre-bind dummy textures for a LateLayer prewarm draw when no bricks are allocated yet. */
  ensurePrewarmBindings(camera: Camera): void {
    if (this.disposed) return;
    this.prepare(camera);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.depth?.dispose();
    for (const wrapper of this.wrappers.values()) wrapper.dispose();
    this.wrappers.clear();
    this.lighting?.dispose();
    this.slicer?.dispose();
    this.blackbody.destroy();
    this.emptySlices.destroy();
    this.params.destroy();
  }
}
