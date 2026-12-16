/**
 * 6.17.3: latched runtime effects at strength 0 cost (almost) nothing. Refined SSR skips its pyramid, trace and
 * history passes while `active()` is false, and restarts its history when it resumes. (Motion blur's pass shrinks to a
 * 1×1 viewport; the chain's images, timings and "no compile when an effect resumes" are checked on a real GPU:
 * CHANGELOG 6.17.3.)
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import { RefinedSSRNode } from '../src/webgpu/post/ssr';

describe('RefinedSSRNode active gate (6.17.3)', () => {
  const tex = () => texture(new THREE.Texture());
  const make = (on: { v: boolean }) => new RefinedSSRNode({
    color: tex(), depth: tex(), normal: tex(), surface: tex(), camera: new THREE.PerspectiveCamera(),
    projInv: uniform(new THREE.Matrix4()), camWorld: uniform(new THREE.Matrix4()), active: () => on.v,
  });
  it('does no GPU work while inactive, and resets its history when it resumes', () => {
    const on = { v: false };
    const n = make(on);
    let touched = 0;
    const renderer = new Proxy({}, { get: () => { touched++; throw new Error('renderer used'); } });
    expect(n.updateBefore({ renderer } as never)).toBeUndefined();
    expect(touched).toBe(0);
    let resets = 0;
    const h = n.history!;
    const orig = h.reset.bind(h);
    h.reset = () => { resets++; orig(); };
    on.v = true;
    try { n.updateBefore({ renderer } as never); } catch { /* the proxy renderer can't draw */ }
    expect(resets).toBe(1);
  });
});
