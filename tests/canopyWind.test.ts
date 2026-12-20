import * as T from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CanopyWind, canopyFlex } from '../src/experimental/canopyWind';
import { compileNodeMaterial } from './fixtures/nodeShaders';

describe('Canopy wind', () => {
  it('pins trunks, planters and pots, then increases deflection towards the tips', () => {
    for (const [kind, height, base] of [
      ['palm', 8, 1],
      ['planter', 4, 0.84],
      ['potted_plant', 1.2, 0.58],
    ] as const) {
      expect(canopyFlex(kind, base, height)).toBe(0);
      const tip = canopyFlex(kind, height, height);
      expect(tip).toBeGreaterThan(0);
      expect(tip).toBeLessThanOrEqual(1.2);
      expect(canopyFlex(kind, (height + base) / 2, height)).toBeLessThan(tip);
    }
  });
  it('uses the existing instances without moving shared street hardware or changing draw counts', () => {
    const scene = new T.Scene(),
      group = new T.Group();
    scene.add(group);
    const paint = new T.MeshStandardNodeMaterial();
    const make = (kind: string) => {
      const mesh = new T.InstancedMesh(new T.BoxGeometry(1, 6, 1).translate(0, 3, 0), paint, 2);
      mesh.userData.propKind = kind;
      group.add(mesh);
      return mesh;
    };
    const palm = make('palm'),
      planter = make('planter'),
      lamp = make('streetlamp');
    const wind = new CanopyWind();
    wind.attach(group);
    wind.attach(group);
    expect(wind.stats.batches).toBe(2);
    expect(lamp.material).toBe(paint);
    expect(paint.positionNode).toBeNull();
    expect(palm.material).toBe(planter.material);
    expect(group.children).toHaveLength(3);
    for (const lang of ['glsl', 'wgsl'] as const) {
      const shader = compileNodeMaterial(palm, scene, new T.PerspectiveCamera(), lang);
      expect(shader.vertex).toContain('canopyFlex');
    }
    wind.update(2, 0, 0);
    expect(wind.stats).toMatchObject({ time: 2, x: 0, z: 0 });
    wind.update(3, -120, 90);
    const { x, z } = wind.stats;
    expect(Math.hypot(x, z)).toBeLessThanOrEqual(1);
    expect(x / z).toBeCloseTo(-4 / 3);
    expect(palm.instanceMatrix.version).toBe(0);
  });
});
