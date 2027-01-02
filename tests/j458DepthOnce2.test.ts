import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CityMapFile } from '../src/kits/urban/index';
import { DEFAULTS, PRESETS } from '../src/webgpu/core/features';
import { createWorldQuery } from '../src/webgpu/core/world';
import { GAME_SETTING_OVERRIDES } from '../src/webgpu/game/gamePipeline';
import { buildPost } from '../src/webgpu/post/post';
import { installPrePassSlim } from '../src/webgpu/post/prePassSlim';
import { createIslandGround } from '../examples/curbside-city/island/islandGround';
import { buildIslandLook } from '../examples/curbside-city/island/islandLook';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { applyPavingDepthFunc, pavingMaterials } from '../examples/curbside-city/island/islandPaving';

// three's SMAANode loads its lookup textures through `Image`, which Node lacks: a stub that never loads.
(globalThis as { Image?: unknown }).Image ??= class { src = ''; onload: (() => void) | null = null; addEventListener(): void {} };

const ROOT = resolve(__dirname, '..');
const loadMap = (id: string): CityMapFile => JSON.parse(readFileSync(resolve(ROOT, `examples/public/assets/curbside/maps/${id}.json`), 'utf8'));

type AnyRec = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function makeStubRenderer(width = 640, height = 360) {
  const events: string[] = [];
  const copies: Array<{ src: THREE.Texture; dst: THREE.Texture; w: number; h: number }> = [];
  const rtDataMap = new WeakMap<object, AnyRec>();
  const rtData = (rt: object): AnyRec => {
    let d = rtDataMap.get(rt);
    if (!d) rtDataMap.set(rt, d = {});
    return d;
  };
  const updatedTargets: THREE.RenderTarget[] = [];
  const renderer = new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {} } as never }) as unknown as AnyRec;
  renderer.getDrawingBufferSize = (target: THREE.Vector2) => target.set(width, height);
  renderer._textures = {
    // Mirrors Three r188 Textures.updateRenderTarget(rt, 0): sizes depthTexture when depthTexture.renderTarget === rt.
    updateRenderTarget(rt: THREE.RenderTarget) {
      updatedTargets.push(rt);
      const dt = rt.depthTexture;
      if (dt && dt.renderTarget === rt) {
        dt.image.width = rt.width;
        dt.image.height = rt.height;
      }
    },
    get: rtData,
  };
  renderer.render = () => {
    events.push('render');
    const rt = renderer._activeRt as THREE.RenderTarget | null;
    if (rt) renderer._textures.updateRenderTarget(rt, 0);
  };
  renderer.getRenderTarget = () => renderer._activeRt ?? null;
  renderer.setRenderTarget = (rt: THREE.RenderTarget | null) => { renderer._activeRt = rt; };
  renderer.getMRT = () => null;
  renderer.setMRT = () => {};
  renderer.copyTextureToTexture = (src: THREE.Texture, dst: THREE.Texture) => {
    events.push('copy');
    copies.push({ src, dst, w: src.width, h: src.height });
  };
  return { renderer: renderer as THREE.WebGPURenderer, events, copies, rtData, updatedTargets };
}

function makePost(renderer: THREE.WebGPURenderer, overrides: Record<string, unknown> = {}, outputOpts: Record<string, unknown> = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  const settings = {
    ...DEFAULTS,
    ...PRESETS.High,
    ...GAME_SETTING_OVERRIDES,
    aa: 'SMAA',
    fog: false,
    farFog: false,
    froxelFog: false,
    volumetric: false,
    clouds: 'off',
    ssr: false,
    contactShadows: false,
    motionBlur: false,
    godrays: false,
    horizonHaze: false,
    dof: 'off',
    localTonemap: 'off',
    bloom: 'energy-conserving',
    ...overrides,
  };
  return buildPost(
    createWorldQuery(),
    renderer,
    scene,
    camera,
    settings as never,
    [],
    null,
    null,
    null,
    { bloomThreshold: true, ...outputOpts } as never,
  );
}

describe('Job 458 depth-once 2', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps separate depth textures on prePass and scenePass, marks both invariant, copies prePass depth on render, and keeps scenePass live', () => {
    const { renderer, events, copies, rtData, updatedTargets } = makeStubRenderer(800, 450);
    const post = makePost(renderer, { aa: 'TAA', upscaler: 'browser bilinear', ao: true, motionBlur: true });
    const prePass = post.nodes.prePass as AnyRec;
    const scenePass = post.scenePass as AnyRec;

    expect(post.nodes.sharedDepth).toBe(true);
    expect(prePass).toBeTruthy();
    const preDepth = prePass.renderTarget.depthTexture as THREE.DepthTexture;
    const sceneDepth = scenePass.renderTarget.depthTexture as THREE.DepthTexture;

    expect(preDepth).toBeTruthy();
    expect(sceneDepth).toBeTruthy();
    // Separate textures: scenePass retains its own depth texture so motion blur / clouds / TRAA stay live and water
    // depth written in scenePass never leaks back into prePass (AO / SSR).
    expect(sceneDepth).not.toBe(preDepth);
    expect(prePass.getTextureNode('depth').value).toBe(preDepth);
    expect(scenePass.getTextureNode('depth').value).toBe(sceneDepth);
    expect((post.nodes.ao as AnyRec).depthNode.value).toBe(preDepth);
    expect((post.nodes.taa as AnyRec).depthNode.value).toBe(sceneDepth);

    expect(prePass.autoClearDepth).toBe(true);
    expect(scenePass.autoClearDepth).toBe(false);

    expect(prePass.contextNode?.getFlowContextData?.()).toMatchObject({ invariant: true });
    expect(scenePass.contextNode?.getFlowContextData?.()).toMatchObject({ invariant: true });
    expect(prePass.contextNode).toBe(scenePass.contextNode);

    // Run one frame through the real prePass -> copy -> pipeline order and verify first-frame depthInitialized flag.
    (post.pipeline as unknown as AnyRec).render = vi.fn(() => { events.push('pipeline'); });
    post.render();

    expect(events).toEqual(['render', 'copy', 'pipeline']);
    expect(updatedTargets).toContain(scenePass.renderTarget);
    expect(rtData(scenePass.renderTarget).depthInitialized).toBe(true);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toEqual({ src: preDepth, dst: sceneDepth, w: 800, h: 450 });
    expect(scenePass.autoClearDepth).toBe(false);
    expect(scenePass.renderTarget.depthTexture).toBe(sceneDepth);

    // Dynamic resize: next frame resizes scenePass to match prePass before copying.
    (renderer as unknown as AnyRec).getDrawingBufferSize = (target: THREE.Vector2) => target.set(1280, 720);
    post.render();
    expect(events).toEqual(['render', 'copy', 'pipeline', 'render', 'copy', 'pipeline']);
    expect(copies).toHaveLength(2);
    expect(copies[1]).toEqual({ src: preDepth, dst: sceneDepth, w: 1280, h: 720 });
    expect(post.pipeline.render).toHaveBeenCalledTimes(2);

    post.dispose();
  });

  it('does not share depth for MSAA 4x, debug views, Phone, or depthOnce: false opt-out', () => {
    const cases: Array<[string, Record<string, unknown>, Record<string, unknown>, boolean]> = [
      ['MSAA 4x', { aa: 'MSAA 4×', ao: true }, {}, true],
      ['normals view', { view: 'normals', ao: true }, {}, true],
      ['depth view', { view: 'depth', ao: false }, {}, true],
      ['wireframe view', { view: 'wireframe', ao: true }, {}, true],
      ['AO only view', { view: 'AO only', ao: true }, {}, true],
      ['Phone preset', { ...PRESETS.Phone, ao: false, ssr: false, giMode: 'off', aa: 'FXAA' }, {}, false],
      ['depthOnce opt-out', { ao: true }, { depthOnce: false }, true],
    ];

    for (const [label, settings, outputOpts, expectPrePass] of cases) {
      const { renderer, copies } = makeStubRenderer(640, 360);
      const post = makePost(renderer, settings, outputOpts);
      const prePass = post.nodes.prePass as AnyRec | null;
      const scenePass = post.scenePass as AnyRec;

      expect(post.nodes.sharedDepth, label).toBe(false);
      expect(scenePass.autoClearDepth, label).toBe(true);
      expect(scenePass.contextNode, label).toBeNull();
      if (expectPrePass) {
        expect(prePass, label).toBeTruthy();
        expect(prePass!.contextNode, label).toBeNull();
        expect(scenePass.renderTarget.depthTexture, label).not.toBe(prePass!.renderTarget.depthTexture);
        prePass!.updateBefore = vi.fn(() => prePass!.setSize(640, 360));
      } else {
        expect(prePass, label).toBeNull();
      }
      (post.pipeline as unknown as AnyRec).render = vi.fn();
      post.render();
      expect(copies, label).toHaveLength(0);
      post.dispose();
    }
  });

  it('disposes both prePass and scenePass depth textures cleanly on dispose()', () => {
    const { renderer } = makeStubRenderer(640, 360);
    const post = makePost(renderer, { ao: true, motionBlur: true });
    const prePass = post.nodes.prePass as AnyRec;
    const scenePass = post.scenePass as AnyRec;
    const preDepth = prePass.renderTarget.depthTexture as THREE.DepthTexture;
    const sceneDepth = scenePass.renderTarget.depthTexture as THREE.DepthTexture;

    const preDispose = vi.spyOn(preDepth, 'dispose');
    const sceneDispose = vi.spyOn(sceneDepth, 'dispose');

    post.dispose();

    expect(scenePass.renderTarget.depthTexture).toBe(sceneDepth);
    expect(prePass.renderTarget.depthTexture).toBe(preDepth);
    expect(preDepth).not.toBe(sceneDepth);
    expect(preDispose).toHaveBeenCalled();
    expect(sceneDispose).toHaveBeenCalled();
  });

  it('moves islandGround StormSea Discard out of colorNode into maskNode so prePassSlim still discards submerged ground', () => {
    const map = loadMap('city');
    const graph = graphFromMap(map);
    const withSea = createIslandGround(map, graph, 'high', null, null, true);
    const withoutSea = createIslandGround(map, graph, 'high', null, null, false);
    const seaMat = withSea.mesh.material as THREE.MeshStandardNodeMaterial;
    const flatMat = withoutSea.mesh.material as THREE.MeshStandardNodeMaterial;

    expect(seaMat.userData.prePassSkipColor).toBe(true);
    expect(seaMat.maskNode).toBeTruthy();
    expect(flatMat.maskNode).toBeNull();

    // Confirm colorNode no longer contains a Discard() call while maskNode carries the StormSea cutout.
    const seen = new Set<unknown>();
    const hasDiscardInFn = (node: unknown): boolean => {
      if (!node || typeof node !== 'object' || seen.has(node)) return false;
      seen.add(node);
      const rec = node as AnyRec;
      if (typeof rec.shaderNode?.jsFunc === 'function' && /\bDiscard\b/.test(rec.shaderNode.jsFunc.toString())) return true;
      for (const k of ['node', 'aNode', 'bNode', 'value', 'nodes']) {
        const v = rec[k];
        if (Array.isArray(v) ? v.some(hasDiscardInFn) : hasDiscardInFn(v)) return true;
      }
      return false;
    };
    expect(hasDiscardInFn(seaMat.colorNode)).toBe(false);

    // Verify prePassSlim preserves maskNode while clearing colorNode during the normals/depth pre-pass.
    installPrePassSlim();
    const savedMask = seaMat.maskNode;
    const savedColor = seaMat.colorNode;
    const proto = THREE.NodeMaterial.prototype as unknown as { setupDiffuseColor(b: THREE.NodeBuilder): void };
    const reads: { mask: unknown[]; color: unknown[] } = { mask: [], color: [] };
    let maskVal: unknown = savedMask;
    let colorVal: unknown = savedColor;
    const proxy = Object.create(THREE.MeshStandardNodeMaterial.prototype) as AnyRec;
    proxy.userData = seaMat.userData;
    proxy.alphaTest = 0;
    proxy.alphaHash = false;
    proxy.alphaTestNode = null;
    proxy.opacityNode = null;
    proxy.vertexColors = false;
    proxy.map = null;
    Object.defineProperty(proxy, 'maskNode', {
      configurable: true,
      get: () => { reads.mask.push(maskVal); return maskVal; },
      set: (v) => { maskVal = v; },
    });
    Object.defineProperty(proxy, 'colorNode', {
      configurable: true,
      get: () => { reads.color.push(colorVal); return colorVal; },
      set: (v) => { colorVal = v; },
    });
    // Also stub the base node discard check so NodeMaterial.setupDiffuseColor reaches `this.maskNode` and `this.colorNode`.
    const origMaskDiscard = (savedMask as unknown as AnyRec).not;
    let maskReadDuringSlim = false;
    let colorDuringMaskCheck: unknown = 'unset';
    (savedMask as unknown as AnyRec).not = () => {
      maskReadDuringSlim = true;
      colorDuringMaskCheck = colorVal;
      return { discard() {} };
    };
    const builder = {
      renderer: { getMRT: () => ({ userData: { slimPrePass: true, needAlbedo: false } }) },
      object: {},
      geometry: { hasAttribute: () => false },
      material: proxy,
      addNode() {},
      addFlow() {},
      addLineFlowCode() {},
    } as unknown as THREE.NodeBuilder;
    try {
      proto.setupDiffuseColor.call(proxy, builder);
    } catch {
      // Three's base setupDiffuseColor continues into diffuseColor/materialColor node helpers after reading maskNode & colorNode.
    } finally {
      (savedMask as unknown as AnyRec).not = origMaskDiscard;
    }
    expect(maskReadDuringSlim || reads.mask.includes(savedMask)).toBe(true);
    // prePassSlim saves `colorNode` first, clears it to null for origDiffuse (so maskNode still runs while colorNode is skipped), then restores it.
    expect(colorDuringMaskCheck === null || reads.color.includes(null)).toBe(true);
    expect(maskVal).toBe(savedMask);
    expect(colorVal).toBe(savedColor);

    const maskNode = savedMask as unknown as AnyRec;
    expect(maskNode.isNode).toBe(true);
    expect(typeof maskNode.shaderNode?.jsFunc).toBe('function');

    withSea.dispose();
    withoutSea.dispose();
  });

  it('re-applies islandPaving depthFunc cleanly on tier swap while keeping Phone at LessDepth with unchanged version', () => {
    const map = loadMap('city');

    // Start on Low (LessDepth), swap to High (LessEqualDepth), idempotent High->High, then back to Phone (LessDepth).
    const lowLook = buildIslandLook(map, { tier: 'low', districtAt: () => 'downtown' });
    const lowPaving = lowLook.group.getObjectByName('island-paving') as THREE.Mesh;
    expect(lowPaving).toBeTruthy();
    const mats = (Array.isArray(lowPaving.material) ? lowPaving.material : [lowPaving.material]) as THREE.MeshStandardNodeMaterial[];
    expect(mats.length).toBeGreaterThan(0);

    for (const m of mats) expect([m.depthWrite, m.depthFunc]).toEqual([true, THREE.LessDepth]);
    const lowVersions = mats.map((m) => m.version);

    lowLook.setTier('high');
    for (let i = 0; i < mats.length; i++) {
      expect(mats[i].depthFunc).toBe(THREE.LessEqualDepth);
      expect(mats[i].version).toBeGreaterThan(lowVersions[i]);
    }
    const highVersions = mats.map((m) => m.version);

    lowLook.setTier('high');
    expect(mats.map((m) => m.version)).toEqual(highVersions);

    lowLook.setTier('phone');
    for (let i = 0; i < mats.length; i++) {
      expect(mats[i].depthFunc).toBe(THREE.LessDepth);
      expect(mats[i].version).toBeGreaterThan(highVersions[i]);
    }
    lowLook.dispose();

    // Built on Phone: starts at LessDepth, stays at LessDepth with unchanged version when setTier('phone') runs.
    const phoneLook = buildIslandLook(map, { tier: 'phone', districtAt: () => 'downtown' });
    const phonePaving = phoneLook.group.getObjectByName('island-paving') as THREE.Mesh;
    const phoneMats = (Array.isArray(phonePaving.material) ? phonePaving.material : [phonePaving.material]) as THREE.MeshStandardNodeMaterial[];
    const phoneVersions = phoneMats.map((m) => m.version);
    for (const m of phoneMats) expect([m.depthWrite, m.depthFunc]).toEqual([true, THREE.LessDepth]);
    phoneLook.setTier('phone');
    expect(phoneMats.map((m) => m.depthFunc)).toEqual(phoneMats.map(() => THREE.LessDepth));
    expect(phoneMats.map((m) => m.version)).toEqual(phoneVersions);
    phoneLook.dispose();

    // Painted paving always stays LessEqualDepth with depthWrite = false across every tier.
    const paintedMats = pavingMaterials({
      city: false, country: true, zones: null, glyph: () => [0, 0, 0, 0, 0, 0, 0], painted: true, phone: true,
    });
    const paintedVersions = paintedMats.map((m) => m.version);
    expect(applyPavingDepthFunc(paintedMats, true, true)).toBe(false);
    expect(applyPavingDepthFunc(paintedMats, true, false)).toBe(false);
    expect(paintedMats.map((m) => [m.depthWrite, m.depthFunc, m.version])).toEqual(
      paintedMats.map((_, i) => [false, THREE.LessEqualDepth, paintedVersions[i]]),
    );
    for (const m of paintedMats) m.dispose();
  });
});
