import * as T from 'three/webgpu';

const cream = 0xffedcb,
  ink = 0x203a43,
  gold = 0xd69b4a,
  timber = 0x955437,
  clay = 0xbd5838;
const leaf = [0x1c6045, 0x44834a, 0x789748];
const shops = [
  { x: -22, height: 10, hotel: 18, name: 'IL FORNO', goods: 'PANE  ·  FOCACCIA', trim: 0x953d2b, stock: 0xe59536 },
  { x: -13, height: 6, hotel: 13, name: 'MARINA', goods: 'PESCE  ·  MARE', trim: 0x155c58, stock: 0x89c6cb },
  { x: -5, height: 4, hotel: 9, name: 'LIMONE', goods: 'AGRUMI  ·  SORBETTO', trim: 0x903528, stock: 0xffc319 },
  {
    x: 5,
    height: 4,
    hotel: 12,
    name: 'CAFFÈ LUNA',
    goods: 'ESPRESSO  ·  GELATO',
    trim: 0x204f69,
    stock: 0xbe6634,
  },
  { x: 13, height: 7, hotel: 16, name: 'OLIVA', goods: 'OLIO  ·  SPEZIE', trim: 0x646027, stock: 0x86a139 },
  { x: 22, height: 12, hotel: 22, name: 'FIORE', goods: 'FIORI  ·  PIANTE', trim: 0x185750, stock: 0xed4771 },
];

// One local sign atlas, with no external fonts, requests or dynamic text textures.
function shopSigns(phone: boolean) {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  const w = phone ? 256 : 512,
    h = w / 4;
  canvas.width = w * 2;
  canvas.height = h * 3;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  shops.forEach(({ x, name, goods, trim }, i) => {
    const col = i % 2,
      row = Math.floor(i / 2);
    ctx.save();
    ctx.translate(col * w, row * h);
    ctx.scale(w / 512, w / 512);
    ctx.fillStyle = '#' + trim.toString(16).padStart(6, '0');
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#f9ce86';
    ctx.lineWidth = 3;
    ctx.strokeRect(7, 7, 498, 114);
    ctx.fillStyle = '#fff1cc';
    ctx.textAlign = 'center';
    ctx.font = 'bold 57px Georgia, serif';
    ctx.fillText(name, 256, 71, 385);
    ctx.font = 'bold 19px sans-serif';
    ctx.fillStyle = '#ffda9e';
    ctx.fillText(goods, 256, 101, 302);
    for (const cx of [37, 475]) {
      ctx.beginPath();
      ctx.moveTo(cx, 47);
      ctx.lineTo(cx + 9, 64);
      ctx.lineTo(cx, 81);
      ctx.lineTo(cx - 9, 64);
      ctx.fill();
    }
    ctx.restore();
    // Looking into the shops toward +Z, screen right is -X.
    const j = positions.length / 3;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      positions.push(x + (0.5 - u) * 3.19, 3.295 + (0.5 - v) * 0.715, 6.43);
      uv.push((col + 0.002 + u * 0.996) / 2, 1 - (row + 0.008 + v * 0.984) / 3);
    }
    indices.push(j, j + 2, j + 1, j, j + 3, j + 2);
  });
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = phone ? 2 : 4;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial({ map }));
  mesh.name = 'Harbour Row · enamel signs';
  return mesh;
}

type Instance = { matrix: T.Matrix4; color: number };
function place(
  batch: Instance[],
  color: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  rx = 0,
  ry = 0,
  rz = 0,
) {
  const matrix = new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz, 'YXZ'));
  matrix.scale(new T.Vector3(w, h, d)).setPosition(x, y, z);
  batch.push({ matrix, color });
}

/** Architectural kit for the original district. The existing solid shell owns all collision. */
export function marketDetail(scene: T.Scene, phone: boolean) {
  const root = new T.Group();
  root.name = 'Harbour Row · market';
  const masonry: Instance[] = [],
    plants: Instance[] = [],
    lights: Instance[] = [],
    pools: Instance[] = [];
  const box = place.bind(null, masonry),
    bud = place.bind(null, plants),
    light = place.bind(null, lights);

  function garden(x: number, y: number, z: number, width: number, tint: number) {
    box(clay, x, y, z, width, 0.16, 0.24);
    box(0xee9161, x, y + 0.065, z, width + 0.04, 0.043, 0.272);
    const count = phone ? 3 : 6;
    for (let k = 0; k < count; k++) {
      const dx = ((k + 0.5) / count - 0.5) * width;
      bud(
        leaf[k % 3],
        x + dx,
        y + 0.125,
        z - 0.04,
        (width / count) * 0.91,
        0.146 + (k % 2) * 0.07,
        0.19,
        0.29,
        k,
        0.2 * ((k % 3) - 1),
      );
      bud(tint, x + dx, y + 0.155 + Math.cos(k * 2) * 0.084, z - 0.201, 0.108, 0.092, 0.105, 0, k);
      if (z < 6 && k === 1) {
        bud(0xed4771, x + dx - 0.159, y + 0.181, z - 0.243, 0.095, 0.096, 0.094, 0.41, k);
        bud(leaf[1], x + dx + 0.039, y - 0.062, z - 0.193, 0.068, 0.195, 0.069, 0.23, 0, -0.22);
      }
      if (!phone && k % 2 === 0) bud(leaf[0], x + dx, y - 0.05, z - 0.17, 0.075, 0.26, 0.08, 0, 0, 0.23);
    }
  }

  for (const [i, shop] of shops.entries()) {
    const { x, height, hotel, trim, stock } = shop;
    const flowers = [0xe3426b, 0xfa8744, 0xffedda][i % 3];
    // Deep enamel signboard sits between the canopy and the first cornice.
    for (const side of [-1, 1]) box(ink, x + side * 1.29, 3.295, 6.805, 0.09, 0.44, 0.42);
    box(ink, x, 3.295, 6.56, 3.3, 0.805, 0.23);
    box(trim, x, 3.295, 6.441, 3.19, 0.715, 0.012);
    for (let k = -6; k <= 6; k++) {
      const stripe = k % 2 ? cream : i % 2 ? 0x288e94 : 0xe84e33;
      box(stripe, x + k * 0.54, 2.432, 5.635, 0.538, 0.155, 0.05);
      bud(stripe, x + k * 0.54, 2.362, 5.635, 0.314, 0.119, 0.042);
    }
    box(ink, x, 2.477, 5.695, 7.05, 0.049, 0.065);
    box(0x77412f, x, 2.63, 9.94, 6.78, 0.13, 0.12);
    // Recessed back bar with ceramic tile band and light under the shelf.
    box(trim, x, 0.606, 12.919, 6.58, 1.17, 0.046);
    box(gold, x, 1.205, 12.87, 6.55, 0.05, 0.064);
    light(0xffb453, x, 1.22, 12.59, 6.24, 0.035, 0.055);
    light(0xffd981, x, 2.23, 12.886, 2.9, 0.43, 0.04);

    for (const side of [-1, 1]) {
      const pillar = x + side * 3.27;
      box(trim, pillar, 0.37, 7.095, 0.322, 0.74, 0.308);
      box(gold, pillar, 0.74, 7.095, 0.34, 0.055, 0.32);
      box(cream, pillar, 2.417, 7.09, 0.447, 0.187, 0.4);
      box(ink, pillar, 2.705, 6.32, 0.065, 0.075, 1.73);
      box(ink, pillar, 2.399, 6.625, 0.065, 0.062, 0.832, -0.65);
      // Pendant lantern inside the counter footprint.
      const sx = x + side * 2.56;
      box(ink, sx, 2.452, 7.63, 0.025, 0.95, 0.025);
      box(ink, sx, 2.092, 7.63, 0.31, 0.075, 0.31);
      light(0xffc467, sx, 1.916, 7.63, 0.219, 0.28, 0.219);
      box(gold, sx, 1.767, 7.63, 0.27, 0.047, 0.27);
      place(pools, 0xffae57, sx, 0.008, 6.57, 3.9, 5.13, 1, -Math.PI / 2);
      place(pools, 0xffbf73, sx, 1.118, 8.45, 1.45, 2.07, 1, -Math.PI / 2);
      // Slatted crates of bread, citrus, herbs and silver fish. Everything sits on the existing counters.
      box(trim, sx, 0.54, 7.619, 1.21, 0.81, 0.046);
      for (const y of [0.19, 0.89]) box(gold, sx, y, 7.59, 1.22, 0.038, 0.034);
      for (let row = 0; row < (phone ? 1 : 2); row++) {
        const z = 8.04 + row * 0.83;
        box(timber, sx, 1.179, z, 1.16, 0.132, 0.718);
        for (const s of [-1, 1]) {
          box(0xd99959, sx, 1.253, z + s * 0.358, 1.18, 0.095, 0.049);
          box(0xc68c52, sx + s * 0.566, 1.257, z, 0.047, 0.104, 0.72);
        }
        const n = i === 1 ? 4 : 5;
        for (let k = 0; k < n; k++) {
          const px = sx + ((k + 0.5) / n - 0.5);
          if (i === 1) {
            bud(stock, px, 1.328, z, 0.105, 0.079, 0.305, 0.1, 0.13);
            bud(ink, px - 0.019, 1.36, z - 0.19, 0.026, 0.026, 0.026);
          } else {
            bud(stock, px, 1.339, z - 0.132, 0.126, 0.129, 0.129, 0, k);
            bud(k % 2 ? stock : flowers, px, 1.376, z + 0.081, 0.127, 0.143, 0.123, 0, k + 1);
          }
        }
      }
      garden(sx, 1.211, 9.69, 1.2, flowers);
    }
    // Wrought-iron balconies with half-height shutters, mullions and a trailing planter.
    for (let y = 4.65; y < height - 0.55; y += 2.7) {
      // Keep the exposed gable ends lively where the neighbouring roof drops away.
      for (const side of [-1, 1]) {
        if (y < (shops[i + side]?.height ?? 0)) continue;
        const wall = x + side * 3.52;
        for (const z of [8.65, 11.45]) {
          box(trim, wall, y, z, 0.103, 1.58, 1.46);
          (z < 10 ? light : box)(z < 10 ? 0xffce91 : 0x355e69, wall + side * 0.066, y, z, 0.055, 1.33, 0.913);
          box(cream, wall, y - 0.81, z, 0.382, 0.139, 1.62);
          if (!phone) {
            box(cream, wall + side * 0.113, y, z, 0.046, 1.329, 0.042);
            box(cream, wall + side * 0.113, y + 0.22, z, 0.046, 0.042, 0.913);
          }
        }
      }
      for (const center of [x - 2.2, x, x + 2.2]) {
        box(cream, center, y + 0.278, 6.832, 0.049, 0.971, 0.055);
        box(cream, center, y + 0.24, 6.83, 1.077, 0.045, 0.06);
        box(gold, center, y + 0.84, 6.78, 1.56, 0.088, 0.17);
        for (const side of [-1, 1]) {
          const panel = center + side * 0.808;
          box(trim, panel, y, 6.85, 0.293, 1.57, 0.076);
        }
      }
      box(cream, x, y - 0.815, 6.508, 5.84, 0.119, 0.972);
      for (const dy of [-0.287, -0.682]) box(ink, x, y + dy, 6.048, 5.64, 0.043, 0.043);
      const posts = phone ? 12 : 22;
      for (let j = 0; j <= posts; j++) box(ink, x + (j / posts - 0.5) * 5.6, y - 0.51, 6.047, 0.029, 0.53, 0.029);
      for (const s of [-1, 1]) {
        box(ink, x + s * 2.8, y - 0.28, 6.488, 0.042, 0.043, 0.891);
        garden(x + s * 1.95, y - 0.366, 5.94, 1.21, flowers);
      }
    }

    const eave = height + 0.418;
    if (i === 2 || i === 3) {
      // Two open loggias above the central piazza, with vines and a striped sun screen.
      for (const s of [-1, 1]) {
        for (const z of [7.48, 10.43]) box(timber, x + s * 2.84, eave + 0.937, z, 0.12, 1.884, 0.122);
        box(timber, x, eave + 1.892, 8.96 + s * 1.476, 6.28, 0.147, 0.149);
        garden(x + s * 2.48, eave + 0.08, 7.23, 1.48, flowers);
        box(trim, x + s * 2.65, eave + 0.421, 7.42, 0.083, 0.86, 0.083);
      }
      for (let j = -4; j <= 4; j++) {
        box(timber, x + j * 0.71, eave + 2.012, 8.95, 0.106, 0.122, 3.71);
        if (j < 4) box(j % 2 ? cream : 0xf1c274, x + (j + 0.5) * 0.71, eave + 1.966, 8.95, 0.694, 0.033, 3.44);
      }
      box(trim, x, eave + 0.812, 7.42, 5.42, 0.083, 0.083);
      for (let j = -5; j <= 5; j++) box(ink, x + j * 0.512, eave + 0.422, 7.42, 0.032, 0.793, 0.032);
    } else {
      // Overlapping terracotta courses, ridge caps and stepped chimney crowns.
      const rows = phone ? 5 : 11;
      for (const s of [-1, 1]) {
        for (let j = 0; j < rows; j++) {
          const u = (j + 0.5) / rows;
          box(
            [0xb24b30, 0xc5603b, 0xbb5032][(j + i) % 3],
            x,
            eave + (1 - u) * 1.02,
            10.1 + s * u * 3.54,
            7.62,
            0.157,
            3.74 / rows,
            0.28 * s,
          );
        }
        box(0xe5ad78, x + s * 3.444, eave + 0.26, 10.1, 0.09, 0.535, 3.33);
      }
      box(0x913d2c, x, eave + 1.104, 10.1, 7.84, 0.217, 0.24);
      box(cream, x - 1.8, eave + 0.99, 10.38, 0.54, 1.91, 0.52);
      box(clay, x - 1.8, eave + 1.982, 10.38, 0.723, 0.14, 0.73);
    }

    // Mullions sit just in front of the glass. The facade atlas supplies the individual rooms.
    for (let level = 0, y = 2; y < hotel; y += 2.8, level++) {
      const visible = y > height - 0.5;
      if (phone && !visible) continue;
      const face = visible ? 13.95 : 20.05;
      for (let j = -2; j <= 2; j++) {
        const px = x + j * 1.335;
        box(cream, px + 0.629, y, face, 0.059, 1.215, 0.07);
      }
      const sign = visible ? -1 : 1;
      box(ink, x, y + 0.154, 17 + sign * 3.271, 7.31, 0.047, 0.04);
      for (const s of [-1, 1]) {
        box(ink, x + s * 3.637, y - 0.2, 17 + sign * 3.271, 0.051, 0.76, 0.053);
        if (y < (shops[i + s]?.hotel ?? 0)) continue;
        for (const z of [15.5, 17, 18.5]) box(cream, x + s * 3.544, y, z, 0.056, 1.216, 0.106);
        box(ink, x + s * 3.637, y + 0.154, 17, 0.04, 0.047, 6.56);
        if (!phone) box(gold, x + s * 3.55, y + 0.63, 17, 0.158, 0.097, 6.07);
      }
      if (visible && !phone) garden(x + (level % 2 ? 2 : -2), y + 0.023, 13.68, 1.83, flowers);
    }
    box(trim, x + 0.7, hotel + 0.742, 14.952, 3.73, 0.87, 0.143);
    box(cream, x + 0.7, hotel + 1.481, 17, 4.58, 0.147, 4.533);
    for (const side of [-1, 1]) {
      box(ink, x + side * 3.27, hotel + 0.34, 17, 0.053, 0.68, 5.79);
      box(cream, x, hotel + 0.218, 17 + side * 2.93, 7, 0.414, 0.174);
    }
  }

  // Festoon cables drape between the canopy supports over the market lane.
  for (let i = 1; i < shops.length; i++) {
    const from = shops[i - 1].x + 2.84,
      to = shops[i].x - 2.84;
    const n = phone ? 4 : 7;
    const at = (u: number) => 3.505 - 1.51 * u * (1 - u);
    for (const x of [from, to]) {
      box(ink, x, 3.014, 5.68, 0.041, 1.026, 0.041);
      box(ink, x, 3.31, 6.264, 0.047, 0.047, 1.193);
    }
    for (let k = 0; k < n; k++) {
      const x = from + ((k + 0.5) * (to - from)) / n;
      const y1 = at(k / n),
        y2 = at((k + 1) / n);
      const dx = (to - from) / n;
      box(ink, x, (y1 + y2) * 0.5, 5.68, Math.hypot(y2 - y1, dx), 0.022, 0.022, 0, 0, Math.atan2(y2 - y1, dx));
      box(ink, x, (y1 + y2) * 0.5 - 0.063, 5.68, 0.038, 0.126, 0.038);
      light(0xffe19e, x, (y1 + y2) * 0.5 - 0.154, 5.68, 0.093, 0.122, 0.093);
      if (!phone) place(pools, 0xffcc77, x, (y1 + y2) * 0.5 - 0.154, 5.605, 0.65, 0.65, 1, 0, Math.PI);
    }
  }

  const stoneMaterial = new T.MeshStandardMaterial({ roughness: 0.83 });
  const bulbs = new T.MeshStandardMaterial({ roughness: 0.46, emissive: 0xffac48 });
  const size = 32,
    pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (((i % size) + 0.5) / size) * 2 - 1,
      y = ((Math.floor(i / size) + 0.5) / size) * 2 - 1;
    pixels.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - x * x - y * y) ** 3)], 4 * i);
  }
  const poolMap = new T.DataTexture(pixels, size, size);
  poolMap.magFilter = T.LinearFilter;
  poolMap.needsUpdate = true;
  const poolMaterial = new T.MeshBasicMaterial({
    map: poolMap,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const cube = new T.BoxGeometry(),
    leafGeometry = phone ? new T.OctahedronGeometry(1, 0) : new T.IcosahedronGeometry(1, 0),
    plane = new T.PlaneGeometry();
  function batch(name: string, instances: Instance[], geometry: T.BufferGeometry, material: T.Material) {
    const mesh = new T.InstancedMesh(geometry, material, instances.length);
    mesh.name = 'Harbour Row · ' + name;
    for (const [i, part] of instances.entries()) {
      mesh.setMatrixAt(i, part.matrix);
      mesh.setColorAt(i, new T.Color(part.color));
    }
    mesh.receiveShadow = material === stoneMaterial;
    root.add(mesh);
    return mesh;
  }
  const walls = batch('architecture', masonry, cube, stoneMaterial);
  const foliage = batch('flowers and produce', plants, leafGeometry, stoneMaterial);
  const lamps = batch('lanterns and rooms', lights, cube, bulbs);
  const glow = batch('pools', pools, plane, poolMaterial);
  const signs = shopSigns(phone);
  if (signs) root.add(signs);
  scene.add(root);
  let disposed = false;
  function update(time: number, day: number, rain: number) {
    if (disposed) return;
    const evening = 1 - T.MathUtils.smoothstep(day, 0.02, 0.86);
    // Material changes only. No per-window lights or per-frame mesh edits.
    const pulse = 0.97 + 0.03 * Math.sin(time * 1.4);
    bulbs.emissiveIntensity = 0.06 + evening * 1.43 * pulse;
    glow.visible = evening > 0.01;
    poolMaterial.opacity = evening * (0.67 + 0.19 * rain) * pulse;
    stoneMaterial.roughness = 0.85 - 0.23 * rain;
    if (signs) signs.material.color.setScalar(0.96 - evening * 0.19);
  }
  update(0, 1, 0);
  return {
    update,
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      for (const item of [
        walls,
        foliage,
        lamps,
        glow,
        cube,
        leafGeometry,
        plane,
        poolMap,
        stoneMaterial,
        bulbs,
        poolMaterial,
      ])
        item.dispose();
      if (signs) {
        signs.geometry.dispose();
        signs.material.map?.dispose();
        signs.material.dispose();
      }
    },
  };
}
