/** Storm Rescue's lights in the eye (`external/storm-rescue/src/flares.ts`), without a renderer. */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { Glare } from '../external/storm-rescue/src/flares';
import { TIERS } from '../external/storm-rescue/src/tiers';

const lamp = (x: number, z: number, level: number) => ({ position: new THREE.Vector3(x, 4, z), color: new THREE.Color(1, 0.5, 0.2), level: () => level });

function scene() {
  const world = {
    sheet: null, lightAt: new THREE.Vector3(0, 40, -300), beamYaw: 0, lightLevel: 1, dusk: 1, lampSpots: [] as ReturnType<typeof lamp>[],
    now: { sea: 0.2, rain: 0, hour: 19, lightning: 0 }, sky: { cloudSystem: null, sunDir: new THREE.Vector3(0, -1, 0), sunColor: new THREE.Color(1, 0.8, 0.6) },
  };
  const boat = { searchlight: { at: new THREE.Vector3(0, 3, -30), dir: new THREE.Vector3(0, 0, -1), on: 0 } };
  const setLateLayer = vi.fn(), glare = new Glare({ setLateLayer } as never, world as never, TIERS.phone);
  const camera = new THREE.PerspectiveCamera(56, 2, 0.55, 4200);
  camera.position.set(0, 3, 0);
  camera.lookAt(0, 20, -300);
  /** Brightest glow this frame, once what was there before has died down. */
  const look = (calm = false): number => {
    for (let i = 0; i < 40; i++) glare.update(1 / 60, camera, world as never, boat as never, calm);
    return Math.max(0, ...Array.from({ length: glare.lens.drawn }, (_, i) => glare.lens.quadAt(i)).filter((q) => q.shape === 0).map((q) => q.r));
  };
  return { world, boat, glare, look, setLateLayer };
}

describe('Storm Rescue: glare', () => {
  it('the lighthouse: nothing until its beam comes round, then all of it, then nothing', () => {
    const { world, look, glare, setLateLayer } = scene();
    expect(setLateLayer).toHaveBeenCalledWith(glare.lens);
    const at = (deg: number) => ((world.beamYaw = (deg * Math.PI) / 180), look());
    const sweep = [-40, -12, -6, 0, 6, 12, 40].map(at);
    expect(sweep[0]).toBe(0);
    expect(sweep[6]).toBe(0);
    expect(sweep[3]).toBeGreaterThan(sweep[2] * 1.3);
    expect(sweep[2]).toBeGreaterThan(sweep[1] * 2);
    expect(sweep[4]).toBeCloseTo(sweep[2], 5);
    world.lightLevel = 0;
    expect(at(0)).toBe(0);
  });

  it('the sun when the weather lets it', () => {
    const { world, look } = scene();
    world.lightLevel = 0;
    world.sky.sunDir.set(0.1, 0.12, -1).normalize();
    const clear = look();
    expect(clear).toBeGreaterThan(0.2);
    world.now.rain = 0.3;
    expect(look()).toBeLessThan(clear * 0.7);
    world.now.rain = 0.9;
    expect(look()).toBe(0);
  });

  it('far from the harbour the lamps\' layer rests', () => {
    const { world, look, glare } = scene();
    world.lightLevel = 0;
    world.lampSpots.push(lamp(0, -60, 1.1));
    look();
    expect(glare.lens.active).toBe(true);
    world.lampSpots[0] = lamp(0, -100, 1.1);
    look();
    expect(glare.lens.active).toBe(false);
  });

  it('the searchlight only when it points here; a distress flare far over any lamp', () => {
    const { world, boat, look } = scene();
    world.lightLevel = 0;
    boat.searchlight.on = 1;
    expect(look()).toBe(0);
    boat.searchlight.dir.set(0, 0, 1);
    expect(look()).toBeGreaterThan(0.2);
    boat.searchlight.on = 0;
    world.lampSpots.push(lamp(0, -40, 1.1));
    const one = look();
    world.lampSpots.push(lamp(5, -120, 7));
    expect(one).toBeGreaterThan(0);
    expect(look()).toBeGreaterThan(one * 2);
  });
});
