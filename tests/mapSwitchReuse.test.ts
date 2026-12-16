/**
 * What a map switch in the same page reuses: procedural textures baked once a page (`core/bakeOnce.ts`) and shader
 * code that comes out the same from build to build (`core/stableShaders.ts`, checked in the browser by
 * scripts/crossing-probe.mjs; here only that it finds what it patches in this three).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { bakeOnce, clearBakedTextures } from '../src/webgpu/core/bakeOnce';
import { installStableShaderCode } from '../src/webgpu/core/stableShaders';

describe('bakeOnce', () => {
  it('bakes once and hands out a texture of its own on the same pixels each time', () => {
    clearBakedTextures();
    let bakes = 0;
    const bake = () => {
      bakes++;
      const t = new THREE.DataTexture(new Uint8Array(4 * 4 * 4).fill(7), 4, 4);
      t.wrapS = THREE.RepeatWrapping;
      t.name = 'test';
      return t;
    };
    const a = bakeOnce('t', bake);
    const b = bakeOnce('t', bake);
    expect(bakes).toBe(1);
    expect(a).not.toBe(b);
    expect(a.source).toBe(b.source);
    expect(b.image.data?.[0]).toBe(7);
    expect(b.wrapS).toBe(THREE.RepeatWrapping);
    expect(b.name).toBe('test');
    // A world freeing its copy leaves the next one's whole.
    a.dispose();
    expect(bakeOnce('t', bake).image.data?.length).toBe(64);
    expect(bakeOnce('other', bake)).toBeInstanceOf(THREE.DataTexture);
    expect(bakes).toBe(2);
  });

  it('keeps 3D textures 3D', () => {
    clearBakedTextures();
    const v = bakeOnce('vol', () => new THREE.Data3DTexture(new Uint8Array(2 * 2 * 2 * 4), 2, 2, 2));
    expect(v).toBeInstanceOf(THREE.Data3DTexture);
    expect(v.image.depth).toBe(2);
  });
});

describe('installStableShaderCode', () => {
  it("finds three's WGSL builder internals it patches", () => {
    expect(installStableShaderCode()).toBe(true);
    // Idempotent.
    expect(installStableShaderCode()).toBe(true);
    const proto = (THREE as unknown as { WGSLNodeBuilder: { prototype: Record<string, unknown> } }).WGSLNodeBuilder.prototype;
    for (const k of ['getUniformFromNode', 'buildCode', 'build']) expect(typeof proto[k]).toBe('function');
  });
});
