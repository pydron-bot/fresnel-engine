import * as T from 'three/webgpu';
import { buildProbe } from '../../src/webgpu/post/probe';
import type { SceneDocument } from '../../src/experimental/scene';
import { worldMatrices } from '../../src/experimental/hierarchy';
import { lift } from './district';

/** A static, low-detail capture at the parking strip. No live actors, shadows, water or nested post passes. */
export function quayProbe(doc: SceneDocument, phone: boolean) {
  const source = new T.Scene();
  const home = new T.Vector3(1, 1.3, 4.15);
  const matrices = worldMatrices(doc);
  const objects = doc.nodes.filter((n) => !n.group && !n.model && !n.prop && !n.light);
  const geometry = new T.BoxGeometry();
  const material = new T.MeshBasicMaterial({ toneMapped: false });
  const shapes = new T.InstancedMesh(geometry, material, objects.length);
  const color = new T.Color();
  const matrix = new T.Matrix4();
  for (const [i, node] of objects.entries()) {
    matrix.copy(matrices.get(node.id)!);
    matrix.elements[13] += lift;
    shapes.setMatrixAt(i, matrix);
    color.set(node.surface.color).multiplyScalar(0.72);
    if (/^(Lamp|Lantern|Pane)$/.test(node.name ?? '')) color.setRGB(5.2, 2.8, 1.25);
    if (node.name === 'Glazing') color.setRGB(0.14, 0.29, 0.46);
    shapes.setColorAt(i, color);
  }
  const dome = new T.SphereGeometry(260, 48, 24);
  const skyMaterial = new T.MeshBasicMaterial({ side: T.BackSide, vertexColors: true, toneMapped: false });
  const position = dome.getAttribute('position');
  const gradient = new Float32Array(position.count * 3);
  const zenith = new T.Color(0.22, 0.66, 1.6),
    horizon = new T.Color(2.7, 2.5, 2.22),
    sea = new T.Color(0.045, 0.18, 0.27);
  for (let i = 0; i < position.count; i++) {
    const h = position.getY(i) / 260;
    color.copy(horizon).lerp(h >= 0 ? zenith : sea, Math.min(1, Math.abs(h) * (h >= 0 ? 1.4 : 10)));
    color.toArray(gradient, i * 3);
  }
  dome.setAttribute('color', new T.BufferAttribute(gradient, 3));
  source.add(shapes, new T.Mesh(dome, skyMaterial));
  const size = phone ? 64 : 128;
  const probe = buildProbe({ scene: source, home, hide: [], size });
  return {
    size,
    bake(renderer: T.WebGPURenderer) {
      probe.bake(renderer, home);
      return source.environment;
    },
    dispose() {
      shapes.dispose();
      geometry.dispose();
      material.dispose();
      skyMaterial.dispose();
      dome.dispose();
      probe.dispose();
    },
  };
}
