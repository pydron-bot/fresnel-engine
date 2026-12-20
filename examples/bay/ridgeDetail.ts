import * as T from 'three/webgpu';
import { positionGeometry, positionLocal, sin, time, vec3 } from 'three/tsl';
import { hash2, tileFbm } from '../../src/webgpu/core/tex';

/** Pack altitude breakup, grass flecks and fractured stone into one repeatable map. */
export function ridgeMap(phone: boolean) {
  const n = phone ? 128 : 256;
  const pixels = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n,
        v = y / n,
        i = (y * n + x) * 4;
      const m = tileFbm(u, v, 4, 4, 821),
        grit = hash2(x, y);
      const fracture = tileFbm(u, v, 9, 4, 109);
      pixels[i] = 255 * m;
      pixels[i + 1] = 255 * (0.54 * tileFbm(u, v, 24, 2, 92) + 0.46 * grit);
      pixels[i + 2] = 70 + 120 * fracture + 50 * grit - 52 * Math.max(0, 1 - 24 * Math.abs(fracture - 0.46));
      pixels[i + 3] = 255 * grit;
    }
  const map = new T.DataTexture(new Uint8Array(pixels.buffer), n, n);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** A shared alpha-tested tree silhouette. Rasterise whorls of drooping boughs with
 * alternating densities, sunlit tips and an exposed stem. No canvas or download. */
export function firMap(phone: boolean) {
  const n = phone ? 96 : 160;
  const data = new Uint8ClampedArray(n * n * 2 * 4);
  for (let y = 0; y < n * 2; y++)
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      const u = (2 * x) / n - 1,
        v = y / (2 * n);
      const a = Math.abs(u);
      if (a < 0.067 * (1 - v) && v < 0.94) {
        data[i] = 183;
        data[i + 1] = 29;
        data[i + 2] = 25;
        data[i + 3] = 255;
      }
      if (v < 0.16 || a > 2 * (1 - v)) continue;
      const detail = hash2(x, y);
      const phase = hash2(Math.floor(x / 2), 1);
      const height = (v - 0.21 + 0.115 * a) * 16;
      for (let j = Math.max(0, Math.floor(height) - 1); j < Math.min(14, Math.floor(height) + 2); j++) {
        const r = hash2(j, u > 0 ? 10 : 11);
        const reach = (0.76 + 0.28 * r) * (1 - j / 14) ** 0.71;
        if (a > reach) continue;
        const edge = a / reach;
        const dy = height - j - 0.22 * r + Math.sin(a * 16 + j) * 0.1;
        const plume = (1.05 - 0.84 * edge) * (0.47 + 0.33 * phase + 0.25 * detail);
        if (Math.abs(dy) > plume) continue;
        const light = (0.54 + dy * 0.42 + 0.19 * edge + 0.25 * detail + 0.17 * phase) * (0.6 + j * 0.042);
        data[i] = 225 * light;
        data[i + 1] = 255 * light;
        data[i + 2] = 207 * light;
        data[i + 3] = 255;
      }
    }
  const map = new T.DataTexture(new Uint8Array(data.buffer), n, n * 2);
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Crossed fins with a cylindrical lighting normal. Taper near cards to limit overdraw. */
export function fir(planes: number, near: boolean) {
  const g = new T.BufferGeometry(),
    pos: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (let j = 0; j < planes; j++) {
    const a = (j * Math.PI) / planes,
      c = Math.cos(a),
      s = Math.sin(a);
    const levels = near ? 4 : 1;
    for (let i = 0; i <= levels; i++)
      for (const side of [-1, 1]) {
        const v = i / levels,
          w = side * (near ? 1 - 0.94 * v * v : 1);
        pos.push(c * w, v * 1.12 - 0.12, s * w);
        normals.push(c * side * 0.47, 0.88, s * side * 0.47);
        uv.push(0.5 + w * 0.5, v);
        const k = pos.length / 3 - 1;
        if (side === 1 && i > 0) indices.push(k - 3, k - 2, k - 1, k - 1, k - 2, k);
      }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  return g;
}

export function outcrop() {
  const g = new T.IcosahedronGeometry(1);
  const pos = g.getAttribute('position');
  const c = [];
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i),
      x = pos.getX(i),
      z = pos.getZ(i);
    pos.setXYZ(i, x + 0.2 * y, Math.min(y * 1.22, 0.75 - 0.18 * z + 0.13 * x), z * (1 - 0.33 * x));
    c.push(0.78 + y * 0.21, 0.77 + y * 0.4, 0.75 + y * 0.14);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}

/** One tuft per jittered ground cell. Use world coordinates for wind so adjacent blades bend together. */
export function meadow(phone: boolean) {
  const pos: number[] = [],
    rgb: number[] = [];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4,
      x = Math.cos(a),
      z = Math.sin(a);
    const width = 0.028 + 0.02 * hash2(i, 3),
      h = 0.18 + hash2(i, 5) * 0.26;
    pos.push(
      x * 0.06 + z * width,
      -0.042,
      z * 0.06 - x * width,
      x * 0.06 - z * width,
      -0.042,
      z * 0.06 + x * width,
      x * 0.26,
      h,
      z * 0.26,
    );
    rgb.push(0.06, 0.085, 0.025, 0.06, 0.1, 0.025, 0.55, 0.63, 0.18);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  geo.computeVertexNormals();
  const mat = new T.MeshLambertNodeMaterial({ vertexColors: true, side: T.DoubleSide });
  const wave = sin(positionLocal.x.mul(1.45).add(positionLocal.z).sub(time.mul(2.1)));
  mat.positionNode = positionLocal.add(vec3(wave.mul(positionGeometry.y.max(0).pow(2)).mul(0.45), 0, 0));
  const radius = phone ? 7 : 10;
  const mesh = new T.InstancedMesh(geo, mat, (radius * 2 + 1) ** 2);
  mesh.name = 'Highland meadow';
  mesh.count = 0;
  const m = new T.Matrix4(),
    s = new T.Vector3(),
    color = new T.Color();
  function fill(eye: T.Vector3, heightAt: (x: number, z: number) => number) {
    mesh.count = 0;
    if (eye.z > 80 && eye.y - heightAt(eye.x, eye.z) < 20) {
      const x0 = Math.floor(eye.x * 1.5),
        z0 = Math.floor(eye.z * 1.5);
      for (let j = z0 - radius; j <= z0 + radius; j++)
        for (let i = x0 - radius; i <= x0 + radius; i++) {
          const a = hash2(i, j),
            b = hash2(j, i + 13);
          const x = (i + a) / 1.5,
            z = (j + b) / 1.5;
          const h = heightAt(x, z);
          if (
            h < 3 ||
            h > 104 ||
            Math.abs(heightAt(x + 0.4, z) - h) > 0.28 ||
            Math.abs(heightAt(x, z + 0.4) - h) > 0.28
          )
            continue;
          const t = 1 - T.MathUtils.smoothstep(Math.hypot(x - eye.x, z - eye.z) * 1.5, radius - 3, radius);
          if (!t) continue;
          const size = t * (0.53 + hash2(i, j + 13) * 0.93);
          m.makeRotationY(a * 6.28)
            .scale(s.set(size, size, size))
            .setPosition(x, h, z);
          mesh.setMatrixAt(mesh.count, m);
          mesh.setColorAt(mesh.count++, color.setRGB(0.47 + 0.58 * b, 0.68 + 0.26 * b, 0.42 + 0.33 * a));
        }
    }
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  return { mesh, fill };
}

/** Cache soft footprints in a ground projection. One byte per texel. The fade at the
 * edge avoids hard cuts or repeating the last texel across distant tiles. */
export function shadeField(phone: boolean) {
  const n = phone ? 256 : 384;
  const data = new Uint8Array(n * n);
  const map = new T.DataTexture(data, n, n, T.RedFormat);
  map.minFilter = map.magFilter = T.LinearFilter;
  const origin = new T.Vector2();
  const span = 256;
  const step = n / span;
  return {
    map,
    origin,
    span,
    reset(eye: T.Vector3) {
      origin.set(Math.floor(eye.x * step) / step - span / 2, Math.floor(eye.z * step) / step - span / 2);
      data.fill(255);
      map.needsUpdate = true;
    },
    stamp(x: number, z: number, r: number) {
      const u = (x - origin.x) * step - 0.5,
        v = (z - origin.y) * step - 0.5,
        radius = r * step;
      const opacity = 162 * T.MathUtils.smoothstep(Math.min(u, v, n - u, n - v), radius, 0.18 * n);
      if (opacity === 0) return;
      for (let i = Math.ceil(v - radius); i <= v + radius; i++) {
        for (let j = Math.ceil(u - radius); j <= u + radius; j++) {
          const d = ((i - v) ** 2 + (j - u) ** 2) / (radius * radius);
          if (d >= 1) continue;
          data[i * n + j] = Math.min(data[i * n + j], 255 - opacity * (1 - d) ** 2);
        }
      }
    },
  };
}
