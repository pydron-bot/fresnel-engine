import * as T from 'three/webgpu';

// Add painted parts to a single indexed mesh, with one material for all colours.
export function paintedBoxes(yOrigin = 0) {
  const parts: T.BoxGeometry[] = [];
  function box(x: number, y: number, z: number, w: number, h: number, d: number, hex: number) {
    const part = new T.BoxGeometry(w, h, d).translate(x, y - yOrigin, z);
    const tint = new T.Color(hex);
    const colors = new T.BufferAttribute(new Float32Array(part.getAttribute('position').count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    part.setAttribute('color', colors);
    parts.push(part);
  }
  return { parts, box };
}
