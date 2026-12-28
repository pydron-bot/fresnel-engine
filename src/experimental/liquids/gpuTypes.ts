/**
 * The browser's own WebGPU objects. The library is built without `@webgpu/types`, so the few that the liquids use are
 * named here, with the usage bits from the WebGPU standard. Inside this folder only; not exported.
 */
export type GPUTextureFormat = string;
export type GPUBindGroupLayout = object;
export type GPUBindGroup = object;
export type GPUPipelineLayout = object;
export type GPUShaderModule = object;
export type GPUSampler = object;
export type GPUTextureView = object;
export type GPUCommandBuffer = object;
export type GPUBlendState = object;

export interface GPUBuffer {
  readonly mapState: 'unmapped' | 'pending' | 'mapped';
  mapAsync(mode: number): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}
export interface GPUTexture { createView(): GPUTextureView; destroy(): void }
export interface GPUQuerySet { destroy(): void }
export interface GPUPipeline { getBindGroupLayout(index: number): GPUBindGroupLayout }

interface GPUPass { setBindGroup(index: number, group: GPUBindGroup): void; setPipeline(pipeline: GPUPipeline): void; end(): void }
export interface GPUComputePass extends GPUPass { dispatchWorkgroups(x: number): void }
export interface GPURenderPass extends GPUPass { setVertexBuffer(slot: number, buffer: GPUBuffer): void; draw(vertices: number, instances?: number): void }

export interface GPUCommandEncoder {
  copyBufferToBuffer(from: GPUBuffer, fromOffset: number, to: GPUBuffer, toOffset: number, size: number): void;
  beginComputePass(descriptor?: object): GPUComputePass;
  beginRenderPass(descriptor: object): GPURenderPass;
  resolveQuerySet(set: GPUQuerySet, first: number, count: number, to: GPUBuffer, offset: number): void;
  finish(): GPUCommandBuffer;
}
export interface GPUDevice {
  readonly lost: Promise<{ reason: string }>;
  readonly queue: { writeBuffer(buffer: GPUBuffer, offset: number, data: ArrayBufferView): void; submit(buffers: GPUCommandBuffer[]): void };
  createBuffer(descriptor: { size: number; usage: number }): GPUBuffer;
  createTexture(descriptor: object): GPUTexture;
  createSampler(descriptor: object): GPUSampler;
  createQuerySet(descriptor: object): GPUQuerySet;
  createShaderModule(descriptor: { code: string }): GPUShaderModule;
  createBindGroupLayout(descriptor: object): GPUBindGroupLayout;
  createPipelineLayout(descriptor: object): GPUPipelineLayout;
  createBindGroup(descriptor: object): GPUBindGroup;
  createComputePipeline(descriptor: object): GPUPipeline;
  createRenderPipeline(descriptor: object): GPUPipeline;
  createCommandEncoder(): GPUCommandEncoder;
  pushErrorScope(filter: 'validation' | 'out-of-memory'): void;
  popErrorScope(): Promise<{ message: string } | null>;
  destroy(): void;
}
export interface GPUCanvasContext { configure(descriptor: object): void; getCurrentTexture(): GPUTexture }
interface GPU {
  requestAdapter(options?: object): Promise<{ features: ReadonlySet<string>; requestDevice(descriptor?: object): Promise<GPUDevice> } | null>;
  getPreferredCanvasFormat(): GPUTextureFormat;
}

/** The browser's WebGPU, or undefined where there is none. */
export const browserGpu = (): GPU | undefined => (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { gpu?: GPU }).gpu);

export const GPUBufferUsage = { MAP_READ: 0x1, COPY_SRC: 0x4, COPY_DST: 0x8, VERTEX: 0x20, UNIFORM: 0x40, STORAGE: 0x80, QUERY_RESOLVE: 0x200 } as const;
export const GPUTextureUsage = { TEXTURE_BINDING: 0x4, RENDER_ATTACHMENT: 0x10 } as const;
export const GPUShaderStage = { VERTEX: 0x1, FRAGMENT: 0x2, COMPUTE: 0x4 } as const;
export const GPUMapMode = { READ: 0x1 } as const;
