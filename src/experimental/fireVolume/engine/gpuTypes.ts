/*
 * Minimal structural WebGPU types and W3C WebGPU usage flag constants for environments
 * (like Fresnel's tsconfig and Node tests) that omit @webgpu/types from lib.dom.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export const GPUBufferUsage = {
  MAP_READ: 1,
  MAP_WRITE: 2,
  COPY_SRC: 4,
  COPY_DST: 8,
  INDEX: 16,
  VERTEX: 32,
  UNIFORM: 64,
  STORAGE: 128,
  INDIRECT: 256,
  QUERY_RESOLVE: 512,
} as const;

export const GPUTextureUsage = {
  COPY_SRC: 1,
  COPY_DST: 2,
  TEXTURE_BINDING: 4,
  STORAGE_BINDING: 8,
  RENDER_ATTACHMENT: 16,
} as const;

export const GPUShaderStage = {
  VERTEX: 1,
  FRAGMENT: 2,
  COMPUTE: 4,
} as const;

export const GPUMapMode = {
  READ: 1,
  WRITE: 2,
} as const;

export type GPUBuffer = any;
export type GPUTexture = any;
export type GPUTextureView = any;
export type GPUSampler = any;
export type GPUBindGroup = any;
export type GPUBindGroupLayout = any;
export type GPUBindGroupLayoutEntry = any;
export type GPUBindingResource = any;
export type GPUComputePipeline = any;
export type GPUComputePassEncoder = any;
export type GPUCommandEncoder = any;
export type GPUDevice = any;
export type GPUQueue = any;
export type GPUShaderModule = any;
export type GPUCompilationMessage = any;
export type GPUColorWriteFlags = number;
export type GPUSupportedLimits = {
  maxTextureDimension3D: number;
  maxStorageBufferBindingSize: number;
  maxBufferSize: number;
  [k: string]: any;
};

export type GPUTextureFormat = string;
export type GPUTextureViewDimension = string;
