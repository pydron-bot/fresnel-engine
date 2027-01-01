import { describe, it, expect } from 'vitest';
import * as T from 'three/webgpu';
import { harborWear } from '../examples/curbside-city/streetWear';
import { installSterlingDecalTrial } from '../examples/curbside-city/streetDecals';
import { keys } from '../examples/studio/decals/document';
import port from '../examples/public/assets/curbside/maps/sterling.json';

describe('Sterling working harbor', () => {
  it('uses Studio entries, keeps road patches inside lanes and leaves crossings clear', () => {
    const marks = harborWear(port);
    expect(marks).toEqual(harborWear(port));
    expect(new Set(marks.map((m) => m.id)).size).toBe(marks.length);
    for (const m of marks) {
      expect(keys).toContain(m.kind);
      const [x, y, z] = m.position;
      if (y !== 0.072) continue;
      const [w, h] = m.size,
        a = m.angle ?? 0;
      const extent = (w * Math.abs(Math.sin(a)) + h * Math.abs(Math.cos(a))) / 2;
      const mid = Math.abs(Math.abs(z) - 95);
      expect(mid - extent, m.id).toBeGreaterThan(0.2);
      expect(mid + extent, m.id).toBeLessThan(6.9);
      for (const j of [-300, -140, 0, 140, 300])
        expect(Math.abs(x - j) - Math.hypot(w, h) / 2, m.id).toBeGreaterThan(13);
    }
  });
  it('adds spills beside fuel pumps when present', () => {
    const pumps = harborWear({ props: [{ kind: 'gas_pump', x: 10, z: 20 }] });
    expect(pumps.at(-1)).toMatchObject({ kind: 'oil_spots', position: [11.6, 0.07, 20] });
  });
  it('batches every mark, retires once, and leaves the scene empty', () => {
    let freed = 0;
    const scene = new T.Scene();
    const pack = {
      atlas: {
        id: 'marks',
        albedo: 'test',
        cols: 6,
        rows: 4,
        entries: keys.map((id, i) => ({ id, col: i % 6, row: Math.floor(i / 6) })),
      },
      albedo: new T.Texture(),
      dispose() {
        freed++;
      },
    };
    const trial = installSterlingDecalTrial(scene, port, pack);
    expect(trial.stats()).toMatchObject({ count: harborWear(port).length, drawCalls: 2 });
    trial.setWetness(1);
    trial.dispose();
    trial.dispose();
    expect(freed).toBe(1);
    expect(scene.children).toHaveLength(0);
  });
});
