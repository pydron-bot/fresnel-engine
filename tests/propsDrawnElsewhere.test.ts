import { Object3D, Scene, type Mesh } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../src/physics/collision';
import { PropInstancer } from '../src/world/propInstancer';

/** Instances a scene would draw. */
function drawn(scene: Scene): number {
  let n = 0;
  scene.traverse((o: Object3D) => { const m = o as Mesh & { isInstancedMesh?: boolean; count?: number }; if (m.isInstancedMesh) n += m.count ?? 0; });
  return n;
}

describe('props something else draws', () => {
  const posts = [{ kind: 'tree_round', x: 0, z: 0 }, { kind: 'palm', x: 20, z: 0 }, { kind: 'hedge', x: 40, z: 0, heading: 0 }, { kind: 'shrub', x: 60, z: 0 }];

  it('keep their colliders and lose their models', () => {
    const a = new Scene(), b = new Scene(), world = new CollisionWorld(24);
    const all = new PropInstancer(a, posts, new CollisionWorld(24));
    const none = new PropInstancer(b, posts, world, undefined, { drawnElsewhere: () => true });
    const some = new PropInstancer(new Scene(), posts, new CollisionWorld(24), undefined, { drawnElsewhere: (k) => k === 'palm' });
    try {
      expect(drawn(a)).toBeGreaterThan(0);
      expect(drawn(b)).toBe(0);
      expect([all, some, none].map((p) => p.totalPlaced)).toEqual([4, 3, 0]);
      for (const x of [0, 20, 40]) expect(world.resolveCircle(x + 0.3, 0, 0.35).hit, `at ${x}`).toBe(true);
    } finally { all.dispose(); none.dispose(); some.dispose(); }
  });
});
