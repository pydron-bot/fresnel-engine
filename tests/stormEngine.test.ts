/**
 * Job 406 (`feat/storm-engine-3`) regression tests — every test fails without its corresponding fix:
 *  1. Storm Rescue shore spray barriers sit in surging water outside the rock and actually emit spray at storm strength.
 *  2. Default `ClothView` (`tear` omitted) leaves `alphaTest === 0` and `opacityNode === null`; `tear: true` avoids `smoothstep(1, 1, x)`.
 *  3. Wreck sail & `poseWreck()` hide/sink cleanly once `setWreck(true)` is called (Reload/Continue from `adrift`/`edda`).
 *  4. Rescue line attaches only to unboarded people in the water, never people stepping ashore.
 *  5. `?next=0` keeps `StormRigging` (`Rope*`/`Cloth*`) and `ShoreSprayEmitter` out of static imports of `game.ts` / `world.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { ClothSim, ClothView } from '../src/experimental/cloth/index';
import { ShoreSprayEmitter } from '../src/webgpu/water/breakerFoam';
import { StormSea } from '../src/webgpu/water/stormSea';
import * as L from '../external/storm-rescue/src/layout';
import { WIND_ANGLE } from '../external/storm-rescue/src/wind';
import { stormSprayBarriers } from '../external/storm-rescue/src/world';
import { shouldAttachRescueLine } from '../external/storm-rescue/src/rigging';

describe('Job 406 — Storm Rescue fixes', () => {
  it('leaves default ClothView shader untouched (alphaTest=0, opacityNode=null) and enables tear only with tear:true', () => {
    const sim = new ClothSim({ capacity: 2, columns: 6, rows: 4, passes: 2 });
    const plainView = new ClothView(sim, { pieces: 1 });
    const plainMat = plainView.mesh.material as THREE.MeshStandardNodeMaterial;
    expect(plainMat.alphaTest).toBe(0);
    expect(plainMat.opacityNode).toBeNull();
    plainView.dispose();

    const tornView = new ClothView(sim, { pieces: 1, tear: true });
    const id = sim.add({
      kind: 'flag',
      size: [1.5, 0.9],
      pins: 'left',
      place: (u, v) => [u * 1.5, 1.8 - v * 0.9, 0],
    });
    tornView.dress(id, { colours: [0xc83228, 0xf4f0e8], pattern: 'cross' });
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    cam.position.set(0, 1.5, 5);
    cam.lookAt(0.75, 1.4, 0);
    sim.setWind(6, 0, 0);
    sim.update(1 / 60);
    tornView.update(1 / 60, cam);
    const tornMat = tornView.mesh.material as THREE.MeshStandardNodeMaterial;
    expect(tornMat.alphaTest).toBe(0.45);
    expect(tornMat.opacityNode).not.toBeNull();

    const before = Array.from(sim.now);
    tornView.setTear(id, 0.72);
    tornView.update(1 / 60, cam);
    expect(Array.from(sim.now)).toEqual(before);
    tornView.dispose();

    const clothSrc = readFileSync(resolve('src/experimental/cloth/view.ts'), 'utf8');
    expect(clothSrc).not.toContain('smoothstep(float(1.0).sub(tearAmt.mul(0.72)), 1.0');
  });

  it('places breakwater and sea-stack barriers in surging water so spray really fires at storm strength', () => {
    const sea = new StormSea({ windAngle: WIND_ANGLE, depthAt: L.seaDepthAt, shelterAt: L.shelterAt, coastSize: L.MAP_SIZE });
    sea.state = 0.85;
    const tmp = { height: 0, normal: new THREE.Vector3(), foam: 0 };
    const barriers = stormSprayBarriers();
    expect(barriers.length).toBeGreaterThanOrEqual(20);
    const spray = new ShoreSprayEmitter(barriers, 160);
    spray.setWaveSampler((x, z) => sea.sample(x, z, tmp).height, 0);

    let peakActive = 0;
    for (let i = 0; i < 600; i++) {
      sea.time = i / 60;
      spray.update(1 / 60, sea.time, sea.state);
      if (spray.active > peakActive) peakActive = spray.active;
    }
    expect(peakActive).toBeGreaterThan(0);
    spray.dispose();
  });

  it('attaches the rescue line only to unboarded people in the water, never people stepping ashore', () => {
    expect(shouldAttachRescueLine({ boarded: false, doing: 'swim', float: {}, y: 0.1 })).toBe(true);
    expect(shouldAttachRescueLine({ boarded: false, doing: 'hang', float: {}, y: 0.6 })).toBe(true);
    expect(shouldAttachRescueLine({ boarded: false, doing: 'move', float: {}, y: 0.8 })).toBe(true);
    expect(shouldAttachRescueLine({ boarded: true, doing: 'move', float: null, y: L.JETTY.deck })).toBe(false);
    expect(shouldAttachRescueLine({ boarded: false, doing: 'move', float: null, y: L.JETTY.deck })).toBe(false);
    expect(shouldAttachRescueLine({ boarded: true, doing: 'hang', float: {}, y: 0.6 })).toBe(false);
  });

  it('updates wreck transform even once gone and lazily imports rigging & spray behind ?next=1', () => {
    const worldSrc = readFileSync(resolve('external/storm-rescue/src/world.ts'), 'utf8');
    const gameSrc = readFileSync(resolve('external/storm-rescue/src/game.ts'), 'utf8');
    const rigSrc = readFileSync(resolve('external/storm-rescue/src/rigging.ts'), 'utf8');

    // `poseWreck` must NOT return early before moving `this.wreck.position`.
    const poseIdx = worldSrc.indexOf('private poseWreck()');
    const poseBody = worldSrc.slice(poseIdx, poseIdx + 600);
    expect(poseBody.indexOf('this.wreck.position.set')).toBeGreaterThan(-1);
    expect(poseBody.indexOf('if (!this.wreck.visible) return;')).toBe(-1);

    // `?next=0` must never statically import StormRigging or ShoreSprayEmitter.
    expect(gameSrc).not.toMatch(/^import\s+\{\s*StormRigging\s*\}\s+from\s+'\.\/rigging'/m);
    expect(gameSrc).toMatch(/await import\('\.\/rigging'\)/);
    expect(worldSrc).not.toMatch(/^import\s+\{[^}]*\bShoreSprayEmitter\b[^}]*\}\s+from/m);
    expect(worldSrc).toMatch(/^import\s+type\s+\{[^}]*\bShoreSprayEmitter\b[^}]*\}\s+from/m);
    expect(worldSrc).toMatch(/await import\('fresnel-engine\/experimental'\)/);
    // Rigging passes tear: true and places mooring after boat.place().
    expect(rigSrc).toContain('tear: true');
    expect(rigSrc).toContain('syncWreckSail()');
    expect(gameSrc.indexOf('this.boat.place(L.START, 0.5)')).toBeLessThan(gameSrc.indexOf('attachRigging'));
  });
});
