import * as T from 'three/webgpu';
import { BreakablePanel, tileWaypoints, type PanelPiece } from '../../src/experimental/panel';
import { DebrisPool } from '../../src/experimental/debris';
import type { CollisionWorld } from '../../src/physics/collision';

export function pier(scene: T.Scene, world: CollisionWorld) {
  const boards: PanelPiece[] = Array.from({ length: 5 }, (_, i) => ({
    id: 'pier-lock-' + i,
    anchored: i === 0,
    threshold: 4,
    neighbors: i < 4 ? ['pier-lock-' + (i + 1)] : [],
    center: [0, 0.16 + 0.3 * i, -9],
    size: [3.48, 0.27, 0.18],
  }));
  const debris = new DebrisPool({ capacity: 30 });
  const panel = new BreakablePanel(world, boards, undefined, { debris, shardsPerPiece: 6 });
  const cube = new T.BoxGeometry();
  const fence = new T.InstancedMesh(cube, new T.MeshStandardMaterial(), 5);
  const pieces = new T.InstancedMesh(cube, new T.MeshStandardMaterial({ color: 0xe08037 }), 30);
  const marker = new T.Object3D();
  boards.forEach((b, i) => {
    marker.scale.fromArray(b.size);
    marker.position.fromArray(b.center);
    marker.updateMatrix();
    fence.setMatrixAt(i, marker.matrix);
    fence.setColorAt(i, new T.Color(i % 2 ? 0xffebca : 0xe95221));
  });
  pieces.frustumCulled = false;
  pieces.count = 0;
  fence.castShadow = true;
  scene.add(fence, pieces);
  const route = () =>
    tileWaypoints(
      [
        { id: 'shore', minX: -1.6, maxX: 1.6, minZ: -9, maxZ: -4 },
        { id: 'pier', minX: -1.6, maxX: 1.6, minZ: -18, maxZ: -9 },
      ],
      [{ a: 'shore', b: 'pier', blockers: boards.map((b) => b.id) }],
      world,
      'shore',
      'pier',
      0.64,
      { startPos: [0, -5], endPos: [0, -16] },
    );
  let acc = 0,
    tick = 0;
  return {
    get open() {
      return !fence.visible;
    },
    get fragments() {
      return pieces.count;
    },
    route,
    break() {
      if (!fence.visible) return;
      panel.commit(++tick, [{ id: 'pier-lock-0', force: 5 }]);
      fence.visible = false;
    },
    update(dt: number) {
      acc += dt;
      while (acc >= 1 / 60) {
        acc -= 1 / 60;
        debris.step(1 / 60);
        tick++;
      }
      const active = debris.active();
      pieces.count = active.length;
      active.forEach((s, i) => {
        marker.position.fromArray(s.position);
        marker.rotation.set(i, s.age * 5, s.age * 3);
        marker.scale.fromArray(s.size);
        marker.updateMatrix();
        pieces.setMatrixAt(i, marker.matrix);
      });
      if (active.length) pieces.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      panel.dispose();
      debris.clear();
    },
  };
}
