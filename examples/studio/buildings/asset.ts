import { measured } from '../../../src/experimental/buildings/metric';
import * as T from 'three/webgpu';
import { allAtOnce } from '../../../src/core/steps';
import { parseGlb } from '../../../src/experimental/glb';
import { buildCottage } from '../../../src/experimental/buildings/cottage';
import { cottageRecipe, type CottageRecipe } from '../../../src/experimental/buildings/layout';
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
function timber(r: CottageRecipe) {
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
  const positions: number[] = [],
    colors: number[] = [],
    tex: number[] = [],
    indices: number[] = [];
  for (const f of buildCottage(r).levels[0].panels) {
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
  return { geometry, canvas: swatches };
}

function street(r: Design) {
  const site = buildStreetHouse(r);
  if (detailed(r.kind)) return portable(site);
  const batch = allAtOnce(districtSteps([{ building: site, x: 0, z: 0, force: 0 }]));
  try {
    batch.update(new T.Camera());
    const src = batch.mesh.geometry,
      geometry = new T.BufferGeometry();
    // The street buffer lists near vertices first. A GLB stores only this
    // level and uses top-left UVs. Clip the billboard rows from the image.
    const count = site.levels[0].reduce((n, f) => n + f.p.length, 0);
    geometry.setIndex(new T.Uint16BufferAttribute(src.index!.array.slice(0, src.drawRange.count), 1));
    for (const key of ['position', 'color', 'uv']) {
      const a = src.getAttribute(key);
      geometry.setAttribute(key, new T.Float32BufferAttribute(a.array.slice(0, count * a.itemSize), a.itemSize));
    }
    const sheet = batch.sheet.image as HTMLCanvasElement;
    const canvas = document.createElement('canvas');
    canvas.width = sheet.width;
    canvas.height = Math.ceil(sheet.height * 0.6);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(sheet, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(canvas.width - 12, canvas.height - 12, 12, 12);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < count; i++) {
      const v = (1 - uv.getY(i)) * sheet.height;
      uv.setY(i, (v >= canvas.height ? canvas.height - 6 : v) / canvas.height);
    }
    return { geometry, canvas };
  } finally {
    batch.dispose();
  }
}

export function model({ recipe, finish }: Plan) {
  const { geometry, canvas } =
    recipe.kind === 'cottage'
      ? (() => {
          const { kind, ...r } = recipe;
          return timber(r);
        })()
      : street(recipe);
  const tint = new T.Color(finish);
  const c = geometry.attributes.color;
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tint.r, c.getY(i) * tint.g, c.getZ(i) * tint.b);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const map = new T.CanvasTexture(canvas);
  map.flipY = false;
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({ map, vertexColors: true, side: T.DoubleSide, alphaTest: 0.35 });
  const mesh = new T.Mesh(geometry, material);
  return {
    mesh,
    canvas,
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
}
export async function buildingGlb(plan: Plan) {
  const obj = model(plan);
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
    );
  } finally {
    obj.dispose();
  }
}
