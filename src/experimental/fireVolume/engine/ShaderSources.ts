/*
 * Adapted from threejs-fire-pro (https://github.com/dgreenheck/threejs-fire-pro, commit c284f0b).
 * Copyright (c) 2026 Daniel Greenheck
 * Licensed under the MIT License (full text in ASSETS_CREDITS.md under "Code attributions").
 */
import { forceFieldsWgsl as forceFields } from './shaders/forceFields';
import { flameCommonWgsl as flameCommon } from './shaders/flameCommon';
import { smokeWgsl as smoke } from './shaders/smoke';
import { fluidPressureBuffersWgsl as fluidPressure } from './shaders/fluidPressureBuffers';
import { fluidPressureBuffersF32Wgsl as fluidPressureF32 } from './shaders/fluidPressureBuffersF32';
import { bricksWgsl as bricks } from './shaders/bricks';
import { poolWgsl as pool } from './shaders/pool';
import { tilesWgsl as tiles } from './shaders/tiles';
import { solidsWgsl as solids } from './shaders/solids';
import { fluidCommonWgsl } from './shaders/fluidCommon';
import { fluidSamplingWgsl } from './shaders/fluidSampling';
import { fluidSourcesWgsl } from './shaders/fluidSources';
import { fluidAdvectionWgsl } from './shaders/fluidAdvection';
import { fluidVelocityTransportWgsl } from './shaders/fluidVelocityTransport';
import { fluidForcesWgsl } from './shaders/fluidForces';
import { fluidScalarTransportWgsl } from './shaders/fluidScalarTransport';
import { fluidFieldEvolutionWgsl } from './shaders/fluidFieldEvolution';
import { fluidContentWgsl } from './shaders/fluidContent';
import { fluidAllocationWgsl } from './shaders/fluidAllocation';
import { fluidZeroingWgsl } from './shaders/fluidZeroing';
import { fluidPoolGrowthWgsl } from './shaders/fluidPoolGrowth';

const fluidCoreSource = [
  fluidCommonWgsl,
  fluidSamplingWgsl,
  fluidSourcesWgsl,
  fluidAdvectionWgsl,
  fluidVelocityTransportWgsl,
  fluidForcesWgsl,
  fluidScalarTransportWgsl,
  fluidFieldEvolutionWgsl,
  fluidContentWgsl,
  fluidAllocationWgsl,
  fluidZeroingWgsl,
  fluidPoolGrowthWgsl,
].join('\n');

export const fluidSource =
  fluidPressure + bricks + pool + tiles + solids + flameCommon + fluidCoreSource + smoke + forceFields;

export const fluidFirstOrderSource = fluidSource.replace(
  'var outputScalarDonors: texture_storage_3d<rgba32uint, write>',
  'var outputScalarDonors: texture_storage_3d<r32uint, write>',
);

/** Build fluid WGSL using f16 pressure buffers when supported, otherwise f32. */
export function buildFluidSource(useF16: boolean, macCormack: boolean): string {
  const base =
    (useF16 ? fluidPressure : fluidPressureF32) +
    bricks + pool + tiles + solids + flameCommon + fluidCoreSource + smoke + forceFields;
  return macCormack
    ? base
    : base.replace(
        'var outputScalarDonors: texture_storage_3d<rgba32uint, write>',
        'var outputScalarDonors: texture_storage_3d<r32uint, write>',
      );
}
