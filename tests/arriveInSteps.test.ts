import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compactWgsl } from '../src/webgpu/core/leanWgsl';
import { buildSteps } from '../src/webgpu/core/buildPieces';

const root = resolve(__dirname, '..');

describe('Job 368: arrive-in-steps invariants', () => {
  it('compactWgsl moves only main-local var<private> declarations', () => {
    const sample = [
      'var<private> localOnly: vec3<f32>;',
      'var<private> usedInHelper: f32;',
      'var<private> usedInSig: vec2<f32>;',
      'fn helper() -> f32 { return usedInHelper + localOnlyExtra; }',
      '@fragment',
      'fn main(@location(0) uv: vec2<f32>, @builtin(sample_index) usedInSig: u32) -> @location(0) vec4<f32> {',
      '  localOnly = vec3<f32>(0.0, 0.0, 0.0);',
      '  return vec4<f32>(localOnly, helper());',
      '}',
    ].join('\n');
    const out = compactWgsl(sample, { v: true, c: true, u: true });
    expect(out).toContain('var localOnly:vec3f;');
    expect(out).toContain('var<private>usedInHelper:f32;');
    expect(out).toContain('var<private>usedInSig:vec2f;');
    // `localOnlyExtra` must NOT match `localOnly` as a helper reference.
    expect(out).not.toContain('var<private>localOnly:');
  });

  it('buildSteps yields before buildCode and before buildUpdateNodes', () => {
    const calls: string[] = [];
    const builder = {
      context: {},
      flowNodes: { fragment: [{ build: () => calls.push('frag-build') }], vertex: [], compute: [] },
      nodes: new Set(),
      prebuild: () => calls.push('prebuild'),
      setBuildStage: (s: string | null) => calls.push(`stage:${s}`),
      setShaderStage: (s: string | null) => calls.push(`shader:${s}`),
      flowNodeFromShaderStage: () => {},
      flowNode: () => calls.push('flowNode'),
      buildCode: () => calls.push('buildCode'),
      buildUpdateNodes: () => calls.push('buildUpdateNodes'),
    };
    const gen = buildSteps(builder);
    const pauses: string[] = [];
    for (let r = gen.next(); !r.done; r = gen.next()) {
      pauses.push(calls.at(-1) ?? '');
    }
    expect(pauses).toContain('shader:null');
    expect(pauses).toContain('buildCode');
    expect(calls.indexOf('buildCode')).toBeLessThan(calls.indexOf('buildUpdateNodes'));
  });

  it('wires signAtlas prewarm, ClipBank cache, seedAroundSteps, and synthetic first frames', () => {
    const buildings = readFileSync(resolve(root, 'examples/curbside-city/island/islandBuildings.ts'), 'utf8');
    expect(buildings).toContain('registerPrewarmTextures(mat, atlas)');
    expect(buildings).toContain("bakeOnce(`curbside:sign-atlas:${rows}`");
    expect(buildings).toContain('tex.userData.immutable = true');

    const batch = readFileSync(resolve(root, 'src/assets/characterBatch.ts'), 'utf8');
    expect(batch).toContain('const clipBankCache = new Map<string, ClipBank>()');
    expect(batch).toContain('const byName = new Map<string, THREE.Object3D>()');

    const sidewalks = readFileSync(resolve(root, 'src/ai/sidewalks.ts'), 'utf8');
    expect(sidewalks).toContain('*seedAroundSteps(');

    const nextPlace = readFileSync(resolve(root, 'examples/curbside-city/travel/nextPlace.ts'), 'utf8');
    expect(nextPlace).toContain('frameBase + i * (1000 / 60)');

    const veh = readFileSync(resolve(root, 'src/assets/vehicleGlb.ts'), 'utf8');
    expect(veh).toContain('t.userData.immutable = true');

    const pipeline = readFileSync(resolve(root, 'src/webgpu/game/gamePipeline.ts'), 'utf8');
    expect(pipeline).toContain('createImageBitmap(rawImg as ImageBitmapSource)');
    expect(pipeline).toContain("if (!paced && performanceNow() - since < sliceMs) continue;");
  });
});
