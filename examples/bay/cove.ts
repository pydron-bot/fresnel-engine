import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, positionLocal, sin, uniform, vec3 } from 'three/tsl';

export function shelf(x: number, z: number) {
  const r = Math.hypot(x / 6, z / 3.65);
  return 0.35 + 0.11 * Math.cos(2 * x + z) * Math.sin(z * 3) - 1.74 * r ** 2.3 + 0.075 * Math.cos(x * 4 + z);
}

/** A small intertidal outcrop west of the district. Geometry is local to the islet. */
export function cove(scene: T.Scene, phone: boolean) {
  const root = new T.Group();
  root.position.set(-48, 0, -26);
  root.name = 'Salt garden';
  scene.add(root);
  let seed = 220;
  const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const stone: T.BufferGeometry[] = [],
    leaves: T.BufferGeometry[] = [];
  const color = new T.Color();
  function add(g: T.BufferGeometry, tint: number, green = false) {
    const geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    const p = geo.getAttribute('position');
    const c = new Float32Array(p.count * 3);
    const ao = 0.83 + 0.28 * rng();
    for (let i = 0; i < p.count; i++) {
      const shade = T.MathUtils.clamp((p.getY(i) + 0.8) * 0.8, 0.3, 1);
      color
        .setHex(tint)
        .multiplyScalar(ao * shade)
        .toArray(c, 3 * i);
    }
    geo.setAttribute('color', new T.BufferAttribute(c, 3));
    geo.deleteAttribute('uv');
    (green ? leaves : stone).push(geo);
  }
  const n = phone ? 40 : 70;
  const ground = new T.PlaneGeometry(13, 8, n, Math.floor(n * 0.66)).rotateX(-Math.PI / 2);
  const p = ground.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      y = shelf(x, z);
    p.setY(i, y);
    color
      .setHex(0xffdfa3)
      .lerp(new T.Color(0xb39565), T.MathUtils.smoothstep(-y, 0.05, 0.52))
      .multiplyScalar(0.89 + 0.16 * rng())
      .toArray(colors, i * 3);
  }
  ground.setAttribute('color', new T.BufferAttribute(colors, 3));
  ground.computeVertexNormals();
  const scale = phone ? 128 : 256;
  const data = new Uint8Array(scale * scale * 4);
  for (let j = 0; j < scale; j++)
    for (let i = 0; i < scale; i++) {
      const grain =
        193 +
        48 * rng() +
        12 * Math.sin(((j * 11 + 4 * Math.sin((2 * Math.PI * i) / scale)) * Math.PI * 2) / scale);
      data.set([grain, grain, grain, 255], (j * scale + i) * 4);
    }
  const sand = new T.DataTexture(data, scale, scale);
  sand.wrapS = sand.wrapT = T.RepeatWrapping;
  sand.repeat.set(7, 4);
  sand.generateMipmaps = true;
  sand.minFilter = T.LinearMipmapLinearFilter;
  sand.magFilter = T.LinearFilter;
  sand.needsUpdate = true;
  const beach = new T.Mesh(ground, new T.MeshStandardMaterial({ vertexColors: true, map: sand, roughness: 0.94 }));
  beach.receiveShadow = true;
  root.add(beach);
  for (let i = 0; i < (phone ? 70 : 126); i++) {
    const a = rng() * 6.283,
      r = 0.48 + 0.29 * rng(),
      x = 6 * Math.cos(a) * r,
      z = 3.65 * Math.sin(a) * r;
    if (z > 0 && Math.abs(x) < 1.85) continue;
    const size = 0.09 + 0.8 * rng() ** 3;
    const rock = new T.DodecahedronGeometry(size)
      .scale(1.25, 0.55 + rng() * 0.5, 0.86)
      .rotateY(rng() * 4)
      .rotateZ((rng() - 0.5) * 0.4)
      .translate(x, shelf(x, z), z);
    add(rock, [0x736250, 0xa0886d, 0x7e7166, 0x625955][i % 4]);
  }
  const blades: number[] = [],
    tints: number[] = [];
  function blade(
    base: T.Vector3,
    angle: number,
    len: number,
    rise: number,
    drop: number,
    width: number,
    tint: number,
    split = false,
  ) {
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const steps = split ? (phone ? 11 : 18) : 3;
    const point = (t: number, w: number) => {
      const offset = width * w * (0.05 + Math.sin(Math.PI * t) ** 0.62);
      const d = len * t + (split ? Math.abs(offset) * 0.5 : 0);
      return [
        base.x + dx * d - dz * offset,
        base.y + rise * t - drop * t * t - Math.abs(offset) * 0.52,
        base.z + dz * d + dx * offset,
      ];
    };
    for (let i = 0; i < steps; i++)
      for (const s of [-1, 1]) {
        const t = i / steps,
          b = (i + 1) / steps;
        const edge = s * (split ? 0.66 + 0.34 * rng() : 1);
        const a = point(t, 0),
          c = point(t, edge),
          d = point(b, 0),
          e = point(b - (split ? (0.55 * rng()) / steps : 0), edge);
        blades.push(...a, ...c, ...d, ...c, ...e, ...d);
        color.setHex(tint).multiplyScalar((0.42 + t * 0.96) * (s > 0 ? 1 : 0.79));
        for (let j = 0; j < 6; j++) tints.push(color.r, color.g, color.b);
      }
  }
  for (const [x, z, h, lean] of [
    [-1.42, -0.44, 4.58, -1.4],
    [-0.8, -0.84, 3.07, 0.73],
    [2.15, -0.2, 3.58, 1.05],
  ]) {
    const y = shelf(x, z);
    const axis = (t: number) => new T.Vector3(x + lean * t * (1.6 - 0.6 * t), y - 0.12 + t * h, z + 0.4 * t * t);
    for (let i = 0; i < 17; i++) {
      const a = axis(i / 17),
        b = axis((i + 1) / 17),
        r = 0.18 - 0.0045 * i;
      const g = new T.CylinderGeometry(r + 0.008, r - 0.02, a.distanceTo(b) + 0.018, 7);
      g.applyQuaternion(
        new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
      );
      g.translate(...a.lerp(b, 0.5).toArray());
      add(g, i % 2 ? 0x825332 : 0x98603b);
    }
    const top = axis(1);
    for (let j = 0; j < 16; j++) {
      const t = j / 16;
      blade(
        top,
        2.4 * j,
        h * (0.56 - 0.31 * t),
        h * (0.23 + t * 0.38),
        h * (0.52 - 0.2 * t),
        h * 0.078,
        [0x236246, 0x4b9444, 0x78a640, 0x31835b][j % 4],
        true,
      );
    }
  }
  for (let i = 0; i < (phone ? 58 : 107); i++) {
    const x = (rng() - 0.5) * 7,
      z = (rng() - 0.54) * 3.6;
    if (Math.abs(x) < 0.85 && z > 0) continue;
    const y = shelf(x, z),
      size = 0.1 + 0.37 * rng();
    const base = new T.Vector3(x, y - 0.065, z);
    for (let k = 0; k < 8; k++)
      blade(
        base,
        k * 2.4,
        size * (1 - k * 0.09),
        size * (1.38 + k * 0.14),
        size * 0.72,
        size * 0.24,
        [0x41745a, 0x90b653, 0x5d9d74][i % 3],
      );
    if (i % 3)
      for (let j = 0; j < 4; j++)
        add(
          new T.IcosahedronGeometry(0.076).translate(
            x + rng() * 0.23,
            y + 0.25 + size * 0.68 + rng() * 0.21,
            z + rng() * 0.21,
          ),
          i % 2 ? 0xfd6b52 : 0xffcd38,
          true,
        );
  }
  const grass = new T.BufferGeometry();
  grass.setAttribute('position', new T.Float32BufferAttribute(blades, 3));
  grass.setAttribute('color', new T.Float32BufferAttribute(tints, 3));
  grass.computeVertexNormals();
  leaves.push(grass);
  const branches = new T.MeshStandardNodeMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.83 });
  const wind = uniform(0),
    strength = uniform(0.028);
  const drift = sin(positionLocal.x.mul(2.2).add(wind))
    .mul(strength)
    .mul(positionLocal.y.max(float(0)));
  branches.positionNode = positionLocal.add(vec3(drift, 0, drift.mul(0.4)));
  const boulders = new T.Mesh(
    mergeGeometries(stone),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  );
  const palms = new T.Mesh(mergeGeometries(leaves), branches);
  for (const g of [...stone, ...leaves]) g.dispose();
  palms.castShadow = boulders.castShadow = !phone;
  palms.receiveShadow = boulders.receiveShadow = true;
  root.add(boulders, palms);
  return {
    update(t: number, rain: number) {
      wind.value = t * 1.8;
      strength.value = 0.021 + 0.029 * rain;
      beach.material.roughness = 0.94 - 0.38 * rain;
    },
    dispose() {
      root.removeFromParent();
      sand.dispose();
      for (const mesh of [beach, palms, boulders]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
