/** The stand-in world of the proof: road and land in one mesh, trees, signs, posts, rail, a billboard, a small town, the sky. */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, dot, exp, float, Fn, fract, fwidth, instanceIndex, max, min, mix, normalize, normalWorld, positionGeometry, positionWorld, screenSize, sin, smoothstep, step, texture, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LightStrip } from './lightStrip';
import { MOON, night, nightLight, type NightSurface, SODIUM, TOWN } from './nightLight';
import { fall, LANE, OTHER, roadSpace, roadX, roadY } from './road';
import { DARK_SKY, HALF_MAX, uExposure } from './units';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export function random(seed: number): () => number {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const step01 = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/** Four fields of noise in one tile (r fine, g half as fine, b coarse, a coarse again), with mips. */
function noiseTile(): THREE.DataTexture {
  const n = 256, d = new Uint8Array(n * n * 4), r = random(7);
  const field = (cells: number) => {
    const at = Array.from({ length: cells * cells }, r);
    return (x: number, y: number) => {
      const u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, s = f * f * (3 - 2 * f), t = g * g * (3 - 2 * g);
      const p = (a: number, b: number) => at[(((b % cells) + cells) % cells) * cells + (((a % cells) + cells) % cells)];
      return (p(i, j) * (1 - s) + p(i + 1, j) * s) * (1 - t) + (p(i, j + 1) * (1 - s) + p(i + 1, j + 1) * s) * t;
    };
  };
  const f = [[256, 128], [64, 128], [16, 32], [8, 24]].map(([a, b]) => [field(a), field(b)]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let k = 0; k < 4; k++) d[(y * n + x) * 4 + k] = 255 * (0.65 * f[k][0](x, y) + 0.35 * f[k][1](x, y));
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
const tile = noiseTile();
const noise = (at: N): N => texture(tile, at) as N;

/** Height of the land over the road, m. */
export function land(s: number, t: number): number {
  const own = t > OTHER / 2, u = own ? t : OTHER - t;
  const wave = Math.sin(s * 0.011 + t * 0.013) * Math.sin(s * 0.0043 - t * 0.021 + 1);
  if (own && t < 0) return -0.7 * step01(5, 9, -t);
  if (!own && u < 0) return -0.7 * step01(5, 9, -u);
  const ditch = -1.1 * step01(7.2, 11, u) * (1 - step01(12, 17, u));
  const cut = own ? step01(130, 175, s) * (1 - step01(300, 380, s)) : step01(-20, 60, s) * (1 - step01(240, 330, s)) * 0.6;
  return ditch + step01(14, 60, u) * (3 + 5 * wave) + step01(70, 380, u) * (14 + 16 * wave) + cut * 8.5 * step01(14, 17.5, u);
}

const basic = (color: N, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicNodeMaterial => { const m = new THREE.MeshBasicNodeMaterial({ side }); m.colorNode = color as never; return m; };
/** Coverage of |x - at| < half, one pixel soft. */
const line = (x: N, at: number, half: number, w: N): N => clamp(float(half).sub(x.sub(at).abs()).div(w).add(0.5), 0, 1).mul(min(float(half * 2).div(w), 1));

/** Lanes, paint, tar, grass and rock, worked out from where a pixel is along the road. (Called inside the light's `Fn`.) */
function roadSurface(): NightSurface {
  const r = roadSpace(positionWorld), own = step(OTHER / 2, r.t), u = mix(float(OTHER).sub(r.t), r.t, own).toVar(), s = r.s.toVar();
  const w = max(fwidth(u), 1e-4).toVar();
  const fine = noise(vec2(u, s).mul(0.55)).toVar(), wide = noise(vec2(u.mul(0.03), s.mul(0.011))).toVar();
  const paved = clamp(min(u.add(4.9), float(6.7).sub(u)).div(w).add(0.5), 0, 1).toVar();
  // Asphalt: aggregate, a darker shoulder, wheel tracks, tar over its cracks.
  const lane = u.div(LANE).fract().sub(0.5).abs().toVar(), driven = clamp(min(u.add(3.66), float(3.66).sub(u)).div(w).add(0.5), 0, 1);
  const track = exp(lane.sub(0.23).mul(9).pow(2).negate()).mul(driven).mul(0.14);
  const bend = noise(vec2(s.mul(0.021), 0.31)).b.sub(0.5).mul(0.9).add(noise(vec2(s.mul(0.09), 0.7)).g.sub(0.5).mul(0.22));
  const tar = line(u.add(bend), 0.12, 0.022, w).mul(step(0.42, wide.a)).add(line(s.add(fine.b.mul(0.5)).div(23).fract().mul(23), 6, 0.02, max(fwidth(s), 1e-4)).mul(step(0.35, wide.b)).mul(0.9)).min(1);
  const grain = fine.r.mul(0.7).add(fine.g.mul(0.5)).add(0.4);
  const stone = float(0.082).mul(grain).mul(wide.b.mul(0.5).add(0.75)).mul(float(1).sub(track)).mul(mix(0.72, 1, driven)).mul(float(1).sub(tar.mul(0.62))).toVar();
  // Paint, worn here and there.
  const dash = step(s.div(12.2).fract(), 0.25), wear = smoothstep(0.12, 0.42, fine.g.add(wide.a.mul(0.35))).mul(0.45).add(0.55);
  const white = line(u, 3.66, 0.076, w).add(line(u, 0, 0.076, w).mul(dash)).min(1).mul(wear).toVar(), yellow = line(u, -3.66, 0.076, w).mul(wear).toVar();
  const rumble = clamp(min(u.sub(4.05), float(4.45).sub(u)).div(w).add(0.5), 0, 1).mul(step(0.45, s.div(0.32).fract())).mul(0.35);
  const paint = white.add(yellow);
  const road = mix(vec3(1, 0.985, 0.96).mul(stone).mul(float(1).sub(rumble)), mix(vec3(0.62), vec3(0.55, 0.36, 0.03), yellow.div(max(paint, 0.01))), paint);
  // Verge: late-autumn grass, gravel at its edge; rock where the hill was cut.
  const tuft = noise(positionWorld.xz.mul(0.17)).g.mul(noise(positionWorld.xz.mul(0.61)).r).mul(2.2).add(0.35);
  const grass = mix(vec3(0.115, 0.098, 0.05), vec3(0.055, 0.07, 0.026), noise(positionWorld.xz.mul(0.013)).b).mul(tuft);
  const steep = fall(0.62, 0.86, normalWorld.y).toVar(), layer = noise(vec2(s.mul(0.02), r.up.mul(0.16))).toVar();
  const rock = vec3(0.3, 0.265, 0.21).mul(layer.g.mul(0.9).add(0.35)).mul(noise(vec2(s.mul(0.09), r.up.mul(0.3))).b.mul(0.8).add(0.5));
  const gravel = fall(6.7, 7.9, u).mul(smoothstep(-6, -4.9, u));
  const off = mix(mix(grass, vec3(0.13, 0.12, 0.1).mul(grain), gravel), rock, steep);
  const albedo = mix(off, road, paved).mul(mix(1, 0.55, night.wet)).toVar();
  const back = mix(off.mul(0.17), mix(vec3(stone.mul(0.17)), mix(vec3(0.24), vec3(0.17, 0.115, 0.012), yellow.div(max(paint, 0.01))), paint), paved);
  return { normal: normalize(normalWorld), albedo, back, flat: true };
}

export function buildLand(strip: LightStrip): THREE.Mesh {
  const ts = [-420, -330, -250, -190, -140, -105, -80, -66, -54, -46, -41, -39.5, -38.5, -37.5, -35, -32, -30, -28.5, OTHER - 5, OTHER, OTHER + 5, -14, -12, -10.5, -9, -7, -5, 0, 3.66, 7, 9, 11, 13, 14, 15, 16, 17, 18, 20, 24, 32, 44, 60, 80, 110, 150, 200, 260, 330, 420];
  const ss: number[] = [];
  for (let s = -160; s < 3600; s += s < 420 ? 6 : s < 1200 ? 20 : 60) ss.push(s);
  const pos: number[] = [], index: number[] = [], w = ts.length;
  ss.forEach((s, j) => ts.forEach((t, i) => {
    pos.push(roadX(s) + t, roadY(s) + land(s, t), -s);
    if (i && j) { const a = j * w + i; index.push(a - w - 1, a - w, a, a - w - 1, a, a - 1); }
  }));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index); geo.computeVertexNormals();
  const m = basic(nightLight(strip, roadSurface));
  const mesh = new THREE.Mesh(geo, m);
  mesh.frustumCulled = false; mesh.name = 'road and land';
  return mesh;
}

/** Leafy crowns on trunks, ragged at the edge; one draw a kind. */
export function buildTrees(strip: LightStrip, count = 1500): THREE.Group {
  const group = new THREE.Group(), r = random(21);
  const kind = (blobs: number, tall: number, spread: number, seed: number) => {
    const q = random(seed), parts: THREE.BufferGeometry[] = [];
    const paint = (g: THREE.BufferGeometry, leaf: number) => { const n = g.getAttribute('position').count; g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(new Float32Array(n).fill(leaf), 1)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
    parts.push(paint(new THREE.CylinderGeometry(0.07, 0.17, tall * 0.6, 6).translate(0, tall * 0.3, 0), 0));
    for (let i = 0; i < blobs; i++) {
      const round = new THREE.IcosahedronGeometry(1, 2);
      round.deleteAttribute('normal'); round.deleteAttribute('uv');
      const g = mergeVertices(round, 1e-3), p = g.getAttribute('position') as THREE.BufferAttribute, size = spread * (0.42 + q() * 0.4), a = q() * 7, out = spread * 0.55 * q(), y = tall * (0.42 + 0.5 * (i / blobs)) + q() * 0.6;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), yy = p.getY(k), z = p.getZ(k), f = size * (1 + 0.24 * Math.sin(x * 7 + i * 3) * Math.sin(z * 6 + yy * 8 + i));
        p.setXYZ(k, x * f + Math.cos(a) * out, yy * f * 0.85 + y, z * f + Math.sin(a) * out);
      }
      g.computeVertexNormals();
      parts.push(paint(g, 1));
    }
    return mergeGeometries(parts)!;
  };
  const kinds = [kind(9, 9.5, 3, 3), kind(8, 12.5, 2.4, 5), kind(6, 5.2, 2.2, 9)];
  const leaf = varying(attribute('aLeaf', 'float'), 'vLeaf') as N, hue = varying(fract(float(instanceIndex).mul(0.618)), 'vHue') as N;
  const mat = basic(nightLight(strip, () => {
    const p = positionWorld, a = noise(vec2(p.x.add(p.z.mul(0.7)), p.y).mul(0.23)), n = normalize(normalWorld);
    const leaves = mix(vec3(0.05, 0.065, 0.024), vec3(0.13, 0.07, 0.03), hue.mul(hue)).mul(a.r.mul(1.1).add(a.g).add(0.1));
    const albedo = mix(vec3(0.11, 0.092, 0.075), leaves, leaf);
    return { normal: n, albedo, back: albedo.mul(0.07) };
  }), THREE.DoubleSide);
  mat.alphaTestNode = float(0.5) as never;
  mat.opacityNode = Fn(() => {
    const p = positionWorld, a = noise(vec2(p.x.add(p.z.mul(0.83)), p.y.add(p.z.mul(0.31))).mul(0.21));
    const rim = dot(normalize(normalWorld), normalize(cameraPosition.sub(p))).abs();
    return mix(1, step(float(0.62).sub(rim.mul(0.42)), a.r.mul(0.5).add(a.g.mul(0.5))), leaf);
  })() as never;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const lists: THREE.Matrix4[][] = [[], [], []];
  for (let i = 0; i < count; i++) {
    const s = -120 + 1500 * r() ** 1.5, right = r() < 0.55, u = 15.5 + 95 * r() ** 1.9;
    const t = right ? u : OTHER - u;
    if (right && ((s > 125 && s < 330 && u < 21) || (s > 25 && s < 140 && u < 42))) continue;
    const size = 0.7 + r() * 0.75;
    m.compose(new THREE.Vector3(roadX(s) + t, roadY(s) + land(s, t) - 0.2, -s), q.setFromAxisAngle(up, r() * 7), new THREE.Vector3(size, size * (0.85 + r() * 0.4), size));
    lists[u < 20 && r() < 0.6 ? 2 : r() < 0.6 ? 0 : 1].push(m.clone());
  }
  lists.forEach((l, k) => {
    const mesh = new THREE.InstancedMesh(kinds[k], mat, l.length);
    l.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.frustumCulled = false; mesh.name = 'trees ' + k;
    group.add(mesh);
  });
  return group;
}

/** A sign's face, drawn. Letters are the system's sans; the build takes the highway letters. */
function face(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.textBaseline = 'middle'; draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const board = (g: CanvasRenderingContext2D, w: number, h: number, back: string, rim: string) => { g.fillStyle = rim; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 26); g.fill(); g.fillStyle = back; g.beginPath(); g.roundRect(12, 12, w - 24, h - 24, 18); g.fill(); };

export function buildSigns(strip: LightStrip): THREE.Group {
  const group = new THREE.Group(), GREEN = '#006747';
  const steel = basic(nightLight(strip, () => ({ normal: normalize(normalWorld), albedo: vec3(0.3) })));
  const sign = (t: THREE.Texture, w: number, h: number, s: number, at: number, low: number, posts: number[]) => {
    const seen = texture(t) as N;
    // White sheeting 420, green 60, blue and brown like green: cd/m2 per lx, right beside the lamp.
    const m = basic(nightLight(strip, () => ({ normal: normalize(normalWorld), albedo: seen.rgb.mul(0.55), prism: seen.rgb.mul(seen.rgb.mul(0.35).add(0.65)).mul(420) })));
    const x = roadX(s) + at, y = roadY(s) + Math.max(0, land(s, at) * 0), mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.position.set(x, y + low + h / 2, -s); mesh.rotation.y = -0.05;
    group.add(mesh);
    for (const p of posts) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.13, low + h + 1.3, 0.13), steel); g.position.set(x + p, y + (low + h) / 2 - 0.65, -s - 0.12); group.add(g); }
  };
  sign(face(1024, 560, (g) => {
    board(g, 1024, 560, GREEN, '#fff'); g.fillStyle = '#fff'; g.font = '600 122px "DejaVu Sans", Arial, sans-serif';
    [['Rolla', '9'], ['Lebanon', '66'], ['Springfield', '115']].forEach(([a, b], i) => { g.textAlign = 'left'; g.fillText(a, 60, 118 + i * 162); g.textAlign = 'right'; g.fillText(b, 964, 118 + i * 162); });
  }), 5.2, 2.85, 74, 12.4, 2.2, [-1.6, 1.6]);
  sign(face(420, 520, (g) => {
    board(g, 420, 520, '#fff', '#111'); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(20, 20, 380, 480, 12); g.fill();
    g.fillStyle = '#111'; g.textAlign = 'center'; g.font = '600 84px "DejaVu Sans", Arial, sans-serif'; g.fillText('SPEED', 210, 88); g.fillText('LIMIT', 210, 176); g.font = '700 250px "DejaVu Sans", Arial, sans-serif'; g.fillText('70', 210, 350);
  }), 1.22, 1.52, 52, 10.2, 2.1, [0]);
  sign(face(160, 420, (g) => {
    board(g, 160, 420, GREEN, '#fff'); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '600 46px "DejaVu Sans", Arial, sans-serif'; g.fillText('MILE', 80, 62); g.font = '700 92px "DejaVu Sans", Arial, sans-serif'; '195'.split('').forEach((c, i) => g.fillText(c, 80, 144 + i * 100));
  }), 0.3, 0.8, 30, 8.6, 1.2, [0]);
  // Posts with a reflector every 200 ft, and a rail with its own.
  const spots: [number, number, number][] = [];
  for (let s = 14; s < 1500; s += 61) { spots.push([s, 8.4, 1.15], [s + 20, OTHER - 8.4, 1.15]); }
  for (let s = -40; s < 122; s += 15) spots.push([s, 7.62, 0.8]);
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 1.3, 0.03).translate(0, 0.62, 0), steel, spots.length), dot3 = new THREE.InstancedMesh(new THREE.CircleGeometry(0.042, 12), basic(nightLight(strip, () => ({ normal: normalize(normalWorld), albedo: vec3(0.5), prism: vec3(900) }))), spots.length);
  const m = new THREE.Matrix4();
  spots.forEach(([s, t, y], i) => { post.setMatrixAt(i, m.makeTranslation(roadX(s) + t, roadY(s) + y - 1.2, -s)); dot3.setMatrixAt(i, m.makeTranslation(roadX(s) + t, roadY(s) + y, -s + 0.02)); });
  post.frustumCulled = dot3.frustumCulled = false;
  group.add(post, dot3);
  const wave = [[0, 0.47], [0.05, 0.5], [0.05, 0.56], [0, 0.6], [0, 0.64], [0.05, 0.68], [0.05, 0.74], [0, 0.78]], pos: number[] = [], index: number[] = [];
  for (let j = 0; j <= 28; j++) wave.forEach(([d, y], i) => { const s = -46 + j * 6; pos.push(roadX(s) + 7.6 - d, roadY(s) + y, -s); if (i && j) { const a = j * wave.length + i, w = wave.length; index.push(a - w - 1, a, a - w, a - w - 1, a - 1, a); } });
  const rail = new THREE.BufferGeometry(); rail.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rail.setIndex(index); rail.computeVertexNormals();
  group.add(new THREE.Mesh(rail, basic(nightLight(strip, () => { const n = normalize(normalWorld).toVar(); return { normal: n.mul(n.x.greaterThan(0).select(-1, 1)), albedo: vec3(0.32), back: vec3(0.03) }; }), THREE.DoubleSide)));
  return group;
}

/** A lit billboard and, with `town`, street lamps and a few buildings. Returns where the lamps are. */
export function buildTown(strip: LightStrip, town: boolean): { group: THREE.Group; lamps: { s: number; t: number; h: number; cd: number }[] } {
  const group = new THREE.Group(), lamps: { s: number; t: number; h: number; cd: number }[] = [];
  const steel = basic(nightLight(strip, () => ({ normal: normalize(normalWorld), albedo: vec3(0.22) })));
  const ad = texture(face(1400, 408, (g) => {
    const k = g.createLinearGradient(0, 0, 1400, 0); k.addColorStop(0, '#7b1e22'); k.addColorStop(1, '#d9632a'); g.fillStyle = k; g.fillRect(0, 0, 1400, 408);
    g.fillStyle = '#ffe9c2'; g.beginPath(); g.ellipse(210, 220, 128, 92, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(300, 104, 46, 44, 0, 0, 7); g.fill(); g.fillStyle = '#f2a33a'; g.beginPath(); g.moveTo(338, 92); g.lineTo(396, 112); g.lineTo(338, 126); g.fill(); g.fillRect(180, 300, 12, 62); g.fillRect(232, 300, 12, 62);
    g.fillStyle = '#fff3dc'; g.textAlign = 'left'; g.font = '800 116px "DejaVu Serif", Georgia, serif'; g.fillText('Wobbling Goose', 420, 140, 940); g.font = '600 62px "DejaVu Sans", Arial, sans-serif'; g.fillText('PIE UNTIL MIDNIGHT', 424, 250, 900); g.fillStyle = '#ffd071'; g.fillText('9 MILES  -  EXIT 186', 424, 338, 900);
  })) as N;
  const billboard = new THREE.Mesh(new THREE.PlaneGeometry(14.6, 4.27), basic(nightLight(strip, () => ({ normal: normalize(normalWorld), albedo: ad.rgb.mul(0.5), glow: ad.rgb.mul(vec3(1.02, 1, 0.95)).mul(150).mul(fall(-0.1, 1.35, uv().y).mul(0.6).add(0.55)) }))));
  const bs = 122, bt = 27, by = roadY(bs) + 9.6;
  billboard.position.set(roadX(bs) + bt, by + 2.9, -bs); billboard.rotation.y = -0.16;
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 8, 14), steel); stand.position.set(roadX(bs) + bt + 0.4, by - 2.9, -bs - 0.8);
  group.add(billboard, stand);
  if (!town) return { group, lamps };
  for (let s = -58; s < 1100; s += 64) lamps.push({ s, t: 6.4, h: 12.2, cd: 7600 }, { s: s + 32, t: OTHER - 6.4, h: 12.2, cd: 7600 });
  const pole = mergeGeometries([new THREE.CylinderGeometry(0.08, 0.13, 12.4, 8).translate(0, 6.2, 0), new THREE.CylinderGeometry(0.05, 0.06, 2.4, 6).rotateZ(Math.PI / 2 - 0.1).translate(-1.2, 12.3, 0), new RoundLamp().translate(-2.4, 12.35, 0)])!;
  const poles = new THREE.InstancedMesh(pole, steel, lamps.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  lamps.forEach((l, i) => { const own = l.t > OTHER / 2; poles.setMatrixAt(i, m.compose(new THREE.Vector3(roadX(l.s) + l.t + (own ? 2.4 : -2.4), roadY(l.s), -l.s), q.setFromAxisAngle(up, own ? 0 : Math.PI), new THREE.Vector3(1, 1, 1))); });
  poles.frustumCulled = false;
  group.add(poles);
  const r = random(4), block = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), n = 46, blocks = new THREE.InstancedMesh(block, basic(nightLight(strip, () => {
    const p = positionWorld, side = normalWorld.x.abs().greaterThan(0.5).select(p.z, p.x), cell = vec2(side.div(3.1), p.y.div(3.4)), id = cell.floor(), h = fract(sin(dot(id, vec2(12.9898, 78.233))).mul(43758.5453));
    const pane = step(0.2, cell.x.fract()).mul(step(cell.x.fract(), 0.82)).mul(step(0.3, cell.y.fract())).mul(step(cell.y.fract(), 0.8)).mul(step(0.62, h)).mul(step(normalWorld.y.abs(), 0.5));
    return { normal: normalize(normalWorld), albedo: vec3(0.2, 0.18, 0.16), glow: mix(vec3(1.25, 0.95, 0.55), vec3(0.8, 1.02, 1.2), step(0.85, h)).mul(pane).mul(h.mul(26)) };
  })), n);
  for (let i = 0; i < n; i++) { const s = 60 + r() * 1100, right = r() < 0.55, u = 46 + r() * 130, t = right ? u : OTHER - u; blocks.setMatrixAt(i, m.compose(new THREE.Vector3(roadX(s) + t, roadY(s) + land(s, t) - 1.5, -s), q.identity(), new THREE.Vector3(14 + r() * 30, 5 + r() ** 3 * 22, 14 + r() * 24))); }
  blocks.frustumCulled = false;
  group.add(blocks);
  // A fuel stop: a canopy whose underside is the brightest thing for a mile.
  const cs = 300, ct = 52, cy = roadY(cs) + land(cs, ct), canopy = new THREE.Mesh(new THREE.BoxGeometry(26, 1, 17), basic(nightLight(strip, () => ({ normal: normalize(normalWorld), albedo: vec3(0.5), glow: mix(vec3(0.75, 1.02, 1.2).mul(90).mul(step(normalWorld.y.abs(), 0.5)), vec3(0.95, 1, 1.08).mul(420), step(normalWorld.y, -0.5)) }))));
  canopy.position.set(roadX(cs) + ct, cy + 6.4, -cs);
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(60, 44).rotateX(-Math.PI / 2), basic(nightLight(strip, () => ({ normal: vec3(0, 1, 0), albedo: vec3(0.16), flat: true, glow: vec3(0.95, 1, 1.08).mul(9).mul(exp(uv().sub(0.5).mul(vec2(3.2, 3)).pow(2).dot(vec2(1)).mul(-1.6))) }))));
  lot.position.set(roadX(cs) + ct, cy + 1.2, -cs);
  group.add(canopy, lot);
  return { group, lamps };
}
/** A flat lamp head. */
class RoundLamp extends THREE.CylinderGeometry { constructor() { super(0.2, 0.16, 0.12, 10); this.scale(1.8, 1, 0.9); } }

// ---- Sky ----------------------------------------------------------------------------------------------------------
/** Towns behind the hills: direction (x, z), strength in dark skies at 45 degrees, how wide. */
export const towns = [0, 1, 2].map(() => uniform(new THREE.Vector4(0, -1, 0, 0.5)));
export function skyLuminance(dir: N): N {
  const up = max(dir.y, 0).toVar(), flat = normalize(dir.xz.add(vec2(1e-5, 0))).toVar();
  const c = vec3(0.92, 1, 1.12).mul(DARK_SKY).mul(float(1).add(exp(up.mul(-4)).mul(0.9))).toVar();
  // Moonlight in the air: a full moon high up brightens the sky twenty times.
  const toMoon = max(dot(dir, night.moonDir), 0).toVar();
  c.addAssign(vec3(0.62, 0.92, 1.75).mul(night.moon).mul(0.026).mul(exp(up.mul(-3)).mul(0.9).add(0.75)).mul(toMoon.pow(6).mul(1.4).add(1)));
  for (const t of towns) {
    const near = dot(flat, (t as N).xy).toVar(), a = float(1).sub(near).toVar();
    c.addAssign(vec3(TOWN).mul(DARK_SKY).mul((t as N).z).mul(exp(up.mul(-5.5)).mul(5.5).add(0.45)).mul(exp(a.div((t as N).w.mul((t as N).w)).negate()).mul(0.9).add(0.1)));
  }
  return c;
}
export function buildSky(stars = 2600): THREE.Group {
  const group = new THREE.Group();
  const m = basic(Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition)).toVar(), c = skyLuminance(dir).toVar();
    // Thin high cloud, lit from below by the towns and from above by the moon.
    const at = dir.xz.div(max(dir.y, 0.03).add(0.12)), veil = smoothstep(0.45, 0.8, noise(at.mul(0.05)).b.mul(0.6).add(noise(at.mul(0.17)).g.mul(0.4))).mul(smoothstep(0.02, 0.2, dir.y));
    c.mulAssign(veil.mul(0.7).add(1));
    const disc = smoothstep(0.99998, 0.999986, dot(dir, night.moonDir));
    c.addAssign(vec3(MOON).mul(disc).mul(night.moon).mul(25000));
    return clamp(c.mul(uExposure), 0, HALF_MAX);
  })(), THREE.BackSide);
  m.depthWrite = false;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4500, 40, 24), m);
  dome.renderOrder = -10; dome.name = 'sky';
  dome.onBeforeRender = (_r, _s, camera) => { dome.position.copy(camera.position); };
  group.add(dome);
  // Stars by their magnitude: lx at the eye over the pixels they cover. (The engine's catalogue takes their place.)
  const r = random(99), at = new Float32Array(stars * 4), geo = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(2, 2);
  for (let i = 0; i < stars; i++) { const y = r() ** 0.9, a = r() * Math.PI * 2, f = Math.sqrt(1 - y * y), mag = Math.max(-0.5, 5.6 + Math.log10(Math.max(1e-6, r())) * 2); at.set([Math.cos(a) * f, y, Math.sin(a) * f, 2.54e-6 * 10 ** (-0.4 * mag)], i * 4); }
  geo.index = plane.index; geo.setAttribute('position', plane.getAttribute('position')); geo.setAttribute('aStar', new THREE.InstancedBufferAttribute(at, 4)); geo.instanceCount = stars;
  const star = new THREE.NodeMaterial();
  Object.assign(star, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation });
  const vL = varying(float(0), 'vStarL') as N, vP = varying(positionGeometry.xy, 'vStarP') as N;
  star.vertexNode = Fn(() => {
    const s = attribute('aStar', 'vec4') as N, px = float(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)).toVar();
    vL.assign(s.w.mul(exp(float(-0.2).div(max(s.y, 0.05)))).div(px.mul(px).mul(3.2)).mul(uExposure));
    const clip = cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(s.xyz, 0)).xyz, 1)).toVar();
    return vec4(clip.xy.add(positionGeometry.xy.mul(2.2).div(screenSize).mul(2).mul(clip.w)), clip.w.mul(0.9999), clip.w);
  })();
  star.fragmentNode = vec4(vec3(vL.mul(exp(dot(vP, vP).mul(-4)))), 0);
  const mesh = new THREE.Mesh(geo, star);
  mesh.frustumCulled = false; mesh.renderOrder = -9; mesh.name = 'stars';
  group.add(mesh);
  return group;
}
void cos; void SODIUM;
