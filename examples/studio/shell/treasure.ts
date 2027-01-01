import * as T from 'three/webgpu';
import { getMaterialRecipe } from '../../../src/experimental/materialsShelf/recipes';
import type { Item } from './document';

type Shape = 'gold';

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
  if (kind === 'gold') {
    part(new T.CylinderGeometry(.47, .47, .16, 24).rotateX(Math.PI / 2), gold);
    for (const side of [-1, 1]) {
      part(new T.TorusGeometry(.408, .034, 5, 24), light, 0, 0, side * .08);
      part(new T.OctahedronGeometry(.26).scale(.71, 1, .21), light, 0, 0, side * .08);
    }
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
  let paint: T.MeshStandardMaterial | undefined;
  for (const n of items) {
    const shape = n.prize;
    if (!shape) continue;
    const obj = find(n.id);
    if (!(obj instanceof T.Mesh)) continue;
    const { geometry, material } = obj;
    if (!shapes.has(shape)) shapes.set(shape, makeShape(shape));
    obj.geometry = shapes.get(shape)!;
    if (!paint) {
      const metal = getMaterialRecipe('brushed_aluminum');
      // A warm minimum in shadow keeps the engraved faces legible without environment probes.
      paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: metal.roughness,
        metalness: metal.metalness, emissive: 0x945800 });
    }
    obj.material = paint;
    restore.push(() => { obj.geometry = geometry; obj.material = material; });
  }
  return () => {
    for (const reset of restore) reset();
    for (const shape of shapes.values()) shape.dispose();
    paint?.dispose();
  };
}
