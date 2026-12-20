import * as T from 'three/webgpu';
import { BreakablePanel, tileWaypoints, type PanelPiece } from '../../src/experimental/panel';
import { RigidFragments } from '../../src/experimental/rigidFragments';
import { hashDebrisId } from '../../src/experimental/debris';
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
  const perBoard = 6;
  const count = perBoard * boards.length;
  const debris = new RigidFragments(count, (x, z) => (z >= -9 ? 0 : Math.abs(x) <= 2 && z >= -19 ? 0.03 : -0.65));
  const panel = new BreakablePanel(world, boards);
  const size = new T.Vector3(boards[0].size[0] / perBoard, boards[0].size[1], boards[0].size[2]);
  const cube = new T.BoxGeometry();
  const fence = new T.InstancedMesh(cube, new T.MeshStandardMaterial(), 5);
  const pieces = new T.InstancedMesh(cube, new T.MeshStandardMaterial({ transparent: true }), count);
  const marker = new T.Object3D();
  boards.forEach((b, i) => {
    marker.scale.fromArray(b.size);
    marker.position.fromArray(b.center);
    marker.updateMatrix();
    fence.setMatrixAt(i, marker.matrix);
    const color = new T.Color(i % 2 ? 0xffebca : 0xe95221);
    fence.setColorAt(i, color);
    for (let j = 0; j < perBoard; j++) pieces.setColorAt(i * perBoard + j, color);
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
  let elapsed = 0;
  function scatter() {
    // The authoritative gate stays open. Only the local loose boards receive impulses.
    elapsed = 0;
    pieces.count = debris.bodies.length;
    pieces.material.opacity = 1;
    for (const [i, b] of debris.bodies.entries()) {
      const seed = hashDebrisId('pier-' + i);
      const side = (seed & 255) / 127.5 - 1;
      const lift = ((seed >>> 8) & 255) / 255;
      const depth = ((seed >>> 16) & 255) / 255;
      debris.impulse(
        i,
        [side * 1.45 - b.position.x * 0.55, 1.25 + lift * 2.15, 1.3 - depth * 3.7 - (b.position.z + 9) * 0.78],
        [side * 0.18, 0.045, 0.04],
      );
    }
    sync();
  }
  function sync() {
    for (const [i, b] of debris.bodies.entries()) {
      marker.matrix.compose(b.position, b.rotation, size);
      pieces.setMatrixAt(i, marker.matrix);
    }
    pieces.instanceMatrix.needsUpdate = true;
  }
  return {
    get open() {
      return !fence.visible;
    },
    get fragments() {
      return pieces.count;
    },
    get awake() {
      return pieces.count ? debris.awake : 0;
    },
    route,
    break() {
      if (!fence.visible) return;
      const removed = panel.commit(1, [{ id: 'pier-lock-0', force: 5 }]);
      fence.visible = false;
      for (const id of removed) {
        const { center } = boards.find((board) => board.id === id)!;
        for (let j = 0; j < perBoard; j++) {
          debris.add({
            position: [center[0] + (j - (perBoard - 1) / 2) * size.x, center[1], center[2]],
            size: size.toArray(),
          });
        }
      }
      scatter();
    },
    kick() {
      if (!debris.bodies.length) return false;
      scatter();
      return true;
    },
    update(dt: number) {
      if (!pieces.count || dt <= 0) return;
      if (debris.awake) {
        debris.step(dt);
        sync();
      }
      elapsed += dt;
      pieces.material.opacity = T.MathUtils.clamp((3 - elapsed) * 3, 0, 1);
      if (elapsed >= 3) pieces.count = 0;
    },
    dispose() {
      panel.dispose();
      debris.clear();
      scene.remove(fence, pieces);
      cube.dispose();
      fence.material.dispose();
      pieces.material.dispose();
      pieces.dispose();
      fence.dispose();
    },
  };
}
