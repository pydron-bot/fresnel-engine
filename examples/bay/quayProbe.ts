import * as T from 'three/webgpu';
import { buildProbe } from '../../src/webgpu/post/probe';
import type { SceneDocument } from '../../src/experimental/scene';
import { worldMatrices } from '../../src/experimental/hierarchy';
import { lift } from './district';

import type { PipelineSkySource } from '../../src/webgpu/game/gamePipeline';

/** Capture simplified buildings and a directional sky. No traffic, shadows or nested water passes. */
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
  const colors = new T.BufferAttribute(gradient, 3);
  dome.setAttribute('color', colors);
  const sky = new T.Mesh(dome, skyMaterial);
  source.add(shapes, sky);
  const size = phone ? 64 : 128;
  const probe = buildProbe({ scene: source, home, hide: [], size });
  const ray = new T.Vector3();
  const zenith = new T.Color(),
    horizon = new T.Color(),
    sea = new T.Color(0.045, 0.18, 0.27);
  const pending = new T.Vector3(),
    published = new T.Vector3();
  const lastSun = new T.Vector3();
  let lastRain = -1;
  let cooldown = 0;
  function snapshot(at: T.Vector3, light: PipelineSkySource) {
    pending.copy(at);
    sky.position.copy(at);
    lastRain = light.rain ?? 0;
    lastSun.copy(light.sunDir);
    zenith.copy(light.skyZenith).multiplyScalar(2.05);
    horizon.copy(light.skyHorizon).multiplyScalar(2.95);
    const glow = (1 - light.night) * (1 - 0.86 * lastRain);
    for (let i = 0; i < position.count; i++) {
      ray.fromBufferAttribute(position, i).normalize();
      const h = ray.y;
      const facing = Math.max(0, ray.dot(light.sunDir));
      color.copy(horizon).lerp(h >= 0 ? zenith : sea, Math.min(1, Math.abs(h) * (h >= 0 ? 1.4 : 10)));
      const halo = glow * (1.35 * facing ** 12 + 9 * facing ** 160);
      color.r += light.sunColor.r * halo;
      color.g += light.sunColor.g * halo;
      color.b += light.sunColor.b * halo;
      color.toArray(gradient, i * 3);
    }
    colors.needsUpdate = true;
  }
  return {
    size,
    get captures() {
      return probe.captures;
    },
    get position() {
      return published;
    },
    update(renderer: T.WebGPURenderer, at: T.Vector3, light: PipelineSkySource, live: boolean, pressure = 0) {
      const before = probe.captures;
      if (!before) {
        snapshot(at, light);
        probe.bake(renderer, at);
      } else if (live) {
        // Give over-budget mobile frames room between captures. Always finish a started cube.
        if (phone && pressure > 0 && !probe.capturing && cooldown > 0) {
          cooldown--;
          return source.environment;
        }
        // Coalesce movement and lighting changes until the previous six faces agree.
        const dirty =
          pending.distanceToSquared(at) >= (phone ? 4 : 0.25) ||
          lastSun.distanceToSquared(light.sunDir) >= (phone ? 0.0025 : 0.0004) ||
          Math.abs((light.rain ?? 0) - lastRain) >= 0.08;
        if (!probe.capturing && dirty) snapshot(at, light);
        probe.step(renderer, pending, dirty);
      }
      if (before !== probe.captures) {
        published.copy(pending);
        cooldown = phone && pressure > 0 ? Math.min(24, pressure * 4) : 0;
      }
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
