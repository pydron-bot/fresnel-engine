import { Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { box, type SceneDocument, type SceneNode, type Triple } from '../../src/experimental/scene';
import { emptyTile, tileAt } from '../../src/experimental/worldTiles';

/** Small shared exercise. The two halves of the wharf live in neighbouring tiles in Worlds. */
export function pierScene(): SceneDocument {
  const nodes: SceneNode[] = [];
  function block(id: string, position: Triple, scale: Triple, color: string, roll = 0) {
    const n = box(id);
    n.position = position;
    n.name = id;
    n.scale = scale;
    n.surface.color = color;
    n.rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll).toArray();
    nodes.push(n);
  }
  for (let i = 0; i < 5; i++)
    block('Crate ' + (i + 1), [(i - 2) * 1.65, 2.65, 1], [1.12, 1.12, 1.12], i % 2 ? '#efb466' : '#d87741');
  block('Lamp', [-4, 4.95, 1], [0.68, 0.53, 0.85], '#ffda57');
  block('Sign', [3.8, 4.95, 1], [1.56, 0.84, 0.19], '#eb603f');
  block('Pier', [0, 0.82, 1], [9.8, 0.36, 2.6], '#995937', 0.105);
  block('Water', [0, 0.03, 0], [20, 0.05, 12], '#287c9f');
  for (const x of [-4.6, -2.3, 0, 2.3, 4.6]) {
    const h = 0.76 + 0.105 * x;
    block('Pile ' + x, [x, h / 2, 1.92], [0.28, h, 0.28], '#5e4135');
  }
  block('Wall', [0, 2, -2.12], [6, 4, 2.4], '#288986');
  block('Door', [0, 1.42, -0.87], [1.1, 2.8, 0.1], '#17485b');
  block('Roof', [0, 4.13, -2.12], [6.6, 0.26, 2.96], '#364b61');
  block('Fascia', [0, 4.02, -0.62], [6.6, 0.13, 0.06], '#f7dfb1');
  return { version: 1, nodes };
}

export function pierWorld() {
  const tiles = [emptyTile(0, 0), emptyTile(1, 0)];
  for (const n of pierScene().nodes) {
    n.position[0] += 20;
    tiles[tileAt(n.position[0], n.position[2])[0]].nodes.push(n);
  }
  return { name: 'Pier', tiles, spawn: [20, 4] as [number, number] };
}

export function framePier(
  camera: PerspectiveCamera,
  target: Vector3,
  canvas: HTMLCanvasElement,
  read: () => SceneNode[],
  x = 0,
) {
  const el = canvas.parentElement!;
  const distance =
    Math.max(5.8, (6.6 * el.clientHeight) / Math.max(1, el.clientWidth)) / Math.tan((camera.fov * Math.PI) / 360);
  target.set(x, 2.05, 0);
  camera.position.set(x, 2.05 + distance * 0.48, distance * Math.sqrt(1 - 0.48 ** 2));
  camera.lookAt(target);
  // The exercise runner only reads the saved poses and converts points to real pointer coordinates.
  if (new URLSearchParams(location.search).has('proof'))
    Object.assign(window, {
      __pier: {
        read,
        screen(a: number, y: number, z: number) {
          const p = new Vector3(x + a, y, z).project(camera);
          const r = canvas.getBoundingClientRect();
          return [r.left + ((1 + p.x) * r.width) / 2, r.top + ((1 - p.y) * r.height) / 2];
        },
      },
    });
}
