import * as T from 'three/webgpu';
import { getMaterialRecipe } from '../../../src/experimental/materialsShelf/recipes';
import type { Item } from './document';

type Shape = 'gold' | 'apple' | 'key' | 'gate' | 'goal' | 'speaker';

/** Bake the colours of the small parts into one mesh. Share it across copies in this view. */
function makeShape(kind: Shape) {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [];
  function part(g: T.BufferGeometry, paint: number, x = 0, y = 0, z = 0) {
    const color = new T.Color(paint);
    const mesh = g.index ? g.toNonIndexed() : g;
    mesh.translate(x, y, z);
    positions.push(...mesh.attributes.position.array);
    normals.push(...mesh.attributes.normal.array);
    for (let i = 0; i < mesh.attributes.position.count; i++) colors.push(color.r, color.g, color.b);
  }
  const gold = 0xffb315, light = 0xffeb88;
  if (kind === 'speaker') {
    part(new T.BoxGeometry(.48, .74, .32), 0x182f40, -.17);
    part(new T.CylinderGeometry(.29, .15, .26, 20).rotateX(Math.PI / 2), gold, -.17, 0, .25);
    part(new T.CylinderGeometry(.19, .19, .02, 20).rotateX(Math.PI / 2), 0x233f51, -.17, 0, .39);
    part(new T.SphereGeometry(.09, 10, 6), light, -.17, 0, .41);
    for (const r of [.27, .46])
      part(new T.TorusGeometry(r, .035, 6, 16, 1.9).rotateZ(-.95), gold, .03, 0, .15);
  } else if (kind === 'gold') {
    part(new T.CylinderGeometry(.47, .47, .16, 24).rotateX(Math.PI / 2), gold);
    for (const side of [-1, 1]) {
      part(new T.TorusGeometry(.408, .034, 5, 24), light, 0, 0, side * .08);
      part(new T.OctahedronGeometry(.26).scale(.71, 1, .21), light, 0, 0, side * .08);
    }
  } else if (kind === 'apple') {
    for (const x of [-.115, .115]) part(new T.SphereGeometry(.34, 12, 8).scale(1, 1.12, 1.16), 0xe92824, x, -.09);
    part(new T.CylinderGeometry(.03, .05, .23, 6).rotateZ(-.3), 0x723411, .025, .33);
    part(new T.SphereGeometry(.17, 8, 5).scale(1, .37, .54).rotateZ(.45), 0x7dd130, .17, .38);
  } else if (kind === 'key') {
    part(new T.TorusGeometry(.2, .074, 8, 16), light, -.225);
    part(new T.BoxGeometry(.56, .12, .11), gold, .21);
    for (const x of [.24, .43]) part(new T.BoxGeometry(.1, .19, .11), gold, x, -.12);
  } else if (kind === 'gate') {
    for (let i = -3; i <= 3; i++)
      part(new T.BoxGeometry(.137, 1, .68), i % 2 ? 0x157a78 : 0x116667, i / 7);
    for (const y of [-.37, .37]) part(new T.BoxGeometry(1, .085, 1), 0x104052, 0, y);
    for (const side of [-1, 1]) {
      part(new T.BoxGeometry(.2, .33, .2), gold, 0, -.06, side * .4);
      part(new T.TorusGeometry(.062, .018, 5, 12).scale(1, 1.6, 2), light, 0, .105, side * .4);
    }
  } else {
    part(new T.BoxGeometry(1, .8, 1), gold);
    for (let i = 0; i < 10; i++)
      for (let row = 0; row < 2; row++)
        part(new T.BoxGeometry(.1, .1, .23), (i + row) % 2 ? 0x192f42 : 0xfff2ba, i / 10 - .45, .45, row * .23 - .115);
  }
  const geometry = new T.BufferGeometry();
  for (const [key, values] of Object.entries({ position: positions, normal: normals, color: colors }))
    geometry.setAttribute(key, new T.Float32BufferAttribute(values, 3));
  return geometry;
}

/** Swap only the drawing. Picking, transforms and collision keep the scene object's identity. */
export function dressKit(items: Item[], find: (id: string) => T.Object3D | undefined) {
  const shapes = new Map<Shape, T.BufferGeometry>();
  const restore: (() => void)[] = [];
  let paint: T.MeshStandardMaterial | undefined, coin: T.MeshStandardMaterial | undefined;
  for (const n of items) {
    const shape = n.soundPoint ? 'speaker' : n.opensAt ? 'gate' : n.winText ? 'goal' : n.prize;
    if (!shape || shape === 'model') continue;
    const obj = find(n.id);
    if (!(obj instanceof T.Mesh)) continue;
    const { geometry, material } = obj;
    if (!shapes.has(shape)) shapes.set(shape, makeShape(shape));
    obj.geometry = shapes.get(shape)!;
    if (shape === 'gold') {
      const metal = getMaterialRecipe('brushed_aluminum');
      coin ??= new T.MeshStandardMaterial({ vertexColors: true, roughness: metal.roughness,
        metalness: metal.metalness, emissive: 0x945800 });
      obj.material = coin;
    } else obj.material = paint ??= new T.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .15 });
    restore.push(() => { obj.geometry = geometry; obj.material = material; });
  }
  return () => {
    for (const reset of restore) reset();
    for (const shape of shapes.values()) shape.dispose();
    paint?.dispose();
    coin?.dispose();
  };
}
