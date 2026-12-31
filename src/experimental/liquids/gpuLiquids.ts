/**
 * Fresnel Engine — WebGPU MLS-MPM Liquids Engine (`src/experimental/liquids/gpuLiquids.ts`).
 *
 * Self-contained core-WebGPU solver + bilateral screen-space fluid surface renderer +
 * overhead caustics/shadow map + dynamic floating objects + async timestamp profiling +
 * device-lost recovery + zero per-frame allocations + zero shader recompiles on material switch.
 */
import { buildFloatersVertices, buildGlassWallsMesh, buildSpoutMesh, buildStaticStudioMesh } from './geometry';
import {
  BASIN_DIMS,
  FLOATER_SPECS,
  LIQUID_MATERIALS,
  LIQUID_TIER_BUDGETS,
  type FloaterBody,
  type FloaterKind,
  type LiquidMaterialId,
  type LiquidStats,
  type LiquidTier,
  type LiquidTierBudget,
} from './types';
import { MAX_FLOATERS, MLS_MPM_WGSL, SIM_PARAMS_FLOATS } from './wgslSolver';
import { RENDER_WGSL } from './wgslRender';
import { WATER_MESH_WGSL } from './waterMesh';

function mat4Perspective(fovy: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovy * 0.5);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f; m[10] = far * nf; m[11] = -1; m[14] = far * near * nf;
  return m;
}
function mat4LookAt(eye: [number, number, number], target: [number, number, number], up: [number, number, number]): Float32Array {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  let xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx; m[1] = yx; m[2] = zx; m[4] = xy; m[5] = yy; m[6] = zy; m[8] = xz; m[9] = yz; m[10] = zz;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}
function mat4Mul(a: Float32Array, b: Float32Array, out: Float32Array): Float32Array {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}
function mat4InvPerspective(p: Float32Array, out: Float32Array): Float32Array {
  out.fill(0);
  out[0] = 1 / p[0];
  out[5] = 1 / p[5];
  out[11] = 1 / p[14];
  out[14] = -1;
  out[15] = p[10] / p[14];
  return out;
}
function hash01(i: number): number {
  let x = (Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 0);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export class WebGpuLiquids {
  readonly tier: LiquidTier;
  readonly budget: LiquidTierBudget;
  private canvas: HTMLCanvasElement;
  private device!: GPUDevice;
  private ctx!: GPUCanvasContext;
  private format!: GPUTextureFormat;
  private canTimestamp = false;
  private lostHandler: ((lost: boolean) => void) | null = null;

  // Persistent GPU buffers (ZERO allocations per frame!)
  private simParamBuf!: GPUBuffer;
  private frameUniformBuf!: GPUBuffer;
  private blurUniformBufH!: GPUBuffer;
  private blurUniformBufV!: GPUBuffer;
  private posBuf!: GPUBuffer;
  private velBuf!: GPUBuffer;
  private cfBuf!: GPUBuffer;
  private gridBuf!: GPUBuffer;
  private floaterBuf!: GPUBuffer;
  private floaterForceBuf!: GPUBuffer;
  private forceZeroBuf!: GPUBuffer;
  private forceStage: GPUBuffer[] = [];
  private forceMapBusy = [false, false];
  private staticVbo!: GPUBuffer;
  private staticCount = 0;
  private spoutFunnelVbo!: GPUBuffer;
  private spoutFunnelCount = 0;
  private spoutPourVbo!: GPUBuffer;
  private spoutPourCount = 0;
  private floaterVbo!: GPUBuffer;
  private floaterVertCount = 0;
  private readonly floaterScratch: number[] = [];
  private readonly floaterUpload = new Float32Array(260_000);
  private glassVbo!: GPUBuffer;
  private glassCount = 0;

  // Persistent GPU textures & bind groups
  private topTex!: GPUTexture;
  private sceneTex!: GPUTexture;
  private sceneDepthTex!: GPUTexture;
  private surfDepthA!: GPUTexture;
  private surfDepthB!: GPUTexture;
  private surfDepthHw!: GPUTexture;
  private thickTex!: GPUTexture;
  private linearSamp!: GPUSampler;
  private querySet: GPUQuerySet | null = null;
  private queryResolveBuf: GPUBuffer | null = null;
  private queryReadBuf: GPUBuffer | null = null;
  private queryReadBusy = false;

  // Pipelines (ALL compiled once at init -> 0 pipelines on material switch!)
  private pipeClear!: GPUComputePipeline;
  private pipeP2G!: GPUComputePipeline;
  private pipeGrid!: GPUComputePipeline;
  private pipeG2P!: GPUComputePipeline;
  private bgSim!: GPUBindGroup;

  private pipeTop!: GPURenderPipeline;
  private pipeOpaque!: GPURenderPipeline;
  private pipePartDepth!: GPURenderPipeline;
  private pipePartThick!: GPURenderPipeline;
  private pipeBilateral!: GPURenderPipeline;
  private pipeComposite!: GPURenderPipeline;
  private pipeGlass!: GPURenderPipeline;
  private pipeBgBlit!: GPURenderPipeline;

  // Hybrid MLS-MPM height-field water mesh & fine airborne spray (Job 106 Round 3)
  private waterHeightA!: GPUBuffer;
  private waterHeightB!: GPUBuffer;
  private waterFoamA!: GPUBuffer;
  private waterFoamB!: GPUBuffer;
  private pipeExtractH!: GPUComputePipeline;
  private pipeSmoothHH!: GPUComputePipeline;
  private pipeSmoothHV!: GPUComputePipeline;
  private pipeWaterMesh!: GPURenderPipeline;
  private pipeWaterSpray!: GPURenderPipeline;
  private bgExtractH!: GPUBindGroup;
  private bgSmoothHH!: GPUBindGroup;
  private bgSmoothHV!: GPUBindGroup;
  private bgWaterRender!: GPUBindGroup;
  private waterZeroBuf!: Float32Array;

  private bgTop!: GPUBindGroup;
  private bgOpaque!: GPUBindGroup;
  private bgPart!: GPUBindGroup;
  private bgBlurH!: GPUBindGroup;
  private bgBlurV!: GPUBindGroup;
  private bgComposite!: GPUBindGroup;
  private bgGlass!: GPUBindGroup;

  // CPU mirror state (zero allocations per frame)
  private readonly simData = new Float32Array(SIM_PARAMS_FLOATS);
  private readonly simU32 = new Uint32Array(this.simData.buffer);
  private readonly frameData = new Float32Array(96); // 4×mat4 (64) + 8×vec4 (32) = 96 floats = 384 B
  private readonly blurDataH = new Float32Array(96);
  private readonly blurDataV = new Float32Array(96);
  private readonly floaterData = new Float32Array(MAX_FLOATERS * 8);
  private readonly invProj = new Float32Array(16);
  private readonly vpMat = new Float32Array(16);

  materialId: LiquidMaterialId = 'water';
  tiltX = 0;
  tiltZ = 0;
  camYaw = 0.20;
  camPitch = 0.24;
  camDist = 2.48;
  stirActive = false;
  stirPos: [number, number, number] = [0, 0.28, 0];
  stirVel: [number, number, number] = [0, 0, 0];

  readonly floaters: FloaterBody[] = [];
  private readonly floaterForcesCache = Array.from({ length: MAX_FLOATERS }, () => [0, 0, 0, 0]);
  private nextFloaterId = 1;
  private pendingWave = false;
  private waterRestHeight = 0.38;
  private simTime = 0;
  private matElapsed = 0;
  private timeScale = 1;
  private width = 1280;
  private height = 720;
  private surfW = 960;
  private surfH = 540;
  private disposed = false;
  private pipelinesCreatedOnSwitch = 0;
  private gpuTimings = { simMs: 0, surfaceMs: 0, compositeMs: 0, totalMs: 0 };

  constructor(canvas: HTMLCanvasElement, tier: LiquidTier, onLost?: (lost: boolean) => void) {
    this.canvas = canvas;
    this.tier = tier;
    this.budget = LIQUID_TIER_BUDGETS[tier];
    this.lostHandler = onLost ?? null;
  }

  async init(): Promise<void> {
    if (!navigator.gpu) throw new Error('WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No WebGPU adapter');
    const requiredFeatures: GPUFeatureName[] = [];
    this.canTimestamp = adapter.features.has('timestamp-query');
    if (this.canTimestamp) requiredFeatures.push('timestamp-query');

    this.device = await adapter.requestDevice({ requiredFeatures });
    this.device.lost.then((info) => {
      if (this.disposed || info.reason === 'destroyed') return;
      this.lostHandler?.(true);
      this.recoverDevice();
    });

    this.ctx = this.canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.width = Math.max(2, this.canvas.width);
    this.height = Math.max(2, this.canvas.height);
    this.ctx.configure({ device: this.device, format: this.format, alphaMode: 'opaque' });

    this.buildResources();
    this.buildPipelines();
    this.rebuildSizeTargets();
    this.resetParticles('dam');
  }

  private async recoverDevice(): Promise<void> {
    try {
      this.destroyResources();
      await this.init();
      this.lostHandler?.(false);
    } catch {
      // Caller can display retry banner if adapter remains gone.
    }
  }

  private buildResources(): void {
    const dev = this.device;
    const { nx, ny, nz, gpuParticles } = this.budget;
    const cells = nx * ny * nz;
    const pBytes = gpuParticles * 16;

    const mkBuf = (size: number, usage: GPUBufferUsageFlags) => dev.createBuffer({ size, usage });
    this.simParamBuf = mkBuf(SIM_PARAMS_FLOATS * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.frameUniformBuf = mkBuf(96 * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.blurUniformBufH = mkBuf(96 * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.blurUniformBufV = mkBuf(96 * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);

    const stor = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    this.posBuf = mkBuf(pBytes, stor);
    this.velBuf = mkBuf(pBytes, stor);
    this.cfBuf = mkBuf(pBytes * 6, stor);
    this.gridBuf = mkBuf(cells * 16, stor);
    this.floaterBuf = mkBuf(MAX_FLOATERS * 32, stor);
    this.floaterForceBuf = mkBuf(MAX_FLOATERS * 16, stor | GPUBufferUsage.COPY_SRC);
    const hfBytes = nx * nz * 4;
    this.waterHeightA = mkBuf(hfBytes, stor | GPUBufferUsage.COPY_SRC);
    this.waterHeightB = mkBuf(hfBytes, stor);
    this.waterFoamA = mkBuf(hfBytes, stor);
    this.waterFoamB = mkBuf(hfBytes, stor);
    this.waterZeroBuf = new Float32Array(nx * nz);
    this.forceZeroBuf = mkBuf(MAX_FLOATERS * 16, GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    this.forceStage = [
      mkBuf(MAX_FLOATERS * 16, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST),
      mkBuf(MAX_FLOATERS * 16, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST),
    ];

    const stMesh = buildStaticStudioMesh();
    this.staticCount = stMesh.vertexCount;
    this.staticVbo = mkBuf(stMesh.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
    dev.queue.writeBuffer(this.staticVbo, 0, stMesh.vertices);

    const fnMesh = buildSpoutMesh('funnel');
    this.spoutFunnelCount = fnMesh.vertexCount;
    this.spoutFunnelVbo = mkBuf(fnMesh.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
    dev.queue.writeBuffer(this.spoutFunnelVbo, 0, fnMesh.vertices);

    const spMesh = buildSpoutMesh('spout');
    this.spoutPourCount = spMesh.vertexCount;
    this.spoutPourVbo = mkBuf(spMesh.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
    dev.queue.writeBuffer(this.spoutPourVbo, 0, spMesh.vertices);

    this.floaterVbo = mkBuf(this.floaterUpload.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);

    const glMesh = buildGlassWallsMesh();
    this.glassCount = glMesh.vertexCount;
    this.glassVbo = mkBuf(glMesh.vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST);
    dev.queue.writeBuffer(this.glassVbo, 0, glMesh.vertices);

    this.topTex = dev.createTexture({
      size: [256, 256],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.linearSamp = dev.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

    if (this.canTimestamp) {
      this.querySet = dev.createQuerySet({ type: 'timestamp', count: 6 });
      this.queryResolveBuf = mkBuf(6 * 8, GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC);
      this.queryReadBuf = mkBuf(6 * 8, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    }
  }

  private buildPipelines(): void {
    const dev = this.device;
    const simMod = dev.createShaderModule({ code: MLS_MPM_WGSL });
    const simBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const simPl = dev.createPipelineLayout({ bindGroupLayouts: [simBgl] });
    this.pipeClear = dev.createComputePipeline({ layout: simPl, compute: { module: simMod, entryPoint: 'clearGrid' } });
    this.pipeP2G = dev.createComputePipeline({ layout: simPl, compute: { module: simMod, entryPoint: 'p2g' } });
    this.pipeGrid = dev.createComputePipeline({ layout: simPl, compute: { module: simMod, entryPoint: 'gridUpdate' } });
    this.pipeG2P = dev.createComputePipeline({ layout: simPl, compute: { module: simMod, entryPoint: 'g2p' } });

    this.bgSim = dev.createBindGroup({
      layout: simBgl,
      entries: [
        { binding: 0, resource: { buffer: this.simParamBuf } },
        { binding: 1, resource: { buffer: this.posBuf } },
        { binding: 2, resource: { buffer: this.velBuf } },
        { binding: 3, resource: { buffer: this.cfBuf } },
        { binding: 4, resource: { buffer: this.gridBuf } },
        { binding: 5, resource: { buffer: this.floaterBuf } },
        { binding: 6, resource: { buffer: this.floaterForceBuf } },
      ],
    });

    const renMod = dev.createShaderModule({ code: RENDER_WGSL });
    const commonBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    });
    const commonPl = dev.createPipelineLayout({ bindGroupLayouts: [commonBgl] });
    const addBlend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    };

    // Dedicated 2-binding layout for top-down pass so `topTex` is NEVER bound as both render target & sampled texture!
    const topBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    this.pipeTop = dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [topBgl] }),
      vertex: { module: renMod, entryPoint: 'topVert' },
      fragment: { module: renMod, entryPoint: 'topFrag', targets: [{ format: 'rgba16float', blend: addBlend }] },
      primitive: { topology: 'triangle-list' },
    });
    this.bgTop = dev.createBindGroup({
      layout: topBgl,
      entries: [
        { binding: 0, resource: { buffer: this.frameUniformBuf } },
        { binding: 1, resource: { buffer: this.posBuf } },
      ],
    });

    this.pipeOpaque = dev.createRenderPipeline({
      layout: commonPl,
      vertex: {
        module: renMod,
        entryPoint: 'opaqueVert',
        buffers: [{
          arrayStride: 48,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x3' },
            { shaderLocation: 2, offset: 24, format: 'float32x3' },
            { shaderLocation: 3, offset: 36, format: 'float32x3' },
          ],
        }],
      },
      fragment: { module: renMod, entryPoint: 'opaqueFrag', targets: [{ format: 'rgba16float' }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
    });

    this.pipePartDepth = dev.createRenderPipeline({
      layout: commonPl,
      vertex: { module: renMod, entryPoint: 'partVert' },
      fragment: { module: renMod, entryPoint: 'partDepthFrag', targets: [{ format: 'r32float' }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
      primitive: { topology: 'triangle-list' },
    });

    this.pipePartThick = dev.createRenderPipeline({
      layout: commonPl,
      vertex: { module: renMod, entryPoint: 'partThickVert' },
      fragment: { module: renMod, entryPoint: 'partThickFrag', targets: [{ format: 'rgba16float', blend: addBlend }] },
      primitive: { topology: 'triangle-list' },
    });

    const blurBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    this.pipeBilateral = dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [blurBgl] }),
      vertex: { module: renMod, entryPoint: 'fsVert' },
      fragment: { module: renMod, entryPoint: 'bilateralFrag', targets: [{ format: 'r32float' }] },
      primitive: { topology: 'triangle-list' },
    });

    const compBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    });
    this.pipeComposite = dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [compBgl] }),
      vertex: { module: renMod, entryPoint: 'fsVert' },
      fragment: { module: renMod, entryPoint: 'compositeFrag', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
    });
    this.pipeBgBlit = dev.createRenderPipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [compBgl] }),
      vertex: { module: renMod, entryPoint: 'fsVert' },
      fragment: { module: renMod, entryPoint: 'bgBlitFrag', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
    });

    // ---- Hybrid MLS-MPM Height-Field Water Mesh + Fine Spray Pipelines (compiled once at init!) ----
    const wmMod = dev.createShaderModule({ code: WATER_MESH_WGSL });
    const extBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.pipeExtractH = dev.createComputePipeline({
      layout: dev.createPipelineLayout({ bindGroupLayouts: [extBgl] }),
      compute: { module: wmMod, entryPoint: 'extractHeight' },
    });
    this.bgExtractH = dev.createBindGroup({
      layout: extBgl,
      entries: [
        { binding: 0, resource: { buffer: this.simParamBuf } },
        { binding: 1, resource: { buffer: this.gridBuf } },
        { binding: 2, resource: { buffer: this.waterHeightA } },
        { binding: 3, resource: { buffer: this.waterFoamA } },
      ],
    });
    const smBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const smPl = dev.createPipelineLayout({ bindGroupLayouts: [smBgl] });
    this.pipeSmoothHH = dev.createComputePipeline({ layout: smPl, compute: { module: wmMod, entryPoint: 'smoothHeightH' } });
    this.pipeSmoothHV = dev.createComputePipeline({ layout: smPl, compute: { module: wmMod, entryPoint: 'smoothHeightV' } });
    this.bgSmoothHH = dev.createBindGroup({
      layout: smBgl,
      entries: [
        { binding: 0, resource: { buffer: this.simParamBuf } },
        { binding: 1, resource: { buffer: this.waterHeightA } },
        { binding: 2, resource: { buffer: this.waterHeightB } },
        { binding: 3, resource: { buffer: this.waterFoamA } },
        { binding: 4, resource: { buffer: this.waterFoamB } },
      ],
    });
    this.bgSmoothHV = dev.createBindGroup({
      layout: smBgl,
      entries: [
        { binding: 0, resource: { buffer: this.simParamBuf } },
        { binding: 1, resource: { buffer: this.waterHeightB } },
        { binding: 2, resource: { buffer: this.waterHeightA } },
        { binding: 3, resource: { buffer: this.waterFoamB } },
        { binding: 4, resource: { buffer: this.waterFoamA } },
      ],
    });
    const wrBgl = dev.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 5, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    const wrPl = dev.createPipelineLayout({ bindGroupLayouts: [wrBgl] });
    const alphaBlend: GPUBlendState = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    this.pipeWaterMesh = dev.createRenderPipeline({
      layout: wrPl,
      vertex: { module: wmMod, entryPoint: 'waterMeshVert' },
      fragment: { module: wmMod, entryPoint: 'waterMeshFrag', targets: [{ format: this.format, blend: alphaBlend }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
    });
    this.pipeWaterSpray = dev.createRenderPipeline({
      layout: wrPl,
      vertex: { module: wmMod, entryPoint: 'sprayVert' },
      fragment: { module: wmMod, entryPoint: 'sprayFrag', targets: [{ format: this.format, blend: alphaBlend }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less' },
      primitive: { topology: 'triangle-list' },
    });

    this.pipeGlass = dev.createRenderPipeline({
      layout: commonPl,
      vertex: {
        module: renMod,
        entryPoint: 'glassVert',
        buffers: [{
          arrayStride: 24,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x3' },
          ],
        }],
      },
      fragment: {
        module: renMod,
        entryPoint: 'glassFrag',
        targets: [{
          format: this.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less' },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    });

    const mkCommonBg = () => dev.createBindGroup({
      layout: commonBgl,
      entries: [
        { binding: 0, resource: { buffer: this.frameUniformBuf } },
        { binding: 1, resource: { buffer: this.posBuf } },
        { binding: 2, resource: this.topTex.createView() },
        { binding: 3, resource: this.linearSamp },
      ],
    });
    this.bgOpaque = mkCommonBg();
    this.bgPart = mkCommonBg();
    this.bgGlass = mkCommonBg();
  }

  private rebuildSizeTargets(): void {
    this.sceneTex?.destroy();
    this.sceneDepthTex?.destroy();
    this.surfDepthA?.destroy();
    this.surfDepthB?.destroy();
    this.surfDepthHw?.destroy();
    this.thickTex?.destroy();

    const w = Math.max(2, this.width);
    const h = Math.max(2, this.height);
    this.surfW = Math.max(2, Math.round(w * this.budget.surfaceScale));
    this.surfH = Math.max(2, Math.round(h * this.budget.surfaceScale));

    const dev = this.device;
    const rt = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    this.sceneTex = dev.createTexture({ size: [w, h], format: 'rgba16float', usage: rt });
    this.sceneDepthTex = dev.createTexture({ size: [w, h], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.surfDepthHw = dev.createTexture({ size: [this.surfW, this.surfH], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.surfDepthA = dev.createTexture({ size: [this.surfW, this.surfH], format: 'r32float', usage: rt });
    this.surfDepthB = dev.createTexture({ size: [this.surfW, this.surfH], format: 'r32float', usage: rt });
    this.thickTex = dev.createTexture({ size: [this.surfW, this.surfH], format: 'rgba16float', usage: rt });

    this.bgBlurH = dev.createBindGroup({
      layout: this.pipeBilateral.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.blurUniformBufH } },
        { binding: 1, resource: this.surfDepthA.createView() },
      ],
    });
    this.bgBlurV = dev.createBindGroup({
      layout: this.pipeBilateral.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.blurUniformBufV } },
        { binding: 1, resource: this.surfDepthB.createView() },
      ],
    });
    this.bgComposite = dev.createBindGroup({
      layout: this.pipeComposite.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.frameUniformBuf } },
        { binding: 1, resource: this.surfDepthA.createView() },
        { binding: 2, resource: this.thickTex.createView() },
        { binding: 3, resource: this.sceneTex.createView() },
        { binding: 4, resource: this.linearSamp },
      ],
    });
    this.bgWaterRender = dev.createBindGroup({
      layout: this.pipeWaterMesh.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.frameUniformBuf } },
        { binding: 1, resource: { buffer: this.waterHeightA } },
        { binding: 2, resource: { buffer: this.waterFoamA } },
        { binding: 3, resource: this.sceneTex.createView() },
        { binding: 4, resource: this.linearSamp },
        { binding: 5, resource: { buffer: this.posBuf } },
      ],
    });
  }

  resize(w: number, h: number): void {
    const nw = Math.max(2, Math.round(w));
    const nh = Math.max(2, Math.round(h));
    if (nw === this.width && nh === this.height) return;
    this.width = nw;
    this.height = nh;
    this.canvas.width = nw;
    this.canvas.height = nh;
    if (!this.disposed && this.device) this.rebuildSizeTargets();
  }

  setMaterial(id: LiquidMaterialId, reset = true): void {
    this.materialId = id;
    if (reset) {
      const shape = id === 'sand' ? 'cone' : id === 'snow' ? 'block' : id === 'honey' ? 'pour' : id === 'slime' ? 'blob' : 'dam';
      this.resetParticles(shape);
    }
  }

  resetParticles(shape: 'dam' | 'still' | 'cone' | 'block' | 'pour' | 'blob' = 'dam'): void {
    const n = this.budget.gpuParticles;
    const dx = (BASIN_DIMS.halfW * 2) / this.budget.nx;
    const pad = dx * 1.6;
    const minX = -BASIN_DIMS.halfW + pad, maxX = BASIN_DIMS.halfW - pad;
    const minY = pad, maxY = BASIN_DIMS.height - pad;
    const minZ = -BASIN_DIMS.halfD + pad, maxZ = BASIN_DIMS.halfD - pad;
    const spanX = maxX - minX, spanZ = maxZ - minZ;

    const pos = new Float32Array(n * 4);
    const vel = new Float32Array(n * 4);
    const cf = new Float32Array(n * 24);

    for (let i = 0; i < n; i++) {
      const r0 = hash01(i * 3 + 1), r1 = hash01(i * 3 + 2), r2 = hash01(i * 3 + 3);
      let x = 0, y = 0.2, z = 0, delay = 0;
      if (shape === 'still') {
        x = minX + r0 * spanX; y = minY + r1 * 0.14; z = minZ + r2 * spanZ;
      } else if (shape === 'cone') {
        // Sand pours steadily from overhead brass funnel into a crisp conical heap!
        const ang = r0 * Math.PI * 2;
        if (i < n * 0.14) {
          const rad = Math.sqrt(r1) * 0.24;
          x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = minY + r2 * 0.16 * (1 - rad / 0.26);
        } else {
          const rad = Math.sqrt(r1) * 0.022;
          x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = 0.87 + r2 * 0.04;
          delay = ((i - n * 0.14) / (n * 0.86)) * 7.8;
        }
      } else if (shape === 'pour') {
        // Honey pours in a thick coiling ribbon from the brass spout above!
        const ang = r0 * Math.PI * 2;
        if (i < n * 0.14) {
          const rad = Math.sqrt(r1) * 0.22;
          x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = minY + r2 * 0.05;
        } else {
          const rad = Math.sqrt(r1) * 0.040;
          x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = 0.86 + r2 * 0.04;
          delay = ((i - n * 0.14) / (n * 0.86)) * 7.8;
        }
      } else if (shape === 'blob') {
        // Slime sits as a glossy dome ready to squash and wobble when the ball strikes!
        const th = r0 * Math.PI * 2;
        const phi = Math.acos(1 - 2 * r1);
        const rad = Math.cbrt(r2) * 0.34;
        x = Math.sin(phi) * Math.cos(th) * rad * 1.15;
        y = Math.max(minY, 0.24 + Math.cos(phi) * rad * 0.72);
        z = Math.sin(phi) * Math.sin(th) * rad * 0.95;
      } else if (shape === 'block') {
        // Compact packed snowball drops from above and fractures cleanly on impact!
        const th = r0 * Math.PI * 2;
        const phi = Math.acos(1 - 2 * r1);
        const rad = Math.cbrt(r2) * 0.27;
        x = Math.sin(phi) * Math.cos(th) * rad;
        y = Math.min(maxY, 0.60 + Math.cos(phi) * rad);
        z = Math.sin(phi) * Math.sin(th) * rad;
      } else if (i < n * 0.72) {
        // Punchy opening wall of water (44% wide, tall 0.90 m crest) surges right onto the far glass pane!
        x = minX + r0 * spanX * 0.44; y = minY + r1 * 0.88; z = minZ + r2 * spanZ;
      } else {
        // Deeper floor pool so settled tank holds ~1/3 height (~0.30-0.33 m) crystal aqua water!
        x = minX + r0 * spanX; y = minY + r1 * 0.24; z = minZ + r2 * spanZ;
      }
      const o = i * 4;
      const cBase = i * 24;
      pos[o] = Math.min(maxX, Math.max(minX, x));
      pos[o + 1] = Math.min(maxY, Math.max(minY, y));
      pos[o + 2] = Math.min(maxZ, Math.max(minZ, z));
      if (shape === 'dam' && i < n * 0.72) {
        vel[o] = 0.58 * (0.4 + 0.6 * (y / maxY));
      }
      vel[o + 3] = 1.0;       // J = 1
      cf[cBase + 3] = 1.0;    // c0.w = Jp = 1
      cf[cBase + 7] = r0;     // c1.w = seed
      cf[cBase + 11] = delay; // c2.w = nozzle release delay (s)
      cf[cBase + 12] = 1.0;   // f0.x = 1
      cf[cBase + 17] = 1.0;   // f1.y = 1
      cf[cBase + 22] = 1.0;   // f2.z = 1
    }

    const q = this.device.queue;
    q.writeBuffer(this.posBuf, 0, pos);
    q.writeBuffer(this.velBuf, 0, vel);
    q.writeBuffer(this.cfBuf, 0, cf);
    q.writeBuffer(this.waterHeightA, 0, this.waterZeroBuf);
    q.writeBuffer(this.waterFoamA, 0, this.waterZeroBuf);
    this.waterRestHeight = shape === 'still' ? 0.14 : 0.38;
    this.matElapsed = 0;
    this.floaters.length = 0;
    for (const c of this.floaterForcesCache) c.fill(0);
  }

  dropFloater(kind: FloaterKind, x = 0.24, y = 0.88, z = 0): void {
    if (this.floaters.length >= MAX_FLOATERS) this.floaters.shift();
    const spec = FLOATER_SPECS[kind];
    this.floaters.push({
      id: this.nextFloaterId++,
      kind,
      x: Math.max(-BASIN_DIMS.halfW + spec.radius + 0.06, Math.min(BASIN_DIMS.halfW - spec.radius - 0.06, x)),
      y: Math.max(spec.radius + 0.08, Math.min(BASIN_DIMS.height + 0.16, y)),
      z: Math.max(-BASIN_DIMS.halfD + spec.radius + 0.06, Math.min(BASIN_DIMS.halfD - spec.radius - 0.06, z)),
      vx: 0, vy: -0.75, vz: 0,
      rx: 0, ry: hash01(this.nextFloaterId * 19) * Math.PI * 2, rz: 0,
      vrx: 0, vry: 0, vrz: 0,
      radius: spec.radius,
      density: spec.density,
      mass: spec.mass,
      color: [spec.color[0], spec.color[1], spec.color[2]],
    });
  }

  addWave(): void {
    this.pendingWave = true;
  }

  private pollFloaterForces(): void {
    for (let i = 0; i < this.forceStage.length; i++) {
      if (this.forceMapBusy[i]) continue;
      const buf = this.forceStage[i];
      if (buf.mapState === 'mapped') {
        const arr = new Int32Array(buf.getMappedRange());
        for (let fi = 0; fi < this.floaters.length; fi++) {
          const fc = this.floaterForcesCache[fi];
          fc[0] = arr[fi * 4 + 0] / 256;
          fc[1] = arr[fi * 4 + 1] / 256;
          fc[2] = arr[fi * 4 + 2] / 256;
          fc[3] = Math.min(1, arr[fi * 4 + 3] / (64 * 18));
        }
        buf.unmap();
        break;
      }
    }
  }

  /** Step rigid floaters EVERY frame at true `9.81 m/s²` gravity + resolve sphere-sphere collisions (no overlap!). */
  private integrateFloaters(dt: number): void {
    const mat = LIQUID_MATERIALS[this.materialId];
    const gMag = 9.81;
    for (let fi = 0; fi < this.floaters.length; fi++) {
      const b = this.floaters[fi];
      const fc = this.floaterForcesCache[fi];
      const fx = fc[0], fy = fc[1], fz = fc[2], sub = fc[3];
      const buoy = sub * (mat.density / b.density) * gMag;
      b.vx += (Math.sin(this.tiltX) * gMag + fx * 0.14 / b.mass) * dt;
      b.vy += (-Math.cos(Math.max(Math.abs(this.tiltX), Math.abs(this.tiltZ))) * gMag + buoy + fy * 0.14 / b.mass) * dt;
      b.vz += (Math.sin(this.tiltZ) * gMag + fz * 0.14 / b.mass) * dt;
      const drag = Math.exp(-dt * (0.28 + sub * (2.6 + mat.viscosity * 6)));
      b.vx *= drag; b.vy *= drag; b.vz *= drag;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.vrx += b.vz * dt * 1.6; b.vrz -= b.vx * dt * 1.6;
      b.vrx *= drag; b.vrz *= drag;
      b.rx = Math.max(-0.45, Math.min(0.45, b.rx * 0.96 + b.vrx * dt));
      b.rz = Math.max(-0.45, Math.min(0.45, b.rz * 0.96 + b.vrz * dt));
    }
    // Pairwise floater collision resolution (3 passes -> zero ball/duck/crate interpenetration!)
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < this.floaters.length; i++) {
        const a = this.floaters[i];
        for (let j = i + 1; j < this.floaters.length; j++) {
          const b = this.floaters[j];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz) || 0.0001;
          const minD = a.radius + b.radius + 0.015;
          if (dist < minD) {
            const nx = dx / dist, ny = dy / dist, nz = dz / dist;
            const overlap = minD - dist;
            const invA = 1 / a.mass, invB = 1 / b.mass;
            const invSum = invA + invB;
            a.x -= nx * overlap * (invA / invSum); a.y -= ny * overlap * (invA / invSum); a.z -= nz * overlap * (invA / invSum);
            b.x += nx * overlap * (invB / invSum); b.y += ny * overlap * (invB / invSum); b.z += nz * overlap * (invB / invSum);
            const rvx = b.vx - a.vx, rvy = b.vy - a.vy, rvz = b.vz - a.vz;
            const vn = rvx * nx + rvy * ny + rvz * nz;
            if (vn < 0) {
              const imp = -(1.38 * vn) / invSum;
              a.vx -= imp * nx * invA; a.vy -= imp * ny * invA; a.vz -= imp * nz * invA;
              b.vx += imp * nx * invB; b.vy += imp * ny * invB; b.vz += imp * nz * invB;
            }
          }
        }
      }
      for (const b of this.floaters) {
        const r = b.radius;
        if (b.x < -BASIN_DIMS.halfW + r) { b.x = -BASIN_DIMS.halfW + r; b.vx = Math.abs(b.vx) * 0.35; }
        if (b.x > BASIN_DIMS.halfW - r) { b.x = BASIN_DIMS.halfW - r; b.vx = -Math.abs(b.vx) * 0.35; }
        if (b.y < r) { b.y = r; b.vy = Math.abs(b.vy) * 0.28; b.vx *= 0.85; b.vz *= 0.85; }
        if (b.y > BASIN_DIMS.height + 0.38) { b.y = BASIN_DIMS.height + 0.38; b.vy = -Math.abs(b.vy) * 0.2; }
        if (b.z < -BASIN_DIMS.halfD + r) { b.z = -BASIN_DIMS.halfD + r; b.vz = Math.abs(b.vz) * 0.35; }
        if (b.z > BASIN_DIMS.halfD - r) { b.z = BASIN_DIMS.halfD - r; b.vz = -Math.abs(b.vz) * 0.35; }
      }
    }
  }

  private pollTimestamps(): void {
    if (!this.queryReadBuf || this.queryReadBusy || this.queryReadBuf.mapState !== 'unmapped') return;
    this.queryReadBusy = true;
    this.queryReadBuf.mapAsync(GPUMapMode.READ).then(() => {
      if (this.disposed || !this.queryReadBuf) return;
      const t = new BigInt64Array(this.queryReadBuf.getMappedRange());
      const ns = (a: number, b: number) => Math.max(0, Number(t[b] - t[a]) / 1e6);
      this.gpuTimings.simMs = +(ns(0, 1)).toFixed(2);
      this.gpuTimings.surfaceMs = +(ns(2, 3)).toFixed(2);
      this.gpuTimings.compositeMs = +(ns(4, 5)).toFixed(2);
      this.gpuTimings.totalMs = +(ns(0, 5)).toFixed(2);
      this.queryReadBuf.unmap();
      this.queryReadBusy = false;
    }).catch(() => { this.queryReadBusy = false; });
  }

  stepAndRender(rawDt: number): void {
    if (this.disposed || !this.device) return;
    this.pollFloaterForces();

    // Fixed-timestep safety: if a frame stalls, slow the liquid smoothly — never explode!
    const clampedDt = Math.min(0.033, Math.max(0.001, rawDt));
    this.timeScale = rawDt > 0.033 ? Math.max(0.25, 0.033 / rawDt) : 1.0;
    this.simTime += clampedDt;
    this.matElapsed += clampedDt;
    this.integrateFloaters(clampedDt);
    const subDt = 0.0054;
    const { nx, ny, nz, gpuParticles, substeps } = this.budget;
    const topStride = gpuParticles >= 120_000 ? 12 : gpuParticles >= 40_000 ? 6 : 2;
    const thickStride = gpuParticles >= 120_000 ? 8 : gpuParticles >= 40_000 ? 4 : 2;
    const densityNorm = 65536 / gpuParticles;
    const dx = (BASIN_DIMS.halfW * 2) / nx;
    const mat = LIQUID_MATERIALS[this.materialId];

    // Pack SimParams (48 floats)
    const sd = this.simData, su = this.simU32;
    su[0] = nx; su[1] = ny; su[2] = nz; su[3] = gpuParticles;
    sd[4] = BASIN_DIMS.halfW; sd[5] = BASIN_DIMS.height; sd[6] = BASIN_DIMS.halfD; sd[7] = dx;
    sd[8] = subDt; sd[9] = mat.kind; sd[10] = mat.stiffness; sd[11] = mat.gamma;
    sd[12] = mat.mu; sd[13] = mat.viscosity; sd[14] = mat.cohesion; sd[15] = mat.wallFriction;
    sd[16] = mat.thetaC; sd[17] = mat.thetaS; sd[18] = mat.frictionAngle; sd[19] = mat.foam;
    const gMag = 7.8;
    sd[20] = Math.sin(this.tiltX) * gMag;
    sd[21] = -Math.cos(Math.max(Math.abs(this.tiltX), Math.abs(this.tiltZ))) * gMag;
    sd[22] = Math.sin(this.tiltZ) * gMag;
    sd[23] = mat.kind === 0 ? 0.0255 : 0.022; // Slightly fuller rest volume for 1/3-basin crystal water!
    sd[24] = this.stirPos[0]; sd[25] = this.stirPos[1]; sd[26] = this.stirPos[2]; sd[27] = this.stirActive ? 1 : 0;
    sd[28] = this.stirVel[0]; sd[29] = this.stirVel[1]; sd[30] = this.stirVel[2]; sd[31] = 0.28;
    su[32] = this.floaters.length; su[33] = 0; su[34] = this.pendingWave ? 1 : 0; su[35] = 0;
    sd[36] = this.matElapsed;
    // Rest grid density `rho0 = particles / interiorWaterCells` for water volume preservation (Job 276).
    const waterCells = Math.max(1, (nx - 3) * (nz - 3) * (this.waterRestHeight / dx));
    sd[37] = gpuParticles / waterCells;
    sd[38] = this.waterRestHeight;
    this.pendingWave = false;
    this.device.queue.writeBuffer(this.simParamBuf, 0, sd);

    // Pack floating bodies
    this.floaterData.fill(0);
    for (let i = 0; i < this.floaters.length; i++) {
      const b = this.floaters[i], o = i * 8;
      this.floaterData[o] = b.x; this.floaterData[o + 1] = b.y; this.floaterData[o + 2] = b.z; this.floaterData[o + 3] = b.radius;
      this.floaterData[o + 4] = b.vx; this.floaterData[o + 5] = b.vy; this.floaterData[o + 6] = b.vz; this.floaterData[o + 7] = b.density;
    }
    this.device.queue.writeBuffer(this.floaterBuf, 0, this.floaterData);

    // Pack dynamic floater geometry (zero per-frame allocs)
    this.floaterVertCount = buildFloatersVertices(this.floaters, this.floaterScratch);
    if (this.floaterVertCount > 0) {
      const nF = this.floaterScratch.length;
      for (let i = 0; i < nF; i++) this.floaterUpload[i] = this.floaterScratch[i];
      this.device.queue.writeBuffer(this.floaterVbo, 0, this.floaterUpload.subarray(0, nF));
    }

    // Camera & FrameU — entire glass basin fits ~2/3 of frame on desktop AND portrait phones!
    const aspect = this.width / this.height;
    const effDist = this.camDist * Math.max(1, 1.38 / Math.max(0.38, aspect));
    const target: [number, number, number] = [0, 0.38, 0];
    const ex = target[0] + Math.sin(this.camYaw) * Math.cos(this.camPitch) * effDist;
    const ey = target[1] + Math.sin(this.camPitch) * effDist;
    const ez = target[2] + Math.cos(this.camYaw) * Math.cos(this.camPitch) * effDist;
    const view = mat4LookAt([ex, ey, ez], target, [0, 1, 0]);
    const proj = mat4Perspective((40 * Math.PI) / 180, this.width / this.height, 0.1, 40);
    mat4Mul(proj, view, this.vpMat);
    mat4InvPerspective(proj, this.invProj);

    const fd = this.frameData;
    fd.set(this.vpMat, 0);
    fd.set(this.invProj, 16);
    fd.set(view, 32);
    fd.set(proj, 48);
    fd[64] = ex; fd[65] = ey; fd[66] = ez; fd[67] = this.simTime;
    const sl = Math.hypot(0.76, 0.50, 0.42);
    fd[68] = 0.76 / sl; fd[69] = 0.50 / sl; fd[70] = 0.42 / sl; fd[71] = dx * 0.78;
    fd[72] = mat.absorption[0]; fd[73] = mat.absorption[1]; fd[74] = mat.absorption[2]; fd[75] = mat.refract;
    fd[76] = mat.scatterColor[0]; fd[77] = mat.scatterColor[1]; fd[78] = mat.scatterColor[2]; fd[79] = mat.glow;
    fd[80] = mat.f0; fd[81] = mat.roughness; fd[82] = mat.grain; fd[83] = mat.foam;
    fd[84] = mat.kind; fd[85] = BASIN_DIMS.halfW; fd[86] = BASIN_DIMS.height; fd[87] = BASIN_DIMS.halfD;
    fd[88] = this.width; fd[89] = this.height; fd[90] = nx; fd[91] = nz;
    fd[92] = topStride; fd[93] = thickStride; fd[94] = densityNorm; fd[95] = 0;
    this.device.queue.writeBuffer(this.frameUniformBuf, 0, fd);

    this.blurDataH.set(fd);
    this.blurDataH[92] = 1; this.blurDataH[93] = 0; this.blurDataH[94] = Math.max(7, this.budget.smoothRadius + 2); this.blurDataH[95] = 0.22;
    this.device.queue.writeBuffer(this.blurUniformBufH, 0, this.blurDataH);

    this.blurDataV.set(fd);
    this.blurDataV[92] = 0; this.blurDataV[93] = 1; this.blurDataV[94] = Math.max(7, this.budget.smoothRadius + 2); this.blurDataV[95] = 0.22;
    this.device.queue.writeBuffer(this.blurUniformBufV, 0, this.blurDataV);

    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(this.forceZeroBuf, 0, this.floaterForceBuf, 0, MAX_FLOATERS * 16);

    const useTs = this.querySet && this.queryResolveBuf && this.queryReadBuf && !this.queryReadBusy;
    const cells = nx * ny * nz;
    const wgCells = Math.ceil(cells / 256);
    const wgParts = Math.ceil(gpuParticles / 128);

    // ---- 1. MLS-MPM Compute Substeps ----
    const cp = enc.beginComputePass(useTs ? { timestampWrites: { querySet: this.querySet!, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } } : undefined);
    for (let s = 0; s < substeps; s++) {
      cp.setBindGroup(0, this.bgSim);
      cp.setPipeline(this.pipeClear); cp.dispatchWorkgroups(wgCells);
      cp.setPipeline(this.pipeP2G);   cp.dispatchWorkgroups(wgParts);
      cp.setPipeline(this.pipeGrid);  cp.dispatchWorkgroups(wgCells);
      cp.setPipeline(this.pipeG2P);   cp.dispatchWorkgroups(wgParts);
    }
    cp.end();

    // Schedule non-blocking 1–2 frame-late floater force readback
    const stageIdx = this.forceMapBusy[0] ? (this.forceMapBusy[1] ? -1 : 1) : 0;
    if (stageIdx >= 0 && this.forceStage[stageIdx].mapState === 'unmapped') {
      enc.copyBufferToBuffer(this.floaterForceBuf, 0, this.forceStage[stageIdx], 0, MAX_FLOATERS * 16);
    }

    // ---- 2. Top-Down Shadow & Caustics Map ----
    const tp = enc.beginRenderPass({
      colorAttachments: [{ view: this.topTex.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
    });
    tp.setPipeline(this.pipeTop);
    tp.setBindGroup(0, this.bgTop);
    tp.draw(6, Math.floor(gpuParticles / topStride));
    tp.end();

    // ---- 3. Studio Scene Opaque + Hardware Depth ----
    const op = enc.beginRenderPass({
      colorAttachments: [{ view: this.sceneTex.createView(), clearValue: { r: 0.2, g: 0.16, b: 0.12, a: 100.0 }, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: this.sceneDepthTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    op.setPipeline(this.pipeOpaque);
    op.setBindGroup(0, this.bgOpaque);
    op.setVertexBuffer(0, this.staticVbo);
    op.draw(this.staticCount);
    if (this.materialId === 'sand') {
      op.setVertexBuffer(0, this.spoutFunnelVbo);
      op.draw(this.spoutFunnelCount);
    } else if (this.materialId === 'honey') {
      op.setVertexBuffer(0, this.spoutPourVbo);
      op.draw(this.spoutPourCount);
    }
    if (this.floaterVertCount > 0) {
      op.setVertexBuffer(0, this.floaterVbo);
      op.draw(this.floaterVertCount);
    }
    op.end();

    // ---- 4. Liquid Surface Rendering ----
    const outView = this.ctx.getCurrentTexture().createView();
    if (this.materialId === 'water') {
      // Hybrid MLS-MPM -> smoothed height-field mesh + 4 flush glass cross-sections + fine spray!
      const wgHf = Math.ceil((nx * nz) / 64);
      const hp = enc.beginComputePass(useTs ? { timestampWrites: { querySet: this.querySet!, beginningOfPassWriteIndex: 2, endOfPassWriteIndex: 3 } } : undefined);
      hp.setPipeline(this.pipeExtractH); hp.setBindGroup(0, this.bgExtractH); hp.dispatchWorkgroups(wgHf);
      for (let k = 0; k < 2; k++) {
        hp.setPipeline(this.pipeSmoothHH); hp.setBindGroup(0, this.bgSmoothHH); hp.dispatchWorkgroups(wgHf);
        hp.setPipeline(this.pipeSmoothHV); hp.setBindGroup(0, this.bgSmoothHV); hp.dispatchWorkgroups(wgHf);
      }
      hp.end();

      const bp = enc.beginRenderPass({
        colorAttachments: [{ view: outView, clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
        ...(useTs ? { timestampWrites: { querySet: this.querySet!, beginningOfPassWriteIndex: 4, endOfPassWriteIndex: 5 } } : {}),
      });
      bp.setPipeline(this.pipeBgBlit);
      bp.setBindGroup(0, this.bgComposite);
      bp.draw(3);
      bp.end();

      const gx = nx - 1, gz = nz - 1;
      const waterVertCount = gx * gz * 6 + (gx * 2 + gz * 2) * 6;
      const wp = enc.beginRenderPass({
        colorAttachments: [{ view: outView, loadOp: 'load', storeOp: 'store' }],
        depthStencilAttachment: { view: this.sceneDepthTex.createView(), depthLoadOp: 'load', depthStoreOp: 'store' },
      });
      wp.setPipeline(this.pipeWaterMesh);
      wp.setBindGroup(0, this.bgWaterRender);
      wp.draw(waterVertCount);
      wp.setPipeline(this.pipeWaterSpray);
      wp.setBindGroup(0, this.bgWaterRender);
      wp.draw(6, gpuParticles);
      wp.end();
    } else {
      // Honey, Slime, Snow, Sand keep the bilateral SSFR pipeline unchanged (0 compiles on switch!)
      const dp = enc.beginRenderPass({
        colorAttachments: [{ view: this.surfDepthA.createView(), clearValue: { r: 100, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: this.surfDepthHw.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
        ...(useTs ? { timestampWrites: { querySet: this.querySet!, beginningOfPassWriteIndex: 2, endOfPassWriteIndex: 3 } } : {}),
      });
      dp.setPipeline(this.pipePartDepth);
      dp.setBindGroup(0, this.bgPart);
      dp.draw(6, gpuParticles);
      dp.end();

      const thp = enc.beginRenderPass({
        colorAttachments: [{ view: this.thickTex.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
      });
      thp.setPipeline(this.pipePartThick);
      thp.setBindGroup(0, this.bgPart);
      thp.draw(6, Math.floor(gpuParticles / thickStride));
      thp.end();

      for (let k = 0; k < this.budget.smoothPasses; k++) {
        const ph = enc.beginRenderPass({
          colorAttachments: [{ view: this.surfDepthB.createView(), clearValue: { r: 100, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
        });
        ph.setPipeline(this.pipeBilateral); ph.setBindGroup(0, this.bgBlurH); ph.draw(3); ph.end();

        const pv = enc.beginRenderPass({
          colorAttachments: [{ view: this.surfDepthA.createView(), clearValue: { r: 100, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }],
        });
        pv.setPipeline(this.pipeBilateral); pv.setBindGroup(0, this.bgBlurV); pv.draw(3); pv.end();
      }

      const cpOut = enc.beginRenderPass({
        colorAttachments: [{ view: outView, clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
        ...(useTs ? { timestampWrites: { querySet: this.querySet!, beginningOfPassWriteIndex: 4, endOfPassWriteIndex: 5 } } : {}),
      });
      cpOut.setPipeline(this.pipeComposite);
      cpOut.setBindGroup(0, this.bgComposite);
      cpOut.draw(3);
      cpOut.end();
    }

    const gp = enc.beginRenderPass({
      colorAttachments: [{ view: outView, loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: { view: this.sceneDepthTex.createView(), depthLoadOp: 'load', depthStoreOp: 'store' },
    });
    gp.setPipeline(this.pipeGlass);
    gp.setBindGroup(0, this.bgGlass);
    gp.setVertexBuffer(0, this.glassVbo);
    gp.draw(this.glassCount);
    gp.end();

    if (useTs) {
      enc.resolveQuerySet(this.querySet!, 0, 6, this.queryResolveBuf!, 0);
      enc.copyBufferToBuffer(this.queryResolveBuf!, 0, this.queryReadBuf!, 0, 48);
    }

    this.device.queue.submit([enc.finish()]);

    if (stageIdx >= 0 && this.forceStage[stageIdx].mapState === 'unmapped') {
      this.forceMapBusy[stageIdx] = true;
      this.forceStage[stageIdx].mapAsync(GPUMapMode.READ).finally(() => { this.forceMapBusy[stageIdx] = false; });
    }
    if (useTs) this.pollTimestamps();
  }

  getStats(): LiquidStats {
    return {
      backend: 'webgpu',
      tier: this.tier,
      material: this.materialId,
      particles: this.budget.gpuParticles,
      grid: [this.budget.nx, this.budget.ny, this.budget.nz],
      substeps: this.budget.substeps,
      simMs: this.gpuTimings.simMs,
      surfaceMs: this.gpuTimings.surfaceMs,
      compositeMs: this.gpuTimings.compositeMs,
      totalGpuMs: this.gpuTimings.totalMs,
      pipelinesCreatedOnSwitch: this.pipelinesCreatedOnSwitch,
      floaters: this.floaters.length,
      tiltDeg: [+((this.tiltX * 180) / Math.PI).toFixed(1), +((this.tiltZ * 180) / Math.PI).toFixed(1)],
      timeScale: +this.timeScale.toFixed(2),
    };
  }

  /** On-demand GPU readback of smoothed column heights (`meanH`, `minH`, `maxH`) — zero per-frame cost. */
  async measureHeight(): Promise<{ meanH: number; minH: number; maxH: number }> {
    const { nx, nz } = this.budget;
    const bytes = nx * nz * 4;
    const rb = this.device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(this.waterHeightA, 0, rb, 0, bytes);
    this.device.queue.submit([enc.finish()]);
    await rb.mapAsync(GPUMapMode.READ);
    const arr = new Float32Array(rb.getMappedRange());
    let sum = 0, mn = Infinity, mx = -Infinity, finite = 0, nans = 0;
    for (let i = 0; i < arr.length; i++) {
      const h = arr[i];
      if (!Number.isFinite(h)) { nans++; continue; }
      sum += h;
      finite++;
      if (h < mn) mn = h;
      if (h > mx) mx = h;
    }
    rb.unmap();
    rb.destroy();
    return {
      meanH: finite ? +(sum / finite).toFixed(4) : 0,
      minH: finite ? +mn.toFixed(4) : 0,
      maxH: finite ? +mx.toFixed(4) : 0,
      nans,
    } as { meanH: number; minH: number; maxH: number };
  }

  private destroyResources(): void {
    this.simParamBuf?.destroy();
    this.frameUniformBuf?.destroy();
    this.blurUniformBufH?.destroy();
    this.blurUniformBufV?.destroy();
    this.posBuf?.destroy();
    this.velBuf?.destroy();
    this.cfBuf?.destroy();
    this.gridBuf?.destroy();
    this.floaterBuf?.destroy();
    this.floaterForceBuf?.destroy();
    this.waterHeightA?.destroy();
    this.waterHeightB?.destroy();
    this.waterFoamA?.destroy();
    this.waterFoamB?.destroy();
    this.forceZeroBuf?.destroy();
    for (const s of this.forceStage) s.destroy();
    this.forceStage = [];
    this.staticVbo?.destroy();
    this.spoutFunnelVbo?.destroy();
    this.spoutPourVbo?.destroy();
    this.floaterVbo?.destroy();
    this.glassVbo?.destroy();
    this.topTex?.destroy();
    this.sceneTex?.destroy();
    this.sceneDepthTex?.destroy();
    this.surfDepthA?.destroy();
    this.surfDepthB?.destroy();
    this.surfDepthHw?.destroy();
    this.thickTex?.destroy();
    this.querySet?.destroy();
    this.queryResolveBuf?.destroy();
    this.queryReadBuf?.destroy();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.destroyResources();
    this.device?.destroy();
  }
}
