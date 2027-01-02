import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { estimateTextureBytes, PerfProbe } from '../src/webgpu/core/perfProbe';

describe('Job 435 — cached texture size estimate without private three API', () => {
  it('computes accurate byte counts across formats, mips, and 3D textures', () => {
    const rgba8 = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType);
    expect(estimateTextureBytes(rgba8, { width: 4, height: 4, depth: 1, levels: 1 })).toBe(64);
    expect(estimateTextureBytes(rgba8, { width: 4, height: 4, depth: 1, levels: 3 })).toBe(64 + 16 + 4);

    const bone = new THREE.DataTexture(new Float32Array(8 * 8 * 4), 8, 8, THREE.RGBAFormat, THREE.FloatType);
    expect(estimateTextureBytes(bone, { width: 8, height: 8, depth: 1, levels: 1 })).toBe(1024);

    const r16f = new THREE.DataTexture(new Uint16Array(16 * 16), 16, 16, THREE.RedFormat, THREE.HalfFloatType);
    expect(estimateTextureBytes(r16f, { width: 16, height: 16, depth: 1, levels: 1 })).toBe(512);

    const tex3d = new THREE.Data3DTexture(new Uint8Array(4 * 4 * 4 * 4), 4, 4, 4);
    tex3d.format = THREE.RGBAFormat;
    tex3d.type = THREE.UnsignedByteType;
    expect(estimateTextureBytes(tex3d, { width: 4, height: 4, depth: 4, levels: 2 })).toBe(256 + 32);
  });

  it('invalidates cached size when dimensions or format change', () => {
    const tex = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4, THREE.RGBAFormat, THREE.UnsignedByteType);
    expect(estimateTextureBytes(tex, { width: 4, height: 4, depth: 1, levels: 1 })).toBe(64);
    expect(estimateTextureBytes(tex, { width: 8, height: 4, depth: 1, levels: 1 })).toBe(128);
    tex.type = THREE.FloatType;
    expect(estimateTextureBytes(tex, { width: 8, height: 4, depth: 1, levels: 1 })).toBe(512);
  });

  it('never calls private info._getTextureMemorySize and records real uploadBytes in PerfProbe', () => {
    const spy = vi.fn(() => {
      throw new Error('should never be called');
    });
    const tex = new THREE.DataTexture(new Float32Array(3 * 254 * 4), 3, 254, THREE.RGBAFormat, THREE.FloatType);
    const backend = {
      updateTexture: (_t: THREE.Texture, _opts: { width: number; height: number; depth: number; levels: number }) => {},
    };
    const fake = { backend, _nodes: {}, info: { _getTextureMemorySize: spy } } as unknown as Parameters<typeof PerfProbe.attach>[0];
    const probe = PerfProbe.attach(fake, { autoWarmFrames: 1e9, hitchThresholdMs: 0 });
    probe.beginFrame();
    backend.updateTexture(tex, { width: 3, height: 254, depth: 1, levels: 1 });
    backend.updateTexture(tex, { width: 3, height: 254, depth: 1, levels: 1 });
    probe.endFrame();
    expect(spy).not.toHaveBeenCalled();
    expect(probe.hitches.length).toBeGreaterThanOrEqual(0);
    // Access latest uploadBytes via internal window check when hitchThresholdMs=0
    const win = (probe as unknown as { win: { uploadBytes: number } }).win;
    expect(win.uploadBytes).toBe(3 * 254 * 16 * 2);
    probe.detach();
  });
});
