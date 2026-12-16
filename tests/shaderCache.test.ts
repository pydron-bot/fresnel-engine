import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { StorageLike } from '../src/core/storage';
import {
  attachShaderBuildMonitor,
  hashShaderSource,
  ShaderWarmupCache,
} from '../src/webgpu/core/shaderCache';

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('ShaderWarmupCache (Item 4: shader-compile stalls & persistent cache)', () => {
  it('hashShaderSource is deterministic and distinguishes single-character changes', () => {
    const a = hashShaderSource('fn main() -> vec4f { return vec4f(1.0); }');
    const b = hashShaderSource('fn main() -> vec4f { return vec4f(1.0); }');
    const c = hashShaderSource('fn main() -> vec4f { return vec4f(0.0); }');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toHaveLength(16);
  });

  it('persists visit counts, prewarm timing, slowest builds and audits WGSL determinism across visits', () => {
    const store = memoryStorage();

    // Visit 1 (cold)
    const v1 = new ShaderWarmupCache({ storage: store, version: '6.18.1', backend: 'WebGPU', tier: 'high' });
    v1.recordBuild('curbside-road', 42.5, 'vs_road', 'fs_road');
    v1.recordBuild('curbside-bldg', 310.2, 'vs_bldg', 'fs_bldg');
    const m1 = v1.commit(4200);
    expect(m1.visits).toBe(1);
    expect(m1.coldPrewarmMs).toBe(4200);
    expect(v1.stallsOver(250).map((s) => s.name)).toEqual(['curbside-bldg']);
    expect(v1.slowest(1)[0].name).toBe('curbside-bldg');

    // Visit 2 (warm, identical shaders -> 100% deterministic)
    const v2 = new ShaderWarmupCache({ storage: store, version: '6.18.1', backend: 'WebGPU', tier: 'high' });
    v2.recordBuild('curbside-road', 38.0, 'vs_road', 'fs_road');
    v2.recordBuild('curbside-bldg', 120.0, 'vs_bldg', 'fs_bldg');
    const audit2 = v2.auditDeterminism();
    expect(audit2.checked).toBe(2);
    expect(audit2.matched).toBe(2);
    expect(audit2.mismatched).toEqual([]);
    expect(audit2.hitRate).toBe(1);
    const m2 = v2.commit(2900);
    expect(m2.visits).toBe(2);
    expect(m2.coldPrewarmMs).toBe(4200);
    expect(m2.lastPrewarmMs).toBe(2900);

    // Visit 3 (one shader changed -> flagged as mismatched)
    const v3 = new ShaderWarmupCache({ storage: store, version: '6.18.1', backend: 'WebGPU', tier: 'high' });
    v3.recordBuild('curbside-road', 35.0, 'vs_road', 'fs_road');
    v3.recordBuild('curbside-bldg', 110.0, 'vs_bldg', 'fs_bldg_CHANGED');
    const audit3 = v3.auditDeterminism();
    expect(audit3.checked).toBe(2);
    expect(audit3.matched).toBe(1);
    expect(audit3.mismatched).toEqual(['curbside-bldg']);
    expect(audit3.hitRate).toBe(0.5);
  });

  it('isolates manifests by tier and engine version', () => {
    const store = memoryStorage();
    const high = new ShaderWarmupCache({ storage: store, version: '6.18.1', backend: 'WebGPU', tier: 'high' });
    high.recordBuild('mat-a', 15, 'vs', 'fs');
    high.commit(1000);

    const phone = new ShaderWarmupCache({ storage: store, version: '6.18.1', backend: 'WebGPU', tier: 'phone' });
    expect(phone.load()).toBeNull();

    const newer = new ShaderWarmupCache({ storage: store, version: '6.19.0', backend: 'WebGPU', tier: 'high' });
    expect(newer.load()).toBeNull();
  });

  it('attachShaderBuildMonitor hooks renderer._nodes.getForRender and detaches cleanly', () => {
    const store = memoryStorage();
    const cache = new ShaderWarmupCache({ storage: store, backend: 'WebGPU', tier: 'high' });
    const orig = () => ({ vertexShader: 'vs_src', fragmentShader: 'fs_src' });
    const fakeRenderer = { _nodes: { getForRender: orig } } as unknown as THREE.WebGPURenderer;

    const detach = attachShaderBuildMonitor(fakeRenderer, cache);
    const mat = new THREE.MeshStandardMaterial();
    mat.name = 'test-mat';
    (fakeRenderer as unknown as { _nodes: { getForRender: (ro: unknown) => unknown } })._nodes.getForRender({ material: mat });

    expect(cache.stats().materialsTracked).toBe(1);
    expect(cache.slowest(1)[0].name).toBe('test-mat');
    expect(cache.slowest(1)[0].shaderHash).toHaveLength(16);

    detach();
    expect((fakeRenderer as unknown as { _nodes: { getForRender: unknown } })._nodes.getForRender).toBe(orig);
    mat.dispose();
  });
});
