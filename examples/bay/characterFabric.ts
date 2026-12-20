import * as T from 'three/webgpu';

// Generate a repeating twill with alternating bundles of warp and weft. The relief
// and the diffuse texture share the same weave. Each thread spans four texels.
export function athleteFabric(phone: boolean) {
  const size = phone ? 64 : 128;
  const height = new Float32Array(size * size);
  const tone = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const mask = size - 1;
  const sample = (x: number, y: number) => height[(y & mask) * size + (x & mask)];
  const thread = (n: number) => Math.sin(((n + 0.5) * Math.PI) / 4) ** 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const over = (((x >> 2) - (y >> 2)) & 3) < 2;
      const raised = thread(over ? x : y);
      const dye = Math.sin((Math.PI * 2 * (x * 3 - y)) / size);
      height[i] = raised + 0.2 * thread(over ? y : x);
      // Linear albedo. G also modulates roughness, giving thread crowns a softer highlight.
      const value = Math.round(199 + 38 * raised + 11 * dye + (over ? 6 : -6));
      tone[4 * i] = tone[4 * i + 1] = tone[4 * i + 2] = value;
      tone[4 * i + 3] = 255;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = sample(x - 1, y) - sample(x + 1, y);
      const dy = sample(x, y - 1) - sample(x, y + 1);
      const scale = 127 / Math.hypot(dx, dy, 1);
      normal[i] = Math.round(128 + dx * scale);
      normal[i + 1] = Math.round(128 + dy * scale);
      normal[i + 2] = Math.round(128 + scale);
      normal[i + 3] = 255;
    }
  }
  function tile(data: Uint8Array) {
    const texture = new T.DataTexture(data, size, size);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
  }
  const map = tile(tone);
  const normalMap = tile(normal);
  const fabric = new T.MeshStandardMaterial({
    vertexColors: true,
    map,
    normalMap,
    roughnessMap: map,
    normalScale: new T.Vector2(0.23, 0.23),
    roughness: 0.9,
  });
  return {
    fabric,
    // Continuous projections in local bone coordinates follow the limb through
    // rotation. The oblique axis keeps seams and shoulder caps from collapsing.
    project(geometry: T.BufferGeometry) {
      const pos = geometry.getAttribute('position');
      const uv = new Float32Array(pos.count * 2);
      const scale = 1000 / size;
      for (let i = 0; i < pos.count; i++) {
        uv[2 * i] = (pos.getX(i) + pos.getZ(i) * 0.56) * scale;
        uv[2 * i + 1] = (pos.getY(i) - pos.getZ(i) * 0.28) * scale;
      }
      geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
    },
    dispose() {
      fabric.dispose();
      map.dispose();
      normalMap.dispose();
    },
  };
}
