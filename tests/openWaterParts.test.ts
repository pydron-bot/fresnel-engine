import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { FftWaveCascades, GpuFloaters, KelvinWakeField, ShoreSprayEmitter, WaterOnLens, WaterSpecks } from '../src/experimental';
import { foamKept } from '../src/webgpu/water/fftWaves';

/** Where the waterline crosses the picture at `u`, from the top; NaN where it doesn't. */
const lineAt = (lens: WaterOnLens, u: number): number => {
  const l = lens.line.value;
  return -(l.x * u + l.z) / l.y;
};
const cameraAt = (y: number, look: [number, number, number] = [0, y, -10]): THREE.PerspectiveCamera => {
  const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 100);
  c.position.set(0, y, 0);
  c.lookAt(...look);
  c.updateMatrixWorld();
  return c;
};

describe('WaterOnLens', () => {
  const flat = (): number => 0;

  it('says how deep the eye is and which part of the glass is under', () => {
    const lens = new WaterOnLens({ glass: 0.5 });
    lens.update(0.016, 0, cameraAt(2), flat);
    expect([lens.under, lens.depth]).toEqual([0, 0]);
    lens.update(0.016, 0, cameraAt(-1.5), flat);
    expect([lens.under, lens.depth]).toEqual([1, 1.5]);
    // Level with the water: half and half, the lower half under.
    lens.update(0.016, 0, cameraAt(0), flat);
    expect(lens.under).toBe(1);
    expect(lineAt(lens, 0.5)).toBeCloseTo(0.5, 5);
    const l = lens.line.value;
    expect(l.y * 1 + l.z).toBeLessThan(0);
    expect(l.z).toBeGreaterThan(0);
  });

  it('puts the line where the plane of the water crosses the glass', () => {
    const lens = new WaterOnLens({ glass: 0.5 }), half = 0.5 * Math.tan((25 * Math.PI) / 180);
    lens.update(0.016, 0, cameraAt(0.1), flat);
    expect(lineAt(lens, 0.2)).toBeCloseTo(0.5 + 0.1 / (2 * half), 4);
    // Water that rises to the right of the view (+x) stands higher in the picture there.
    lens.update(0.016, 0, cameraAt(0), (x) => x * 0.2);
    expect(lineAt(lens, 0.9)).toBeLessThan(lineAt(lens, 0.1));
  });

  it('stays finite when it looks straight down, and keeps no drops on the glass under water', () => {
    const lens = new WaterOnLens();
    const down = cameraAt(0.3);
    down.rotation.set(-Math.PI / 2, 0, 0);
    down.updateMatrixWorld();
    lens.update(0.016, 0, down, flat);
    for (const v of lens.line.value.toArray()) expect(Number.isFinite(v)).toBe(true);
    lens.update(0.016, 0, cameraAt(-1), flat);
    const drops = (lens as unknown as { uDrops: { value: number } }).uDrops;
    expect(drops.value).toBe(0);
    lens.update(0.016, 0, cameraAt(1.5), flat);
    expect(drops.value).toBeGreaterThan(0.9);
  });
});

describe('the parts of the open water', () => {
  it('keeps as much foam at 30 frames a second as at 120', () => {
    expect(foamKept(1 / 30)).toBeCloseTo(foamKept(1 / 120) ** 4, 10);
    expect(foamKept(-1)).toBe(1);
    // After a pause in the background the foam is old, not gone in one step beyond a quarter of a second.
    expect(foamKept(60)).toBe(foamKept(0.25));
  });

  it('turns the short waves with the wind', () => {
    const fft = new FftWaveCascades({ windAngle: 30 });
    fft.setWindAngle(120);
    expect(fft.uTurn.value.x).toBeCloseTo(0, 6);
    expect(Math.abs(fft.uTurn.value.y)).toBeCloseTo(1, 6);
    fft.setWindAngle(30);
    expect(fft.uTurn.value.x).toBeCloseTo(1, 6);
    fft.dispose();
  });

  it('puts floaters only where they are allowed, and fewer when there is no room', () => {
    const some = new GpuFloaters({ count: 60, minRadius: 5, maxRadius: 40, allowAt: (x) => x > 0 });
    let seen = 0;
    for (const m of some.meshes) {
      const at = m.geometry.getAttribute('aFloater');
      for (let i = 0; i < m.count; i++, seen++) expect(at.getX(i)).toBeGreaterThan(0);
    }
    expect(seen).toBe(60);
    const none = new GpuFloaters({ count: 60, allowAt: () => false });
    expect(none.meshes.reduce((n, m) => n + m.count, 0)).toBe(0);
    some.dispose();
    none.dispose();
  });

  it('lets spray come down again, and frees what it made', () => {
    const spray = new ShoreSprayEmitter([], 32);
    spray.burst(0, 0, 0, 1, 0, 12, 1);
    expect(spray.active).toBeGreaterThan(0);
    for (let i = 0; i < 400; i++) spray.update(1 / 60, i / 60, 0);
    expect(spray.active).toBe(0);
    const gone = vi.fn();
    spray.mesh.geometry.addEventListener('dispose', gone);
    spray.dispose();
    expect(gone).toHaveBeenCalled();
    const specks = new WaterSpecks(8);
    specks.update(1, true, 3, new THREE.Color(1, 1, 1));
    expect(specks.mesh.visible).toBe(true);
    specks.dispose();
  });

  it('leaves the water flat behind a boat that lies still', () => {
    const wake = new KelvinWakeField(120, 128);
    const boat = { x: 0, z: 0, yaw: 0, speed: 0, length: 10, beam: 3 };
    wake.update(boat, 1);
    expect(wake.sampleHeight(0, -12)).toBeCloseTo(0, 5);
    wake.update({ ...boat, speed: 11 }, 1);
    let most = 0;
    for (let z = -50; z < 0; z += 0.7) for (let x = -14; x <= 14; x += 1.4) most = Math.max(most, Math.abs(wake.sampleHeight(x, z)));
    expect(most).toBeGreaterThan(0.05);
    expect(most).toBeLessThan(1.5);
    wake.dispose();
  });

  it('knows what water it is in: a lagoon is clear, a murky coast is greener and thicker', () => {
    const lens = new WaterOnLens(), k = lens.kind.value;
    lens.setWaterType('lagoon');
    expect([k.x, k.y, k.z, k.w].every((v) => Math.abs(v - 1) < 1e-6)).toBe(true);
    lens.setWaterType('murkyCoast');
    expect(k.w).toBeGreaterThan(2);
    expect(k.y).toBeGreaterThan(k.z);
    expect(k.y).toBeLessThan(1);
  });
});
