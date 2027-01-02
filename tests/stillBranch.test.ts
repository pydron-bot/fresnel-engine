import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { keepStill, thisMoved } from '../src/core/stillBranch';

const at = (o: THREE.Object3D): number[] => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).toArray();
/** A town with 20 houses of 3 parts, a door that swings by itself, and a lamp. */
const town = () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), lamp = new THREE.Group(), bulb = new THREE.Mesh(), door = new THREE.Group();
  for (let i = 0; i < 20; i++) { const house = new THREE.Group(); house.position.x = i * 10; house.add(new THREE.Mesh(), new THREE.Mesh()); root.add(house); }
  lamp.position.set(5, 0, 5); bulb.position.y = 4; lamp.add(bulb); door.name = 'door'; root.add(lamp, door); scene.add(root);
  return { scene, root, lamp, bulb, door };
};
const walked = (scene: THREE.Scene): number => { const s = vi.spyOn(THREE.Object3D.prototype, 'updateMatrixWorld'); scene.updateMatrixWorld(); const n = s.mock.calls.length; s.mockRestore(); return n; };

describe('branches that stand still', () => {
  it('are not walked, and what moves in them is', () => {
    const { scene, root, door, bulb } = town(), before = walked(scene);
    const branch = keepStill(root, { moves: (o) => o.name === 'door' });
    expect(before).toBeGreaterThan(64);
    expect(walked(scene)).toBe(2); // the scene and the door
    expect(at(bulb)).toEqual([5, 4, 5]);
    door.position.x = 3;
    scene.updateMatrixWorld();
    expect(at(door)).toEqual([3, 0, 0]);
    expect(branch.counts).toEqual({ still: 63, moving: 1 });
  });

  it('take a word when something in them was moved, for all that hangs on it', () => {
    const { scene, root, lamp, bulb } = town(), branch = keepStill(root);
    lamp.position.x = 50;
    scene.updateMatrixWorld();
    expect(at(bulb)).toEqual([5, 4, 5]);
    expect(branch.stray()).toEqual([lamp]);
    thisMoved(lamp);
    scene.updateMatrixWorld();
    expect(at(bulb)).toEqual([50, 4, 5]);
    expect(branch.stray()).toEqual([]);
    const s = vi.spyOn(THREE.Object3D.prototype, 'updateMatrixWorld');
    scene.updateMatrixWorld();
    expect(s).toHaveBeenCalledTimes(1 + branch.counts.moving);
    s.mockRestore();
  });

  it('follow what they hang on', () => {
    const { scene, root, bulb } = town();
    keepStill(root);
    scene.position.y = 7;
    scene.updateMatrixWorld();
    expect(at(bulb)).toEqual([5, 11, 5]);
    root.position.x = 1;
    thisMoved(root);
    scene.updateMatrixWorld();
    expect(at(bulb)).toEqual([6, 11, 5]);
  });

  it('walk what is added later, and let go of what is taken out', () => {
    const { scene, root, lamp, bulb } = town(), branch = keepStill(root), bird = new THREE.Object3D();
    lamp.add(bird);
    bird.position.y = 9;
    scene.updateMatrixWorld();
    expect(at(bird)).toEqual([5, 9, 5]);
    root.remove(lamp);
    scene.add(lamp);
    lamp.position.x = 2;
    scene.updateMatrixWorld();
    expect([at(bulb), at(bird)]).toEqual([[2, 4, 5], [2, 9, 5]]);
    thisMoved(bulb); // anybody may say it, also for a thing in no branch
    branch.release();
    root.children[0].position.x = 77;
    scene.updateMatrixWorld();
    expect(at(root.children[0])).toEqual([77, 0, 0]);
  });

  it('can be one in another', () => {
    const { scene, root, lamp, bulb } = town();
    keepStill(lamp);
    keepStill(root);
    bulb.position.y = 1;
    thisMoved(bulb);
    scene.updateMatrixWorld();
    expect(at(bulb)).toEqual([5, 1, 5]);
    root.position.z = 10;
    thisMoved(root);
    scene.updateMatrixWorld();
    expect(at(bulb)).toEqual([5, 1, 15]);
  });
});
