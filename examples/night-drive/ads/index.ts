import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AdSpec, RouteService, Vec3d } from '../contract';
import { billboards, type Board } from './boards';
export { billboards, type Board } from './boards';

export function signPainter(phone: boolean) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let serial = 0,
    closed = false;
  const jobs = new Map<number, { resolve: (b: ImageBitmap) => void; reject: (e: Error) => void }>();
  function dispose() {
    closed = true;
    worker.terminate();
    for (const job of jobs.values()) job.reject(new Error('Sign painter stopped'));
    jobs.clear();
  }
  worker.onerror = dispose;
  worker.onmessage = ({ data: { id, image, error } }) => {
    const job = jobs.get(id);
    jobs.delete(id);
    if (!job) image?.close();
    else if (error) job.reject(new Error(error));
    else job.resolve(image);
  };
  return {
    dispose,
    draw(ad: AdSpec) {
      return new Promise<ImageBitmap>((resolve, reject) => {
        if (closed) throw new Error('Sign painter stopped');
        const id = ++serial;
        jobs.set(id, { resolve, reject });
        worker.postMessage({ id, phone, ad });
      });
    },
  };
}

export function signFace(ad: AdSpec, image: ImageBitmap) {
  const map = new T.Texture(image);
  map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
  const geometry = new T.PlaneGeometry(...ad.size);
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ map, color: new T.Color().setScalar(ad.lit ? ad.luminance * 0.045 : 0.06) }),
  );
  return {
    mesh,
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
      map.dispose();
      image.close();
    },
  };
}

function mount(board: Board, base: number) {
  const {
    size: [w, h],
    look,
  } = board;
  const parts: T.BufferGeometry[] = [];
  function beam(x: number, y: number, z: number, w: number, h: number, d: number, c: number, angle = 0) {
    const g = new T.BoxGeometry(w, h, d);
    g.rotateZ(angle);
    g.translate(x, y, z);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) {
      const b = g.attributes.normal.getZ(i / 3) > 0.5 ? 1 : 0.47;
      colors.set([c * b, c * b * 0.82, c * b * 0.73], i);
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    parts.push(g);
  }
  beam(0, 0, -0.16, w + 0.18, h + 0.18, 0.26, 0.016);
  if (look === 'barn') {
    beam(0, (h * 0.6 - base) / 2, -4, w + 2, h * 0.6 + base, 7.5, 0.023);
    for (const s of [-1, 1]) beam(s * w * 0.32, h * 0.6 + w * 0.08, -4, w * 0.72, 0.12, 8, 0.018, -s * 0.3);
    for (let i = -4; i <= 4; i++)
      beam(i * w * 0.14, (h * 0.6 - base) / 2, -0.21, 0.06, h * 0.6 + base, 0.13, 0.011);
  } else {
    for (const x of look === 'bulletin' ? [0] : [-w * 0.32, w * 0.32])
      beam(x, -base / 2, -0.6, look === 'bulletin' ? 0.85 : 0.24, base, 0.6, 0.014);
    beam(0, -h * 0.5, -0.2, w + 0.3, 0.13, 1.1, 0.044);
    for (let i = -2; i <= 2; i++) beam(i * w * 0.22, 0, -0.41, 0.11, h, 0.21, 0.02);
    if (board.lit)
      for (let i = -1; i <= 1; i++) {
        beam((i * w) / 3, -h * 0.52, 0.6, 0.08, 0.08, 1.5, 0.04);
        beam((i * w) / 3, -h * 0.5, 1.31, 0.62, 0.22, 0.24, 0.6);
      }
  }
  const geometry = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return new T.Mesh(geometry, new T.MeshBasicMaterial({ vertexColors: true }));
}

/** Call update during loading, then each frame. Keep only a short forward window resident.
 * Owner retains the painter for exit signs. Supply high beam level for unlit boards. */
export function roadAds(
  route: RouteService,
  painter: ReturnType<typeof signPainter>,
  onError = (e: unknown) => console.error(e),
) {
  const group = new T.Group(),
    boards = billboards(route);
  type Slot = { dispose: () => void; ready: Promise<void>; at: Vec3d; node: T.Group; light?: (v: number) => void };
  const slots = new Map<Board, Slot>();
  function dispose() {
    for (const item of slots.values()) item.dispose();
    slots.clear();
    group.removeFromParent();
  }
  function update(s: number, origin: Vec3d, high = false) {
    for (const board of boards) {
      const { place, yawOffset, heightY } = board.placement,
        ds = place.s - s;
      let slot = slots.get(board);
      if (ds < -35 || ds > 1250) {
        if (slot) {
          slot.dispose();
          slots.delete(board);
        }
        continue;
      }
      if (!slot) {
        const f = route.sample(place),
          node = new T.Group();
        node.rotation.y = f.heading + Math.PI - yawOffset;
        const y = Math.max(heightY, f.groundDeltaY + board.size[1] * 0.5 + 1.25);
        const at: Vec3d = [f.position[0], f.position[1] + y, f.position[2]];
        const entry: Slot = {
          node,
          at,
          dispose() {},
          ready: painter
            .draw(board)
            .then((image) => {
              if (slots.get(board) !== entry) {
                image.close();
                return;
              }
              const sign = signFace(board, image),
                frame = mount(board, y - f.groundDeltaY + 2);
              node.add(frame, sign.mesh);
              group.add(node);
              if (!board.lit) entry.light = (v) => sign.mesh.material.color.setScalar(v);
              entry.dispose = () => {
                node.removeFromParent();
                frame.geometry.dispose();
                frame.material.dispose();
                sign.dispose();
              };
            })
            .catch(onError),
        };
        slot = entry;
        slots.set(board, slot);
      }
      slot.node.position.set(...route.toLocal(slot.at, origin));
      slot.node.visible = ds < 525;
      slot.light?.(0.012 + (high ? 0.65 : 0.07) * Math.exp(-((ds - 58) ** 2) / 3800));
    }
  }
  return { group, boards, update, dispose, ready: () => Promise.all([...slots.values()].map((s) => s.ready)) };
}
