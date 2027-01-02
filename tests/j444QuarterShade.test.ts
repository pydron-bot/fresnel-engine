import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { DEFAULTS, GROUPS, PRESETS } from '../src/webgpu/core/features';
import { createWorldQuery } from '../src/webgpu/core/world';
import { buildPost, CHAIN_KEYS } from '../src/webgpu/post/post';
import { GAME_SETTING_OVERRIDES, GamePipeline } from '../src/webgpu/game/gamePipeline';

// three's SMAANode loads its lookup textures through `Image`, which Node lacks: a stub that never loads.
(globalThis as { Image?: unknown }).Image ??= class { src = ''; onload: (() => void) | null = null; addEventListener(): void {} };

describe('Job 444 opt-in quarter-size AO (feat/quarter-shade)', () => {
  it('ships quarterAo off by default and does not force it on in any preset', () => {
    expect(DEFAULTS.quarterAo).toBe(false);
    for (const [name, preset] of Object.entries(PRESETS)) {
      expect(preset.quarterAo, name).toBeUndefined();
    }
    const keys = GROUPS.flatMap((g) => g.controls.map((i) => i.key));
    expect(keys).toContain('quarterAo');
  });

  it('rebuilds the chain when it is switched in play, and goes off again with its override', () => {
    expect(CHAIN_KEYS).toContain('quarterAo');
    const dirty = vi.fn();
    const p = Object.assign(Object.create(GamePipeline.prototype) as object, {
      settings: { ...DEFAULTS, ...PRESETS.High, ...GAME_SETTING_OVERRIDES } as Record<string, unknown>, userOverrides: {}, _tier: 'high', bloomStrength: 1,
      governor: { setBaseRenderScale() {}, reset() {} }, shaderCache: { setTier() {} }, applyRendererSettings() {}, resize() {}, markDirty: dirty,
    }) as unknown as GamePipeline;
    p.set('quarterAo', true);
    expect(dirty).toHaveBeenCalledWith('quarterAo');
    expect(p.settings.quarterAo).toBe(true);
    p.set('bloom', 'off');
    expect(p.settings.quarterAo).toBe(true);
    p.clearOverrides('quarterAo');
    expect(p.settings.quarterAo).toBe(false);
  });

  /** High's chain in Node, and its AO denoiser after one frame on a renderer that only notes what it draws into. */
  const denoiser = (quarterAo: boolean, width: number, height: number) => {
    const post = buildPost(createWorldQuery(), new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {} } as never }), new THREE.Scene(), new THREE.PerspectiveCamera(),
      { ...DEFAULTS, ...PRESETS.High, ...GAME_SETTING_OVERRIDES, ao: true, ssr: false, volumetric: false, froxelFog: false, quarterAo } as never);
    const node = post.nodes.aoDenoise as unknown as THREE.Node & { dispose(): void; setup(b: unknown): unknown; updateBefore(f: unknown): void };
    const size = new THREE.Vector2(width, height), drawn: string[] = [];
    let target: THREE.RenderTarget | null = null;
    const r = {
      toneMapping: 0, toneMappingExposure: 1, outputColorSpace: 'srgb', autoClear: true,
      getDrawingBufferSize: (v: THREE.Vector2) => v.copy(size),
      getRenderTarget: () => target, setRenderTarget: (t: THREE.RenderTarget | null) => { target = t; },
      getMRT: () => null, setMRT: () => {}, getRenderObjectFunction: () => null, setRenderObjectFunction: () => {},
      getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => {}, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
      getPixelRatio: () => 1, setPixelRatio: () => {}, getScissorTest: () => false, setScissorTest: () => {},
      render: () => { drawn.push(`${target!.texture.name} ${target!.width}x${target!.height}`); },
    };
    const frame = () => { drawn.length = 0; node.updateBefore({ renderer: r }); return [...drawn]; };
    const held = Object.values(node).filter((v) => v?.isRenderTarget || v?.isMaterial) as (THREE.RenderTarget | THREE.NodeMaterial)[];
    return { post, node, frame, size, held, targets: held.filter((v) => 'texture' in v) as THREE.RenderTarget[] };
  };

  it('on: depth and normals once at a quarter, then both denoise passes there', () => {
    const { post, frame, size, targets } = denoiser(true, 1920, 1080);
    expect((post.nodes.ao as { resolutionScale: number }).resolutionScale).toBe(0.25);
    expect(frame()).toEqual(['AO quarter depth+normal 480x270', 'AO denoise H 480x270', 'AO denoise V 480x270']);
    const dn = targets.find((t) => t.texture.name === 'AO quarter depth+normal')!;
    expect(dn.texture.type).toBe(THREE.HalfFloatType);
    // Nothing may blend across an outline: all are read by nearest.
    for (const t of targets) expect([t.texture.minFilter, t.texture.magFilter]).toEqual([THREE.NearestFilter, THREE.NearestFilter]);
    size.set(1001, 3);
    expect(frame()).toEqual(['AO quarter depth+normal 250x1', 'AO denoise H 250x1', 'AO denoise V 250x1']);
    post.dispose();
  });

  it('off: the half-size passes alone, and its value is their texture', () => {
    const { post, node, frame, targets } = denoiser(false, 1920, 1080);
    expect((post.nodes.ao as { resolutionScale: number }).resolutionScale).toBe(0.5);
    expect(frame()).toEqual(['AO denoise H 960x540', 'AO denoise V 960x540']);
    expect(targets.map((t) => t.texture.name)).toEqual(['AO denoise H', 'AO denoise V']);
    for (const t of targets) expect(t.texture.magFilter).toBe(THREE.LinearFilter);
    const value = node.setup({ getSharedContext: () => ({}) }) as { isTextureNode?: boolean; value: unknown };
    expect(value.isTextureNode).toBe(true);
    expect(value.value).toBe(targets[1].texture);
    post.dispose();
  });

  it('takes the nearest sample in depth where none of the four is near, never nothing', () => {
    const src = readFileSync(new URL('../src/webgpu/post/post.ts', import.meta.url), 'utf8');
    expect(src).toContain('select(wSum.greaterThan(1e-4), sum.div(max(wSum, 1e-4)), bestAo)');
  });

  it('goes with its chain: every target and every material', () => {
    for (const quarter of [true, false]) {
      const { post, held } = denoiser(quarter, 64, 64);
      expect(held).toHaveLength(quarter ? 6 : 4);
      const gone = new Set<unknown>();
      for (const h of held) (h as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => gone.add(h));
      post.dispose();
      expect(gone.size).toBe(held.length);
    }
  });
});
