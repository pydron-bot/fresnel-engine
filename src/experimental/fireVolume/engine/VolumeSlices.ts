/*
 * Adapted from threejs-fire-pro (https://github.com/dgreenheck/threejs-fire-pro, commit c284f0b).
 * Copyright (c) 2026 Daniel Greenheck
 * Licensed under the MIT License (full text in ASSETS_CREDITS.md under "Code attributions").
 */
import { GPUBufferUsage, GPUTextureUsage, type GPUBuffer, type GPUTexture, type GPUSampler, type GPUComputePipeline, type GPUDevice } from './gpuTypes';
import { fireEmissionWgsl as emissionSource } from './shaders/fireEmission';
import { volumeBricksWgsl as bricksSource } from './shaders/volumeBricks';
import { poolWgsl as poolSource } from './shaders/pool';
import { volumeReconstructionWgsl as reconstructionSource } from './shaders/volumeReconstruction';
import { volumeMarchWgsl as marchSource } from './shaders/volumeMarch';
import { volumeSlicesWgsl as slicesSource } from './shaders/volumeSlices';

/** Depths per pixel at which the half-resolution march stores its progress. */
const DEPTH_SLICES = 8;
/** Floats of the parameters, in SliceParams order (volume-slices.wgsl). */
export const SLICE_PARAMS = 56;
/** The slices are made as large as the part of the picture the volume covers, in these steps (texels a side). */
const SLICE_SIDES = [32, 64, 96, 128, 192, 256, 384, 512, 768, 1024];
/** A smaller part keeps the slices it has until they are this many times too large. */
const SLICE_SPARE = 4;

/**
 * The texels to make for a part of `width` x `height` out of `most`: `now` while that still does (the part grows,
 * shrinks and shakes with the camera, and a new texture every frame would cost more than the texels).
 */
export function sliceSize(
  width: number,
  height: number,
  most: readonly [number, number],
  now?: readonly [number, number],
): [number, number] {
  const side = (n: number, limit: number) =>
    Math.min(limit, SLICE_SIDES.find((step) => step >= n) ?? limit);
  const next: [number, number] = [side(width, most[0]), side(height, most[1])];
  if (now && now[0] >= width && now[1] >= height && now[0] <= most[0] && now[1] <= most[1] &&
    now[0] * now[1] < SLICE_SPARE * next[0] * next[1]) return [now[0], now[1]];
  return next;
}

export interface SliceInputs {
  /** Three.js renderer.info.frame; all cameras drawn in one frame share this ID. */
  frame: number;
  /** Render target size in pixels; the slices use half of it on each axis. */
  width: number;
  height: number;
  /** `SLICE_PARAMS` floats in SliceParams order (volume-slices.wgsl). */
  params: Float32Array;
  /** The field pool, and the boxes and their page tables (VolumeLighting). */
  fields: GPUTexture;
  smokeField: GPUTexture;
  velocityField: GPUTexture;
  pages: GPUTexture;
  boxes: GPUTexture;
  lighting: GPUTexture;
  occupancy: GPUTexture;
  lut: GPUTexture;
  /** The half-res pixels [minX, minY, maxX, maxY] the volume covers: only these are marched and kept. */
  rect: readonly [number, number, number, number];
}

/** Half-resolution camera march, stored at evenly spaced depths through the volume. */
export class VolumeSlices {
  private pipeline!: GPUComputePipeline;
  private readonly uniform: GPUBuffer;
  /** Current/recent camera sizes coexist; obsolete resize targets are retired. */
  private readonly targets = new Map<string, { texture: GPUTexture; frame: number }>();
  private size?: [number, number];
  private retireBefore = -Infinity;
  private cleanupScheduled = false;

  private constructor(
    private readonly device: GPUDevice,
    private readonly sampler: GPUSampler,
  ) {
    this.uniform = device.createBuffer({
      label: 'Half-resolution volume parameters',
      size: SLICE_PARAMS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  static async create(device: GPUDevice, sampler: GPUSampler): Promise<VolumeSlices> {
    const slices = new VolumeSlices(device, sampler);
    const module = device.createShaderModule({
      label: 'Half-resolution volume march',
      code: [
        emissionSource,
        poolSource,
        bricksSource,
        reconstructionSource,
        marchSource,
        slicesSource,
      ].join('\n'),
    });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter((message: any) => message.type === 'error');
    if (errors.length)
      throw new Error(
        errors.map((message: any) => `Slices WGSL ${message.lineNum}: ${message.message}`).join('\n'),
      );
    slices.pipeline = await device.createComputePipelineAsync({
      label: 'buildSlices',
      layout: 'auto',
      compute: { module, entryPoint: 'buildSlices' },
    });
    return slices;
  }

  /** Submits the march immediately so it precedes the render that samples it. */
  march(inputs: SliceInputs): GPUTexture {
    this.beginFrame(inputs.frame);
    const [minX, minY, maxX, maxY] = inputs.rect;
    const half = [inputs.width, inputs.height].map((n) => Math.max(1, Math.ceil(n / 2))) as [number, number];
    const [width, height] = (this.size = sliceSize(maxX - minX, maxY - minY, half, this.size));
    const key = `${width}x${height}`;
    let entry = this.targets.get(key);
    if (!entry) {
      const texture = this.device.createTexture({
        label: `Volume depth slices ${key}`,
        size: [width, height, DEPTH_SLICES],
        dimension: '3d',
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      });
      entry = { texture, frame: inputs.frame };
      this.targets.set(key, entry);
    }
    entry.frame = inputs.frame;
    const target = entry.texture;
    this.device.queue.writeBuffer(this.uniform, 0, inputs.params);
    const encoder = this.device.createCommandEncoder({ label: 'Half-resolution volume' });
    const pass = encoder.beginComputePass({ label: 'Half-resolution volume march' });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(
      0,
      this.device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: inputs.fields.createView() },
          { binding: 2, resource: this.sampler },
          { binding: 3, resource: inputs.lighting.createView() },
          { binding: 4, resource: inputs.occupancy.createView() },
          { binding: 5, resource: inputs.lut.createView() },
          { binding: 6, resource: target.createView() },
          { binding: 7, resource: inputs.pages.createView() },
          { binding: 8, resource: inputs.boxes.createView() },
          { binding: 9, resource: inputs.smokeField.createView() },
          { binding: 10, resource: inputs.velocityField.createView() },
        ],
      }),
    );
    pass.dispatchWorkgroups(Math.ceil((maxX - minX) / 8), Math.ceil((maxY - minY) / 8));
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    return target;
  }

  /** Retain current and previous sizes for multi-camera rendering. Defer
   * destruction until the synchronous Three.js render stack (including reentrant
   * views) has submitted its draws: onBeforeRender runs before that submission. The
   * latest size stays until `trim`: a fire out of sight for a moment needs it again. */
  beginFrame(frame: number, enabled = true): void {
    this.retireBefore = enabled ? frame - 1 : Infinity;
    if (this.cleanupScheduled) return;
    this.cleanupScheduled = true;
    queueMicrotask(() => {
      this.cleanupScheduled = false;
      let latest = -Infinity;
      for (const entry of this.targets.values()) latest = Math.max(latest, entry.frame);
      for (const [key, entry] of this.targets)
        if (entry.frame < this.retireBefore && (entry.frame < latest || this.retireBefore === Infinity)) {
          entry.texture.destroy();
          this.targets.delete(key);
        }
    });
  }

  /** Nothing is marched any more: give the targets back. */
  trim(): void {
    this.size = undefined;
    for (const { texture } of this.targets.values()) texture.destroy();
    this.targets.clear();
  }

  *textures(): IterableIterator<GPUTexture> {
    for (const entry of this.targets.values()) yield entry.texture;
  }

  /** Current native allocation, including retained target sizes after a resize. */
  get memoryBytes(): number {
    return this.uniform.size + this.targetBytes;
  }

  get targetBytes(): number {
    let bytes = 0;
    for (const { texture } of this.targets.values())
      bytes += texture.width * texture.height * texture.depthOrArrayLayers * 8;
    return bytes;
  }

  dispose(): void {
    for (const { texture } of this.targets.values()) texture.destroy();
    this.targets.clear();
    this.uniform.destroy();
  }
}
