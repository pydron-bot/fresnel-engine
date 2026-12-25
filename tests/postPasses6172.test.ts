/**
 * 6.17.2 post chain: FSR 1 without its EASU stage after FXAA / SMAA (src/webgpu/post/cameraOptics.ts Fsr1Node). At
 * the drawing buffer's own size EASU only re-smooths the AA's edges; skipping it removes a full-screen pass. The images
 * and timings are checked on a real GPU (scripts/post-pass-probe.mjs, CHANGELOG 6.17.2).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import { Fsr1Node } from '../src/webgpu/post/cameraOptics';
import { rcasLobe } from '../src/webgpu/post/rcasLobe';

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

describe('rcasLobe: how far a pixel may be sharpened', () => {
  const m = { min: Math.min, max: Math.max, add: (a: number, b: number) => a + b, mul: (a: number, b: number) => a * b, div: (a: number, b: number) => a / b, of: (v: number) => v };
  const PEAK = -0.22;
  const sharpen = (e: number, r: number[]) => {
    const w = Math.min(0, Math.max(PEAK, rcasLobe(m, e, r[0], r[1], r[2], r[3])));
    return (e + w * (r[0] + r[1] + r[2] + r[3])) / (1 + 4 * w);
  };

  it('never past black or white, whatever stands next to it', () => {
    const v = [0, 0.02, 0.25, 0.5, 0.75, 0.95, 1];
    for (const e of v) for (const a of v) for (const b of v) for (const c of v) for (const d of v) {
      const out = sharpen(e, [a, b, c, d]);
      expect(out).toBeGreaterThan(-1e-3);
      expect(out).toBeLessThan(1 + 1e-3);
    }
  });

  it('leaves a nearly white pixel on a dark edge alone, and still sharpens the middle greys', () => {
    expect(sharpen(0.97, [0.97, 0.97, 0.97, 0.1])).toBeLessThan(1);
    expect(sharpen(0.6, [0.4, 0.5, 0.5, 0.5])).toBeGreaterThan(0.7);
  });
});
