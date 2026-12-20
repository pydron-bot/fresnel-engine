import { expect, test } from 'vitest';
import * as T from 'three/webgpu';
import { highlands } from '../examples/bay/highlands';
import { firMap, ridgeMap, shadeField } from '../examples/bay/ridgeDetail';

test.each([true, false])('seeded, mipmapped ridge and pine textures, phone=%s', (phone) => {
  for (const build of [firMap, ridgeMap]) {
    const a = build(phone);
    const b = build(phone);
    const bytes = a.image.data!;
    expect(a.generateMipmaps).toBe(true);
    expect(bytes.every((x, i) => x === b.image.data![i])).toBe(true);
    if (build === firMap) {
      const coverage = (bytes.filter((x, i) => i % 4 === 3 && x > 0).length * 4) / bytes.length;
      expect(coverage).toBeGreaterThan(0.16);
      expect(coverage).toBeLessThan(0.55);
    }
    a.dispose();
    b.dispose();
  }
});
test.each([true, false])('grounded and budgeted meadow and rock batches, phone=%s', (phone) => {
  const scene = new T.Scene(),
    hills = highlands(scene, phone);
  const eye = new T.Vector3(-486, 84, 649);
  for (let i = 0; i < 15; i++) hills.update(eye);
  let tris = 0;
  for (const obj of scene.children) {
    if (!(obj instanceof T.Mesh)) continue;
    const geometry = obj.geometry;
    tris +=
      ((geometry.index?.count ?? geometry.attributes.position.count) / 3) *
      (obj instanceof T.InstancedMesh ? obj.count : 1);
  }
  expect(tris).toBeLessThan(phone ? 20000 : 30000);
  const matrix = new T.Matrix4();
  for (const name of ['Highland firs', 'Highland outcrops', 'Highland meadow']) {
    const batch = scene.getObjectByName(name) as T.InstancedMesh;
    expect(batch.count).toBeGreaterThan(0);
    expect(batch.count).toBeLessThanOrEqual(batch.instanceMatrix.count);
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      const [x, y, z] = matrix.elements.slice(12, 15);
      expect(y).toBeCloseTo(hills.heightAt(x, z), 3);
    }
  }
  eye.set(0, 40, 0);
  hills.update(eye);
  expect((scene.getObjectByName('Highland meadow') as T.InstancedMesh).count).toBe(0);
  hills.dispose();
  expect(scene.children).toHaveLength(0);
});

test('shade footprints never wrap around or bleed across teleports', () => {
  const field = shadeField(true);
  field.reset(new T.Vector3(0, 0, 0));
  const pixels = field.map.image.data!;
  field.stamp(129, 0, 4);
  expect(pixels.every((value) => value === 255)).toBe(true);
  field.stamp(12, 4, 4);
  expect(pixels.some((value) => value < 150)).toBe(true);
  field.reset(new T.Vector3(0, 0, 400));
  expect(pixels.every((value) => value === 255)).toBe(true);
  field.map.dispose();
});
