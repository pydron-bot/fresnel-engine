/**
 * 6.21.0 post chain (OPTIMIZATION_BACKLOG item 0, High): SMAA's neighbourhood blend runs inline in the pass that
 * samples it (`InlineSmaaNode`), bloom reads the late layer's composite where it needs it instead of copying it
 * (`EnergyBloomNode` `sampleSource`), and full-screen passes skip their clears on immediate-mode GPUs
 * (`immediateModeGpu`). The images and GPU times are checked on a real GPU (scripts/post-shot-compare.mjs,
 * scripts/post-pass-probe.mjs, CHANGELOG 6.21.0).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { texture, vec4 } from 'three/tsl';
import { InlineSmaaNode } from '../src/webgpu/post/smaaInline';
import { EnergyBloomNode } from '../src/webgpu/post/bloom';
import { immediateModeGpu } from '../src/webgpu/post/post';

/** A renderer that records the targets set and the clear flag each draw would have used. */
function fakeRenderer() {
  const passes: { target: string; autoClear: boolean }[] = [];
  let target: THREE.RenderTarget | null = null;
  const r: Record<string, unknown> = {
    toneMapping: 0, toneMappingExposure: 1, outputColorSpace: 'srgb', autoClear: true,
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(1280, 720),
    getRenderTarget: () => target, setRenderTarget: (t: THREE.RenderTarget | null) => { target = t; },
    getMRT: () => null, setMRT: () => {}, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => {},
    getClearDepth: () => 1, getClearStencil: () => 0, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    getPixelRatio: () => 1, setPixelRatio: () => {}, getSize: (v: THREE.Vector2) => v.set(1280, 720), setSize: () => {},
    getViewport: (v: THREE.Vector4) => v, setViewport: () => {}, getScissor: (v: THREE.Vector4) => v, setScissor: () => {},
    getScissorTest: () => false, setScissorTest: () => {}, getRenderObjectFunction: () => null, setRenderObjectFunction: () => {},
    render: () => { passes.push({ target: target?.texture.name ?? 'canvas', autoClear: r.autoClear as boolean }); },
    xr: { enabled: false }, shadowMap: { enabled: false },
  };
  return { r, passes };
}

// three's SMAANode loads its area and search lookup textures through `Image`, which Node lacks: a stub that never loads.
(globalThis as { Image?: unknown }).Image ??= class { src = ''; onload: (() => void) | null = null; addEventListener(): void {} };

describe('InlineSmaaNode (6.21.0)', () => {
  const src = texture(new THREE.Texture());
  it('draws edges and weights only: the blend is its value, not a pass', () => {
    const { r, passes } = fakeRenderer();
    new InlineSmaaNode(src).updateBefore({ renderer: r } as never);
    expect(passes.map((p) => p.target)).toEqual(['SMAANode.edges', 'SMAANode.weights']);
  });
  it('keeps edges and weights in 8 bits and its unused blend target at a pixel', () => {
    const n = new InlineSmaaNode(src) as unknown as Record<string, THREE.RenderTarget>;
    (n as unknown as InlineSmaaNode).updateBefore({ renderer: fakeRenderer().r } as never);
    expect(n._renderTargetEdges.texture.type).toBe(THREE.UnsignedByteType);
    expect(n._renderTargetWeights.texture.type).toBe(THREE.UnsignedByteType);
    expect([n._renderTargetEdges.width, n._renderTargetEdges.height]).toEqual([1280, 720]);
    expect([n._renderTargetBlend.width, n._renderTargetBlend.height]).toEqual([1, 1]);
  });
  it('the edges pass always clears (it discards edgeless pixels); weights only where asked', () => {
    for (const clearWeights of [true, false]) {
      const { r, passes } = fakeRenderer();
      new InlineSmaaNode(src, clearWeights).updateBefore({ renderer: r } as never);
      expect(passes[0].autoClear).toBe(true);
      expect(passes[1].autoClear).toBe(clearWeights);
    }
  });
});

describe('EnergyBloomNode sampleSource (6.21.0)', () => {
  it('with a source sampler: no full-resolution copy, the levels only', () => {
    const { r, passes } = fakeRenderer();
    const t = texture(new THREE.Texture());
    const b = new EnergyBloomNode(vec4(1), 6, 'threshold', (at) => t.sample(at));
    b.updateBefore({ renderer: r, frameId: 1 } as never);
    expect(passes.some((p) => p.target === 'bloom: source')).toBe(false);
    expect(passes.filter((p) => p.target.startsWith('bloom: level')).length).toBe(11);
    expect(b.getSourceTextureNode()).toBeNull();
  });
  it('without one, an input that is no texture is copied first', () => {
    const { r, passes } = fakeRenderer();
    new EnergyBloomNode(vec4(1), 6, 'threshold').updateBefore({ renderer: r, frameId: 1 } as never);
    expect(passes[0].target).toBe('bloom: source');
  });
  it('skipClears: the copy and the levels down draw without clearing; the levels up add (never clear)', () => {
    for (const skip of [false, true]) {
      const { r, passes } = fakeRenderer();
      const b = new EnergyBloomNode(vec4(1), 6, 'energy');
      b.skipClears = skip;
      b.updateBefore({ renderer: r, frameId: 1 } as never);
      const down = passes.slice(0, 7), up = passes.slice(7);
      expect(down.every((p) => p.autoClear === !skip)).toBe(true);
      expect(up.every((p) => p.autoClear === false)).toBe(true);
    }
  });
});

describe('immediateModeGpu (6.21.0)', () => {
  const withVendor = (vendor?: string) => ({ backend: { device: vendor === undefined ? null : { adapterInfo: { vendor } } } }) as unknown as THREE.Renderer;
  it('NVIDIA, AMD and Intel: yes; tile-based and unknown GPUs (and WebGL 2): no', () => {
    for (const v of ['nvidia', 'amd', 'intel', 'NVIDIA']) expect(immediateModeGpu(withVendor(v))).toBe(true);
    for (const v of ['apple', 'arm', 'qualcomm', 'imagination', '', undefined]) expect(immediateModeGpu(withVendor(v))).toBe(false);
  });
});
