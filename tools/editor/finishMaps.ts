import * as T from 'three/webgpu';
import { activeMap, maps, type MapName, type Finish } from '../../src/experimental/materialsShelf/pictures';

export function phonePictures() {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse), (max-width: 600px)').matches;
}

type Resident = { texture: T.Texture; refs: number; ready: Promise<void> };
const cache = new Map<string, Resident>();
const pending = new Set<Promise<void>>();
export const picturesPending = () => pending.size > 0;
export const pictureReady = new EventTarget();
export async function waitForPictures() {
  await Promise.all([...cache.values()].map((entry) => entry.ready));
}

export function useMaps(f: Finish, phone: boolean, limit = Infinity) {
  const textures: Partial<Record<MapName, T.Texture>> = {};
  const held: string[] = [];
  const order: readonly MapName[] = Number.isFinite(limit)
    ? ['color', 'height', 'orm', 'normal', 'roughness', 'metalness', 'occlusion', 'glow', 'opacity']
    : maps;
  for (const key of order) {
    if (held.length >= limit) break;
    if (!activeMap(f, key, phone && !Number.isFinite(limit))) continue;
    const image = f.images![key]!;
    const color = key === 'color';
    const id = (color ? 's' : 'l') + image.data;
    let entry = cache.get(id);
    if (!entry) {
      let loaded!: () => void;
      const ready = new Promise<void>((resolve) => {
        loaded = resolve;
      });
      pending.add(ready);
      void ready.then(() => {
        pending.delete(ready);
        pictureReady.dispatchEvent(new Event('change'));
      });
      const texture = new T.TextureLoader().load(image.data, loaded, undefined, () => {
        loaded();
        console.error('Cannot decode material picture', key);
      });
      texture.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace;
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.name = 'Studio ' + key;
      entry = { texture, refs: 0, ready };
      cache.set(id, entry);
    }
    entry.refs++;
    held.push(id);
    textures[key] = entry.texture;
  }
  return {
    textures,
    dispose() {
      for (const id of held.splice(0)) {
        const entry = cache.get(id)!;
        if (--entry.refs === 0) {
          pending.delete(entry.ready);
          entry.texture.dispose();
          cache.delete(id);
        }
      }
    },
  };
}

// An area-weighted scale avoids weighting highly tessellated bevels more than
// a whole face. Ignore missing and collapsed UV charts, including all-zero GLBs.
const scales = new WeakMap<T.BufferGeometry, number>();
export function chartMeters(g: T.BufferGeometry) {
  if (g instanceof T.BoxGeometry || !g.attributes.uv) return 0;
  const cached = scales.get(g);
  if (cached !== undefined) return cached;
  const { position, uv } = g.attributes;
  const count = g.index?.count ?? position.count;
  const at = (i: number) => (g.index ? g.index.getX(i) : i);
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  let world = 0,
    chart = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    const ia = at(i),
      ib = at(i + 1),
      ic = at(i + 2);
    a.fromBufferAttribute(position, ia);
    b.fromBufferAttribute(position, ib).sub(a);
    c.fromBufferAttribute(position, ic).sub(a);
    world += b.cross(c).length();
    chart += Math.abs(
      (uv.getX(ib) - uv.getX(ia)) * (uv.getY(ic) - uv.getY(ia)) -
        (uv.getX(ic) - uv.getX(ia)) * (uv.getY(ib) - uv.getY(ia)),
    );
  }
  const scale = chart > 1e-8 ? Math.sqrt(world / chart) : 0;
  const usable = Number.isFinite(scale) ? scale : 0;
  scales.set(g, usable);
  return usable;
}
