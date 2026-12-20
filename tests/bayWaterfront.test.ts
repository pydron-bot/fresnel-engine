import { describe, expect, it } from 'vitest';
import { Scene, Vector3 } from 'three/webgpu';
import { buildProbe } from '../src/webgpu';
import { beacon } from '../examples/bay/beacon';
import { district } from '../examples/bay/district';
import { limewash } from '../examples/bay/finishes';
import { quayProbe } from '../examples/bay/quayProbe';
import { views, waterfrontView } from '../examples/bay/waterfront';

describe('North Quay', () => {
  it('switches off the sweeping light by day and releases the tower', () => {
    const scene = new Scene();
    const tower = beacon(scene, true);
    const beam = scene.children[0].children.at(-1)!;
    tower.update(2, 1, 1);
    expect(beam.visible).toBe(false);
    const angle = beam.rotation.y;
    tower.update(3, 0, 0);
    expect(beam.visible).toBe(true);
    expect(beam.rotation.y).not.toBe(angle);
    tower.dispose();
    expect(scene.children).toHaveLength(0);
  });
  it.each(views)('frames %s in portrait and keeps the orbit above ground', (id) => {
    const car = { x: 1, z: 4.15, yaw: Math.PI / 2 };
    const view = waterfrontView(id, car);
    const p = new Vector3();
    view.position(p, 2);
    const r = p.distanceTo(view.target);
    view.position(p, 0.55);
    expect(p.distanceTo(view.target)).toBeGreaterThanOrEqual(r - 1e-6);
    for (let i = 0; i < 48; i++) {
      view.orbit(Math.PI / 24, 0.2);
      view.position(p, 0.55);
      expect(p.y).toBeGreaterThan(0.379);
      if (id === 'coupe') expect(p.z).toBeLessThanOrEqual(5.501);
    }
    if (id === 'coupe') {
      car.x = 32;
      view.position(p, 2);
      expect(view.target.x).toBe(32);
    }
  });
  it.each([true, false])('sizes the capture and limewash for phone=%s', (phone) => {
    const probe = quayProbe(district(), phone);
    expect(probe.size).toBe(phone ? 64 : 128);
    probe.dispose();
    const finish = limewash(phone);
    const { width, data } = finish.image;
    if (!data) throw new Error('Missing limewash pixels');
    expect(width).toBe(phone ? 128 : 256);
    expect(finish.generateMipmaps).toBe(true);
    expect(data[0]).toBeLessThan(data[width * width * 2]);
    finish.dispose();
  });
  it('rejects unsupported face sizes before allocating the cube', () => {
    expect(() => buildProbe({ scene: new Scene(), home: new Vector3(), hide: [], size: 96 as 64 })).toThrow(
      RangeError,
    );
  });
});
