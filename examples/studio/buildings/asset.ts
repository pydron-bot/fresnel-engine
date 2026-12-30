import { measured, paneWidth } from '../../../src/experimental/buildings/metric';
import * as T from 'three/webgpu';
import { allAtOnce } from '../../../src/core/steps';
import { parseGlb } from '../../../src/experimental/glb';
import { buildCottage } from '../../../src/experimental/buildings/cottage';
import { sample, cottageRecipe, type CottageRecipe } from '../../../src/experimental/buildings/layout';
import {
  atlasSide,
  materialPixels,
  patch,
  tint,
  uvCorners,
  weather,
} from '../../../src/experimental/buildings/paint';
import { design, type Design } from '../../../src/experimental/buildings/parcel';
import { buildStreetHouse } from '../../../src/experimental/buildings/street';
import { districtSteps } from '../../../src/experimental/buildings/district';
import { detailed } from './details';
import { portable } from './portable';
import { modelGlb } from '../modelGlb';

export type Recipe = Design | (CottageRecipe & { kind: 'cottage' });
export type Plan = { recipe: Recipe; finish: string; source?: string };
export const styles = {
  cottage: 'Cottage',
  keys: 'Key West',
  shop: 'Corner shop',
  brick: 'Walk-up',
  factory: 'Factory',
  stone: 'Stone tower',
  apartments: 'Apartments',
  tower: 'Glass tower',
  motel: 'Motel',
  fuel: 'Gas station',
  diner: 'Diner',
  hotel: 'Small hotel',
  row: 'Row house',
  church: 'Church',
  cabin: 'Mountain cabin',
  garage: 'Garage',
};
export function preset(kind: Recipe['kind']): Recipe {
  return kind === 'cottage' ? measured({ kind, ...cottageRecipe() }) : measured(design({ kind }));
}
export function readBuilding(bytes: ArrayBuffer): Plan {
  const { asset } = parseGlb(bytes).doc as {
    asset?: { extras?: { fresnelBuilding?: Plan & { version: number } } };
  };
  const data = asset?.extras?.fresnelBuilding;
  if (
    data?.version !== 1 ||
    !data.recipe ||
    !Object.hasOwn(styles, data.recipe.kind) ||
    typeof data.finish !== 'string' ||
    !/^#[a-f0-9]{6}$/i.test(data.finish) ||
    (data.source !== undefined && typeof data.source !== 'string')
  )
    throw Error('Cannot edit this building file.');
  const { recipe, finish, source } = data;
  if (recipe.kind === 'cottage') {
    const { kind, ...r } = recipe;
    return { recipe: { kind, ...cottageRecipe(r) }, finish, source };
  }
  return { recipe: design(recipe), finish, source };
}

// Only the first two rows contain materials. Leave the village's distant
// house portraits out of the portable model.
let swatches: HTMLCanvasElement | undefined;
function timber(r: CottageRecipe, withDistance: boolean) {
  if (!swatches) {
    const c = (swatches = document.createElement('canvas'));
    c.width = atlasSide;
    c.height = 512;
    const ctx = c.getContext('2d')!,
      img = ctx.createImageData(c.width, c.height);
    img.data.set(materialPixels().subarray(0, img.data.length));
    // The house shader reads weathering from alpha. glTF would cut
    // holes where the thatch should be darker, so bake it into RGB.
    for (let i = 0; i < img.data.length; i += 4) {
      const shade = 0.82 + (0.18 * img.data[i + 3]) / 255;
      for (let j = i; j < i + 3; j++) img.data[j] *= shade;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const house = buildCottage(r);
  function bake(level: 0 | 1) {
    const positions: number[] = [],
      colors: number[] = [],
      tex: number[] = [],
      indices: number[] = [];
    for (const f of house.levels[level].panels) {
      const start = positions.length / 3,
        map = patch(f.paint),
        uv = uvCorners(f, r);
      const stain = weather(r, f),
        ink = tint(r, f, false).map((v, i) => Math.min(1, v * stain[i]) ** 2.2);
      for (const [i, p] of f.corners.entries()) {
        positions.push(...p);
        colors.push(...ink);
        const [u, v] = uv[i];
        tex.push((map.x + 2.5 + 251 * u) / atlasSide, (map.y + 2.5 + 251 * v) / 512);
        if (i >= 2) indices.push(start, start + i - 1, start + i);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(tex, 2));
    return geometry;
  }
  return {
    geometry: bake(0),
    canvas: swatches,
    distant: withDistance ? bake(1) : undefined,
    site: undefined,
    windows: house.levels[0].panels.map((f) => ({ count: f.corners.length, glass: f.paint === 'glass' })),
  };
}

function street(r: Design, withDistance: boolean) {
  const site = buildStreetHouse(r);
  const windows = site.levels[0].map((f) => ({ count: f.p.length, glass: !!f.pane }));
  if (detailed(r.kind)) return { ...portable(site, withDistance), windows, site };
  const batch = allAtOnce(districtSteps([{ building: site, x: 0, z: 0, force: 0 }]));
  try {
    batch.update(new T.Camera());
    const src = batch.mesh.geometry;
    const sheet = batch.sheet.image as HTMLCanvasElement;
    const canvas = document.createElement('canvas');
    canvas.width = sheet.width;
    canvas.height = Math.ceil(sheet.height * 0.6);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(sheet, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(canvas.width - 12, canvas.height - 12, 12, 12);
    // Each level occupies a contiguous span in the same atlas.
    const vertices = (level: number) => site.levels[level].reduce((sum, f) => sum + f.p.length, 0);
    function bake(level: 0 | 2) {
      const geometry = new T.BufferGeometry();
      const start = level === 0 ? 0 : vertices(0) + vertices(1);
      const count = vertices(level);
      const indices: number[] = [];
      let n = 0;
      for (const f of site.levels[level]) {
        for (let i = 2; i < f.p.length; i++) indices.push(n, n + i - 1, n + i);
        n += f.p.length;
      }
      geometry.setIndex(indices);
      for (const key of ['position', 'color', 'uv']) {
        const a = src.getAttribute(key);
        geometry.setAttribute(
          key,
          new T.Float32BufferAttribute(
            a.array.slice(start * a.itemSize, (start + count) * a.itemSize),
            a.itemSize,
          ),
        );
      }
      const uv = geometry.attributes.uv;
      for (let i = 0; i < count; i++) {
        const v = (1 - uv.getY(i)) * sheet.height;
        uv.setY(i, (v >= canvas.height ? canvas.height - 6 : v) / canvas.height);
      }
      return geometry;
    }
    return { geometry: bake(0), canvas, distant: withDistance ? bake(2) : undefined, windows, site };
  } finally {
    batch.dispose();
  }
}

export function model({ recipe, finish }: Plan, withDistance = false) {
  const { geometry, canvas, distant, windows, site } =
    recipe.kind === 'cottage'
      ? (() => {
          const { kind, ...r } = recipe;
          return timber(r, withDistance);
        })()
      : street(recipe, withDistance);
  const tint = new T.Color(finish);
  for (const g of distant ? [geometry, distant] : [geometry]) {
    const c = g.attributes.color;
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tint.r, c.getY(i) * tint.g, c.getZ(i) * tint.b);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const map = new T.CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({ map, vertexColors: true, side: T.DoubleSide, alphaTest: 0.35 });
  const mesh = new T.Mesh(geometry, material);
  return {
    mesh,
    site,
    canvas,
    distant,
    windows,
    dispose() {
      distant?.dispose();
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
}
export async function buildingGlb(plan: Plan) {
  const obj = model(plan, true);
  try {
    const blob = await new Promise<Blob>((resolve, reject) =>
      // These four atlases are opaque. Keep PNG on styles with alpha.
      obj.canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error('Could not pack building textures.'))),
        detailed(plan.recipe.kind) ? 'image/jpeg' : 'image/png',
        0.94,
      ),
    );
    const g = obj.mesh.geometry;
    return modelGlb(
      g,
      new Float32Array(g.attributes.uv.array),
      new Uint8Array(await blob.arrayBuffer()),
      'Fresnel Buildings',
      { fresnelBuilding: { version: 1, ...plan } },
      styles[plan.recipe.kind],
      false,
      { distant: obj.distant!, light: await windowMap(obj, plan.recipe.seed) },
    );
  } finally {
    obj.dispose();
  }
}

// Same UVs as the colour sheet. A flat distant wall sees the same lit rooms as the near reveals.
async function windowMap(obj: ReturnType<typeof model>, seed: number) {
  const mask = document.createElement('canvas');
  mask.width = 768;
  mask.height = Math.ceil((mask.width * obj.canvas.height) / obj.canvas.width);
  const c = mask.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, mask.width, mask.height);
  const uv = obj.mesh.geometry.attributes.uv;
  let i = 0,
    count = 0;
  for (const { count: n, glass } of obj.windows) {
    if (glass && (count++ === 0 || sample(seed, i) > 0.32)) {
      c.fillStyle = sample(seed, i + 17) > 0.6 ? '#ffdf9a' : '#ffae56';
      c.beginPath();
      for (let j = i; j < i + n; j++) c.lineTo(uv.getX(j) * mask.width, uv.getY(j) * mask.height);
      c.fill();
    }
    i += n;
  }
  // Tower shafts and higher storeys are painted rather than cut into the wall.
  // Use the full wall UV spans from the distant mesh, including setbacks.
  const site = obj.site;
  if (site && obj.distant && ['stone', 'tower', 'apartments'].includes(site.recipe.kind)) {
    const r = site.recipe,
      tex = obj.distant.attributes.uv;
    let first = 0;
    for (const f of site.levels[2]) {
      const j = first;
      first += f.p.length;
      if (f.tile === undefined) continue;
      const wall = site.facades[f.tile],
        pitch = wall.width / wall.bays;
      const [l, b, right, t] = f.uv ?? [0, 0, 1, 1];
      const x = (u: number) =>
        mask.width * (tex.getX(j) + ((tex.getX(j + 1) - tex.getX(j)) * (u - l)) / (right - l));
      const y = (v: number) => mask.height * (tex.getY(j) + ((tex.getY(j + 2) - tex.getY(j)) * (v - b)) / (t - b));
      for (let floor = Math.round(b * r.floors); floor < Math.round(t * r.floors); floor++) {
        if (floor < (r.kind === 'apartments' ? 6 : r.base)) continue;
        for (let k = 0; k < wall.bays; k++) {
          const q = sample(seed + f.tile, floor * 117 + k);
          if (q < 0.49) continue;
          const u = (k + 0.5) * pitch,
            a = paneWidth(r, false) * 0.42;
          const lo = (floor + 0.24) / r.floors,
            hi = (floor + (r.kind === 'apartments' ? 0.79 : r.glass - 0.05)) / r.floors;
          c.fillStyle = q > 0.83 ? '#ffdda1' : '#e9994f';
          c.fillRect(
            x((u - a) / wall.width),
            y(hi),
            x((u + a) / wall.width) - x((u - a) / wall.width),
            y(lo) - y(hi),
          );
        }
      }
    }
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    mask.toBlob((b) => (b ? resolve(b) : reject(Error('Could not pack window lights.')))),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
