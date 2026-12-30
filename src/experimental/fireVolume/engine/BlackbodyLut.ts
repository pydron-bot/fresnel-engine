/*
 * Adapted from threejs-fire-pro (https://github.com/dgreenheck/threejs-fire-pro, commit c284f0b).
 * Copyright (c) 2026 Daniel Greenheck
 * Licensed under the MIT License (full text in ASSETS_CREDITS.md under "Code attributions").
 */
import { GPUTextureUsage, type GPUTexture, type GPUDevice } from './gpuTypes';
import { DataUtils } from 'three/webgpu';
import { blackbodyTable, BLACKBODY_TABLE_SIZE } from './blackbody';

/** Spectral emission curve: 512 RGBA16F texels, 4 KiB per renderer. */
export function createBlackbodyTexture(device: GPUDevice): GPUTexture {
  const values = blackbodyTable(),
    data = new Uint16Array(values.length);
  for (let i = 0; i < data.length; i++) data[i] = DataUtils.toHalfFloat(values[i]);
  const texture = device.createTexture({
    label: 'Blackbody spectrum (4 KiB)',
    size: [BLACKBODY_TABLE_SIZE, 1],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture }, data, { bytesPerRow: BLACKBODY_TABLE_SIZE * 8 }, [
    BLACKBODY_TABLE_SIZE,
    1,
  ]);
  return texture;
}
