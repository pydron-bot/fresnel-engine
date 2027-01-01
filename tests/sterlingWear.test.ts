import { describe, it, expect } from 'vitest';
import * as T from 'three/webgpu';
import { harborWear } from '../examples/curbside-city/streetWear';
import { layHarborWear } from '../examples/curbside-city/streetDecals';
import { islandEnv } from '../examples/curbside-city/island/ubTsl';
import { keys } from '../examples/studio/decals/document';
import port from '../examples/public/assets/curbside/maps/sterling.json';

const packOf = (dispose: () => void) => ({
  atlas: {
    id: 'marks',
    albedo: 'test',
    cols: 6,
    rows: 4,
    entries: keys.map((id, i) => ({ id, col: i % 6, row: Math.floor(i / 6) })),
  },
  albedo: new T.Texture(),
  dispose,
});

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
  it('runs parallel tire pairs through the repair, from the apron and into parked bays', () => {
    const marks = harborWear(port);
    const tracks = marks.filter((m) => m.kind === 'tire_scuff');
    const repairs = marks.filter((m) => m.kind === 'road_patch');
    const crossed = repairs.filter(({ position: [x, y, z], size: [w] }) => {
      const near = tracks.filter(
        (m) =>
          m.position[1] === y &&
          Math.abs(m.position[2] - z) < 0.2 &&
          Math.abs(m.position[0] - x) < 4 &&
          Math.abs(m.angle ?? 0) < 0.04,
      );
      return [-1, 1].every((side) => near.some((m) => side * (m.position[0] - x) + m.size[0] / 2 > w / 2 + 4));
    });
    expect(crossed.length).toBeGreaterThan(repairs.length / 2);
    for (const { x, z } of port.parking.filter((p) => Math.abs(p.z) === 103)) {
      for (const approach of [0.45, 5.5]) {
        expect(
          tracks.some((m) => Math.abs(m.position[0] - (x - approach)) < 0.01 && Math.abs(m.position[2] - z) < 2.1),
        ).toBe(true);
      }
    }
    const loading = tracks.filter((m) => m.position[1] === 0.07);
    expect(loading).toHaveLength(36);
    expect(loading.every((m) => Math.abs(m.angle ?? 0) > 1.5)).toBe(true);
  });
  it('keeps moss at the base of the door, out of the poster', () => {
    for (const m of harborWear(port).filter((m) => m.kind === 'moss')) {
      expect(m.position[1] - m.size[1] * 0.38).toBeGreaterThan(0.29);
      expect(m.position[1] + m.size[1] / 2).toBeLessThan(1.15);
    }
  });
  it('adds spills beside fuel pumps when present', () => {
    const pumps = harborWear({ props: [{ kind: 'gas_pump', x: 10, z: 20 }] });
    expect(pumps.at(-1)).toMatchObject({ kind: 'oil_spots', position: [11.6, 0.07, 20] });
  });
  it('batches every mark, retires once, and leaves the scene empty', async () => {
    let freed = 0;
    const scene = new T.Scene();
    const pack = packOf(() => freed++);
    let pauses = 0;
    const trial = await layHarborWear(scene, port, pack, () => {
      pauses++;
      // (Nothing half made is ever drawn.)
      expect(scene.children).toHaveLength(0);
    });
    expect(pauses).toBeGreaterThan(20);
    expect(trial.stats()).toMatchObject({ count: harborWear(port).length, drawCalls: 2 });
    trial.setWetness(1);
    trial.dispose();
    trial.dispose();
    expect(freed).toBe(1);
    expect(scene.children).toHaveLength(0);
  });
  it('leaves nothing behind where the town is let go on the way', async () => {
    const scene = new T.Scene();
    await expect(
      layHarborWear(
        scene,
        port,
        packOf(() => {}),
        () => Promise.reject(new Error('let go')),
      ),
    ).rejects.toThrow('let go');
    expect(scene.children).toHaveLength(0);
  });
  it('lies under snow, leaves posters on walls, and keeps the motion of the road', async () => {
    const scene = new T.Scene();
    const trial = await layHarborWear(
      scene,
      port,
      packOf(() => {}),
    );
    const [stains, paint] = scene.children[0].children as T.Mesh[];
    expect((stains.material as T.Material).blending).toBe(T.MultiplyBlending);
    expect((stains.material as T.Material).userData.keepSceneVelocity).toBe(true);
    for (const mesh of [stains, paint]) {
      let snow = false;
      const opacity = (mesh.material as T.MeshStandardNodeMaterial).opacityNode as T.Node;
      opacity.traverse((n) => {
        if (n === islandEnv.snow) snow = true;
      });
      expect(snow, mesh.name).toBe(true);
    }
    trial.dispose();
  });
});
