/**
 * 6.17.4: `PerfProbe.textureMemory()` (live GPU textures and their bytes, from three's `info` accounting) and
 * `downscaleImage` (the vehicle decal atlas at 1024 px on Phone / Low). Measured in Curbside on a real GPU:
 * CHANGELOG 6.17.4.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PerfProbe } from '../src/webgpu/core/perfProbe';
import { downscaleImage } from '../src/assets/vehicleGlb';

describe('PerfProbe.textureMemory (6.17.4)', () => {
  it('lists the textures three creates and drops the ones it destroys, largest first', () => {
    const memoryMap = new WeakMap<object, number>();
    const info = {
      memoryMap,
      createTexture(t: THREE.Texture) { memoryMap.set(t, (t.image as { width: number }).width * 100); },
      destroyTexture(t: THREE.Texture) { memoryMap.delete(t); },
    };
    const fake = { backend: {}, _nodes: {}, info } as unknown as Parameters<typeof PerfProbe.attach>[0];
    const probe = PerfProbe.attach(fake, { autoWarmFrames: 1e9 });
    const a = new THREE.Texture({ width: 10, height: 10 }); a.name = 'small';
    const b = new THREE.Texture({ width: 50, height: 20 }); b.name = 'big';
    const rt = new THREE.RenderTarget(30, 30).texture;
    info.createTexture(a); info.createTexture(b); info.createTexture(rt);
    let m = probe.textureMemory();
    expect(m.count).toBe(3);
    expect(m.bytes).toBe(1000 + 5000 + 3000);
    expect(m.renderTargetBytes).toBe(3000);
    expect(m.largest.map((r) => r.name)).toEqual(['big', 'render target', 'small']);
    expect(m.largest[0].size).toBe('50×20 +mips'); // a Texture generates mips by default
    info.destroyTexture(b);
    m = probe.textureMemory();
    expect(m.count).toBe(2);
    expect(m.bytes).toBe(4000);
    probe.detach();
  });
});

describe('downscaleImage (6.17.4)', () => {
  it('scales an image down to fit, keeping its aspect; leaves one that fits alone', () => {
    const drawn: number[][] = [];
    class FakeCanvas {
      constructor(public width: number, public height: number) {}
      getContext() { return { imageSmoothingEnabled: false, imageSmoothingQuality: 'low', drawImage: (_i: unknown, x: number, y: number, w: number, h: number) => drawn.push([x, y, w, h]) }; }
    }
    const g = globalThis as { OffscreenCanvas?: unknown };
    const had = g.OffscreenCanvas;
    g.OffscreenCanvas = FakeCanvas;
    try {
      const t = new THREE.Texture({ width: 2048, height: 1536 });
      const v = t.version;
      expect(downscaleImage(t, 1024)).toBe(true);
      expect((t.image as FakeCanvas).width).toBe(1024);
      expect((t.image as FakeCanvas).height).toBe(768);
      expect(drawn[0]).toEqual([0, 0, 1024, 768]);
      expect(t.version).toBeGreaterThan(v);
      const small = new THREE.Texture({ width: 512, height: 512 });
      expect(downscaleImage(small, 1024)).toBe(false);
    } finally {
      g.OffscreenCanvas = had;
    }
  });
});
