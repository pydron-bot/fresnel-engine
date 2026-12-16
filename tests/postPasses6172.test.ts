/**
 * 6.17.2 post chain: FSR 1 without its EASU stage after FXAA / SMAA (src/webgpu/post/cameraOptics.ts Fsr1Node). At
 * the drawing buffer's own size EASU only re-smooths the AA's edges; skipping it removes a full-screen pass. The images
 * and timings are checked on a real GPU (scripts/post-pass-probe.mjs, CHANGELOG 6.17.2).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import { Fsr1Node } from '../src/webgpu/post/cameraOptics';

function fakeRenderer() {
  const targets: unknown[] = [];
  const r: Record<string, unknown> = {
    toneMapping: 0, toneMappingExposure: 1, outputColorSpace: 'srgb', autoClear: true,
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(998, 561),
    getRenderTarget: () => null, setRenderTarget: (t: unknown) => { targets.push(t); },
    getMRT: () => null, setMRT: () => {}, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => {},
    getClearDepth: () => 1, getClearStencil: () => 0, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    getPixelRatio: () => 1, setPixelRatio: () => {}, getSize: (v: THREE.Vector2) => v.set(998, 561), setSize: () => {},
    getViewport: (v: THREE.Vector4) => v, setViewport: () => {}, getScissor: (v: THREE.Vector4) => v, setScissor: () => {},
    getScissorTest: () => false, setScissorTest: () => {}, getRenderObjectFunction: () => null, setRenderObjectFunction: () => {},
    render: () => {}, xr: { enabled: false }, shadowMap: { enabled: false },
  };
  return { r, targets };
}

describe('Fsr1Node (6.17.2)', () => {
  const src = texture(new THREE.Texture());
  it('with EASU: renders the EASU pass before the frame', () => {
    const { r, targets } = fakeRenderer();
    const n = new Fsr1Node(src, uniform(0.5), false, true);
    try { n.updateBefore({ renderer: r } as never); } catch { /* the fake renderer can't draw the quad */ }
    expect(targets.some((t) => (t as THREE.RenderTarget)?.isRenderTarget)).toBe(true);
  });
  it('without EASU: no pass of its own (RCAS samples the source)', () => {
    const { r, targets } = fakeRenderer();
    const n = new Fsr1Node(src, uniform(0.5), false, false);
    n.updateBefore({ renderer: r } as never);
    expect(targets.some((t) => (t as THREE.RenderTarget)?.isRenderTarget)).toBe(false);
  });
  it('the analysis view keeps EASU', () => {
    const { r, targets } = fakeRenderer();
    const n = new Fsr1Node(src, uniform(0.5), true, false);
    try { n.updateBefore({ renderer: r } as never); } catch { /* */ }
    expect(targets.some((t) => (t as THREE.RenderTarget)?.isRenderTarget)).toBe(true);
  });
});
