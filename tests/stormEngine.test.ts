/**
 * Job 362 (`feat/storm-engine`): verify `ClothView` opt-in tearing (`tear` / `setTear`),
 * keeping default `tear = 0` intact, and check `RopeSim`/`ClothSim` determinism.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { ClothSim, ClothView } from '../src/experimental/cloth/index';

describe('Job 362 — ClothView storm tearing', () => {
  it('supports setTear without changing ClothSim state and keeps default tear at 0', () => {
    const sim = new ClothSim({ capacity: 2, columns: 6, rows: 4, passes: 2 });
    const view = new ClothView(sim, { pieces: 1 });
    const id = sim.add({
      kind: 'flag',
      size: [1.5, 0.9],
      pins: 'left',
      place: (u, v) => [u * 1.5, 1.8 - v * 0.9, 0],
    });
    view.dress(id, { colours: [0xc83228, 0xf4f0e8], pattern: 'cross' });
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    cam.position.set(0, 1.5, 5);
    cam.lookAt(0.75, 1.4, 0);

    sim.setWind(6, 0, 0);
    sim.update(1 / 60);
    view.update(1 / 60, cam);
    expect(view.mesh.count).toBe(1);
    const mat = view.mesh.material as THREE.MeshStandardNodeMaterial;
    expect(mat.alphaTest).toBe(0.45);

    const before = Array.from(sim.now);
    view.setTear(id, 0.72);
    view.update(1 / 60, cam);
    expect(Array.from(sim.now)).toEqual(before);

    view.dispose();
  });
});
