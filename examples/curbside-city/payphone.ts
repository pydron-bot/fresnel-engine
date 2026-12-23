import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { attribute, smoothstep } from 'three/tsl';

// Keep the mission ring and booth silhouette recognizable at street speed.
// Both faces have a handset so callers can approach from either side.
export function phoneKiosk() {
  const parts: T.BoxGeometry[] = [];
  const navy = 0x173248,
    enamel = 0x107eb6,
    chrome = 0x99b5bb,
    lamp = 0x49fcff;
  function box(x: number, y: number, z: number, w: number, h: number, d: number, hex: number) {
    const part = new T.BoxGeometry(w, h, d).translate(x, y - 1.175, z);
    const tint = new T.Color(hex);
    const colors = new T.BufferAttribute(new Float32Array(part.getAttribute('position').count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    part.setAttribute('color', colors);
    parts.push(part);
  }
  box(0, 0.09, 0, 1.1, 0.18, 1.1, navy);
  box(0, 0.53, 0, 1, 0.7, 0.96, enamel);
  box(0, 1.52, 0, 0.9, 1.34, 0.15, navy);
  box(0, 2.23, 0, 1.12, 0.24, 1.12, enamel);
  box(0, 2.22, 0, 1.14, 0.12, 1.14, lamp);
  for (const side of [-1, 1]) {
    box(side * 0.47, 1.5, 0, 0.09, 1.28, 0.94, enamel);
    box(side * 0.47, 1.65, 0, 0.1, 0.63, 0.78, 0x378298);
    box(0, 1.37, side * 0.15, 0.57, 0.75, 0.17, chrome);
    box(0.08, 1.59, side * 0.24, 0.28, 0.13, 0.02, navy);
    box(0.08, 1.59, side * 0.26, 0.23, 0.067, 0.015, lamp);
    box(-0.18, 1.4, side * 0.28, 0.09, 0.45, 0.11, navy);
    for (const y of [1.18, 1.64]) box(-0.18, y, side * 0.29, 0.16, 0.14, 0.17, navy);
    for (const x of [-0.014, 0.08, 0.174])
      for (const y of [1.23, 1.32, 1.41]) box(x, y, side * 0.25, 0.066, 0.061, 0.04, navy);
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  const material = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.24 });
  const paint = attribute('color', 'vec3');
  material.emissiveNode = paint.mul(smoothstep(0.76, 0.94, paint.g)).mul(1.5);
  return { geometry, material };
}
