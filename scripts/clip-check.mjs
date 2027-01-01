#!/usr/bin/env node
/**
 * Job 335 — `scripts/clip-check.mjs` ("the red check", mended for real `_BLEND` skinning):
 * Builds humanoid GLBs exactly as the game does (`keepHumanoidLod` + `mergeRigidParts` from `avatar.ts`,
 * converting `_blend` / `_BLEND` into real `SkinnedMesh` weights), evaluates skinned world positions with
 * `mesh.applyBoneTransform()`, renders the 5 worst frames from 6 orthographic sides with penetrating points
 * painted bright red, and writes a side-by-side parity proof (`tuna` in `Throw` vs the game's renderer).
 *
 * Usage:
 *   node scripts/clip-check.mjs --selftest [--out=DIR]
 *   node scripts/clip-check.mjs --all [--steps=8] [--guard=1] [--compare=1] [--out=DIR]
 *   node scripts/clip-check.mjs --glb=examples/public/assets/curbside/player_f.glb [--motion=Walk] [--steps=12]
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import { launchGpuBrowser } from './headless-gpu.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split(/=(.*)/s);
    return [k, v ?? 'true'];
  }),
);
const outDir = resolve(args.out ?? 'docs/proof/j335');
const steps = Math.max(3, Number(args.steps ?? 8));
const doSelfTest = args.selftest === 'true' || args.all === 'true';
const useGuard = args.guard === 'true' || args.guard === '1';
const doCompare = args.compare === 'true' || args.compare === '1';
const glbList = args.all === 'true'
  ? ['player', 'player_f', 'ped_coat', 'ped_slim', 'ped_stocky', 'cop', 'pike', 'tuna', 'vex'].map(
      (n) => ({ name: n, url: `/assets/curbside/${n}.glb` }),
    )
  : args.glb
    ? [{ name: args.glb.split('/').pop().replace(/\.glb$/i, ''), url: `/${args.glb.replace(/^examples\/public\//, '')}` }]
    : [];
const onlyMotion = args.motion ?? null;

// Bundle the real `src/assets/humanoid/keepHandsOut.ts` once (external `three`) so `--guard=1` / `--compare=1`
// always measure the exact engine implementation with zero duplication.
const handGuardBundle = (useGuard || doCompare)
  ? buildSync({
      entryPoints: [resolve('src/assets/humanoid/keepHandsOut.ts')],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      external: ['three'],
      write: false,
    }).outputFiles[0].text
  : 'export function createHandGuard() { throw new Error("guard not built"); }';

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png',
};

const PAGE_HTML = `<!doctype html>
<html><head><meta charset="utf-8"/>
<script type="importmap">
{
  "imports": {
    "three": "/node_modules/three/build/three.module.js",
    "three/addons/": "/node_modules/three/examples/jsm/"
  }
}
</script>
</head><body style="margin:0;background:#111"><canvas id="c" width="240" height="240"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createHandGuard } from '/__keepHandsOut.mjs';

const HUMANOID_BONES = [
  'root','hips','spine','chest','neck','head',
  'upperArmL','lowerArmL','handL','upperArmR','lowerArmR','handR',
  'thighL','shinL','footL','thighR','shinR','footR',
];
const HUMANOID_BLEND = '_blend';

const W = 240, H = 240;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);

function slotOfName(name) {
  const n = (name || '').toLowerCase();
  if (n.includes('skin')) return 'skin';
  if (n.includes('shirt') || n.includes('coat') || n.includes('jacket') || n.includes('skirt')) return 'shirt';
  if (n.includes('pants')) return 'pants';
  if (n.includes('shoe') || n.includes('sole')) return 'shoes';
  if (n.includes('hair')) return 'hair';
  return 'other';
}

function shownUnder(o, root) {
  for (let p = o; p && p !== root; p = p.parent) if (!p.visible) return false;
  return true;
}

function plainColor(geo) {
  const from = geo.getAttribute('color');
  const n = geo.getAttribute('position').count;
  const out = new Float32Array(n * 3).fill(1);
  if (from) for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = from.getComponent(i, c);
  return new THREE.BufferAttribute(out, 3);
}

/**
 * Exact replica of \`keepHumanoidLod\` + \`mergeRigidParts\` from \`src/assets/humanoid/avatar.ts\`,
 * plus a \`_partBone\` attribute (index in HUMANOID_BONES) so merged SkinnedMeshes retain part ownership
 * (handL/R, torso shirt, thigh pants, sleeve wrist) for clipping checks.
 */
function prepareCharacterLikeGame(root, keepColor = false) {
  const drop = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    if ((typeof o.userData?.lod === 'number' && o.userData.lod !== 0) || o.userData?.variant !== undefined) drop.push(o);
  });
  for (const o of drop) o.removeFromParent();

  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) meshes.push(o); });
  const invRoot = root.matrixWorld.clone().invert();
  const bones = [];
  const groups = new Map();
  const m = new THREE.Matrix4();
  const boneAt = (bone) => {
    const i = bones.indexOf(bone);
    return i >= 0 ? i : bones.push(bone) - 1;
  };
  for (const mesh of meshes) {
    if (!shownUnder(mesh, root)) continue;
    const bone = mesh.parent ?? root;
    const bi = boneAt(bone);
    const partBoneIdx = HUMANOID_BONES.indexOf(bone.name);
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const key = material.name || material.uuid;
    const geo = mesh.geometry.clone();
    const keep = keepColor ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
    for (const name of Object.keys(geo.attributes)) if (!keep.includes(name)) geo.deleteAttribute(name);
    geo.applyMatrix4(m.multiplyMatrices(invRoot, mesh.matrixWorld));
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    const n = geo.getAttribute('position').count;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    const pBone = new Uint8Array(n).fill(partBoneIdx >= 0 ? partBoneIdx : 255);
    const blend = mesh.geometry.getAttribute(HUMANOID_BLEND) ?? mesh.geometry.getAttribute('_BLEND');
    for (let i = 0; i < n; i++) {
      const wOther = blend ? blend.getY(i) : 0;
      const otherName = blend && wOther > 0 ? HUMANOID_BONES[blend.getX(i)] : null;
      const other = otherName ? root.getObjectByName(otherName) : undefined;
      index[i * 4] = bi;
      weight[i * 4] = other ? 1 - wOther : 1;
      if (!other) continue;
      index[i * 4 + 1] = boneAt(other);
      weight[i * 4 + 1] = wOther;
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
    geo.setAttribute('_partBone', new THREE.Uint8BufferAttribute(pBone, 1));
    if (!groups.has(key)) groups.set(key, { material, mesh, geos: [] });
    groups.get(key).geos.push(geo);
  }
  for (const mesh of meshes) mesh.removeFromParent();
  const skeleton = new THREE.Skeleton(bones);
  const skinned = [];
  for (const { material, mesh, geos } of groups.values()) {
    const withUv = geos.every((g) => g.getAttribute('uv'));
    if (!withUv) for (const g of geos) if (g.getAttribute('uv')) g.deleteAttribute('uv');
    if (keepColor && geos.some((g) => g.getAttribute('color'))) {
      for (const g of geos) g.setAttribute('color', plainColor(g));
    }
    const indexed = geos.every((g) => g.index);
    const merged = mergeGeometries(indexed ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const g of geos) g.dispose();
    if (!merged) continue;
    if (keepColor && merged.getAttribute('color') && !material.vertexColors) {
      material.vertexColors = true;
      material.needsUpdate = true;
    }
    const sm = new THREE.SkinnedMesh(merged, material);
    sm.name = material.name || mesh.name;
    sm.castShadow = mesh.castShadow;
    sm.receiveShadow = mesh.receiveShadow;
    sm.frustumCulled = false;
    root.add(sm);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton);
    skinned.push(sm);
  }
  return { root, skinned, skeleton };
}

/** Return world-space skinned vertex positions for a SkinnedMesh (or regular Mesh). */
function getSkinnedWorldPositions(mesh) {
  const g = mesh.geometry;
  const pos = g.getAttribute('position');
  const n = pos.count;
  const out = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  const mw = mesh.matrixWorld;
  if (mesh.isSkinnedMesh) {
    mesh.skeleton.update();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i);
      mesh.applyBoneTransform(i, v);
      v.applyMatrix4(mw);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
  } else {
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
  }
  return out;
}

function rayHitsTri(ox, oy, oz, dx, dy, dz, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
  const a = e1x * hx + e1y * hy + e1z * hz;
  if (a > -1e-7 && a < 1e-7) return -1;
  const f = 1 / a;
  const sx = ox - ax, sy = oy - ay, sz = oz - az;
  const u = f * (sx * hx + sy * hy + sz * hz);
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = f * (dx * qx + dy * qy + dz * qz);
  if (v < 0 || u + v > 1) return -1;
  const t = f * (e2x * qx + e2y * qy + e2z * qz);
  return t > 1e-5 ? t : -1;
}

function buildSkinnedTris(mesh, worldPos, boneFilter) {
  const g = mesh.geometry;
  const idx = g.index;
  const pb = g.getAttribute('_partBone');
  const n = idx ? idx.count : worldPos.length / 3;
  const tris = [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i += 3) {
    const i0 = idx ? idx.getX(i) : i;
    const i1 = idx ? idx.getX(i + 1) : i + 1;
    const i2 = idx ? idx.getX(i + 2) : i + 2;
    if (boneFilter && pb) {
      if (!boneFilter.has(pb.getX(i0)) && !boneFilter.has(pb.getX(i1)) && !boneFilter.has(pb.getX(i2))) continue;
    }
    const ax = worldPos[i0 * 3], ay = worldPos[i0 * 3 + 1], az = worldPos[i0 * 3 + 2];
    const bx = worldPos[i1 * 3], by = worldPos[i1 * 3 + 1], bz = worldPos[i1 * 3 + 2];
    const cx = worldPos[i2 * 3], cy = worldPos[i2 * 3 + 1], cz = worldPos[i2 * 3 + 2];
    const tminX = Math.min(ax, bx, cx), tmaxX = Math.max(ax, bx, cx);
    const tminY = Math.min(ay, by, cy), tmaxY = Math.max(ay, by, cy);
    const tminZ = Math.min(az, bz, cz), tmaxZ = Math.max(az, bz, cz);
    if (tminX < min[0]) min[0] = tminX; if (tmaxX > max[0]) max[0] = tmaxX;
    if (tminY < min[1]) min[1] = tminY; if (tmaxY > max[1]) max[1] = tmaxY;
    if (tminZ < min[2]) min[2] = tminZ; if (tmaxZ > max[2]) max[2] = tmaxZ;
    tris.push([ax, ay, az, bx, by, bz, cx, cy, cz, tminX, tmaxX, tminY, tmaxY, tminZ, tmaxZ]);
  }
  return { tris, min, max };
}

function insideVolume(px, py, pz, vol, minDepthM = 0.015) {
  const { tris, min, max } = vol;
  if (!tris.length) return 0;
  if (px <= min[0] + minDepthM || px >= max[0] - minDepthM || py <= min[1] + minDepthM || py >= max[1] - minDepthM || pz <= min[2] + minDepthM || pz >= max[2] - minDepthM) return 0;
  let votes = 0, minD = Infinity;
  const dirs = [[1, 0, 0], [0, 0, 1], [-1, 0, 0]];
  for (const [dx, dy, dz] of dirs) {
    let hits = 0, nearest = Infinity;
    for (let i = 0; i < tris.length; i++) {
      const tr = tris[i];
      if (py < tr[11] || py > tr[12]) continue;
      if (dx !== 0 && (pz < tr[13] || pz > tr[14])) continue;
      if (dz !== 0 && (px < tr[9] || px > tr[10])) continue;
      if (dx > 0 && tr[10] < px) continue;
      if (dx < 0 && tr[9] > px) continue;
      if (dz > 0 && tr[14] < pz) continue;
      const t = rayHitsTri(px, py, pz, dx, dy, dz, tr[0], tr[1], tr[2], tr[3], tr[4], tr[5], tr[6], tr[7], tr[8]);
      if (t > 0) { hits++; if (t < nearest) nearest = t; }
    }
    if ((hits & 1) === 1) { votes++; if (nearest < minD) minD = nearest; }
  }
  return votes >= 2 && minD > minDepthM ? minD : 0;
}

const TORSO_BONES = new Set(['hips', 'spine', 'chest'].map((b) => HUMANOID_BONES.indexOf(b)));
const HAND_L_IDX = HUMANOID_BONES.indexOf('handL');
const HAND_R_IDX = HUMANOID_BONES.indexOf('handR');
const ARM_L_IDX = HUMANOID_BONES.indexOf('upperArmL');
const ARM_R_IDX = HUMANOID_BONES.indexOf('upperArmR');
const THIGH_L_IDX = HUMANOID_BONES.indexOf('thighL');
const THIGH_R_IDX = HUMANOID_BONES.indexOf('thighR');
const LOWER_L_IDX = HUMANOID_BONES.indexOf('lowerArmL');
const LOWER_R_IDX = HUMANOID_BONES.indexOf('lowerArmR');

function checkSkinnedFrame(skinned, isSynthetic = false) {
  const posByMesh = new Map();
  for (const m of skinned) posByMesh.set(m, getSkinnedWorldPositions(m));

  const shirtMesh = skinned.find((m) => slotOfName(m.name) === 'shirt');
  const pantsMesh = skinned.find((m) => slotOfName(m.name) === 'pants');
  const skinMesh = skinned.find((m) => slotOfName(m.name) === 'skin' && !m.userData.isSyntheticInner);

  // Build watertight torso shell (shirt vertices owned by hips/spine/chest) and pants shell (excluding normal waistband overlap).
  const torsoVol = shirtMesh ? buildSkinnedTris(shirtMesh, posByMesh.get(shirtMesh), isSynthetic ? null : TORSO_BONES) : { tris: [], min: [0,0,0], max: [0,0,0] };
  const pantsVol = pantsMesh ? buildSkinnedTris(pantsMesh, posByMesh.get(pantsMesh), null) : { tris: [], min: [0,0,0], max: [0,0,0] };

  const hits = [];
  const byGarment = {};
  const addHit = (garment, depthMm, pos) => {
    hits.push({ garment, depthMm, pos });
    byGarment[garment] = (byGarment[garment] ?? 0) + 1;
  };

  // Synthetic inner body poking out through shirt shell (selftest).
  for (const m of skinned) {
    if (!m.userData.isSyntheticInner) continue;
    const wp = posByMesh.get(m);
    for (let i = 0; i < wp.length; i += 3) {
      const x = wp[i], y = wp[i + 1], z = wp[i + 2];
      const rad = Math.hypot(x, z);
      if (rad > torsoVol.max[0] + 0.005 && y > torsoVol.min[1] + 0.02 && y < torsoVol.max[1] - 0.02) {
        addHit('skin->shirt', (rad - torsoVol.max[0]) * 1000, [x, y, z]);
      }
    }
  }

  // Real hands & fingers penetrating torso or thighs deeper than 15 mm (skipping benign tucked waist hem).
  if (skinMesh) {
    const wp = posByMesh.get(skinMesh);
    const pb = skinMesh.geometry.getAttribute('_partBone');
    const n = wp.length / 3;
    for (let i = 0; i < n; i++) {
      const bi = pb ? pb.getX(i) : -1;
      const isHand = isSynthetic ? !skinMesh.userData.isSyntheticInner : (bi === HAND_L_IDX || bi === HAND_R_IDX);
      if (!isHand) continue;
      const x = wp[i * 3], y = wp[i * 3 + 1], z = wp[i * 3 + 2];
      const dT = shirtMesh ? insideVolume(x, y, z, torsoVol, 0.015) : 0;
      if (dT > 0) {
        addHit('hand->shirt', dT * 1000, [x, y, z]);
        continue;
      }
      const dP = pantsMesh ? insideVolume(x, y, z, pantsVol, 0.015) : 0;
      if (dP > 0) addHit('hand->pants', dP * 1000, [x, y, z]);
    }
  }

  // Measure sleeve-cuff to wrist gap for sanity verification (must be < 2 cm on properly skinned GLBs!).
  let wristGapCm = 0;
  if (!isSynthetic && shirtMesh && skinMesh) {
    const swp = posByMesh.get(skinMesh);
    const spb = skinMesh.geometry.getAttribute('_partBone');
    const cwp = posByMesh.get(shirtMesh);
    const cpb = shirtMesh.geometry.getAttribute('_partBone');
    for (const [handB, sleeveB] of [[HAND_L_IDX, ARM_L_IDX], [HAND_R_IDX, ARM_R_IDX]]) {
      const hPts = [];
      let hx = 0, hy = 0, hz = 0;
      for (let i = 0; i < swp.length / 3; i++) {
        if (spb && spb.getX(i) === handB) {
          hPts.push(i);
          hx += swp[i * 3]; hy += swp[i * 3 + 1]; hz += swp[i * 3 + 2];
        }
      }
      if (!hPts.length) continue;
      hx /= hPts.length; hy /= hPts.length; hz /= hPts.length;
      let best = Infinity;
      for (let i = 0; i < cwp.length / 3; i++) {
        const b = cpb ? cpb.getX(i) : -1;
        if (b !== sleeveB && b !== (sleeveB === ARM_L_IDX ? LOWER_L_IDX : LOWER_R_IDX)) continue;
        const d = Math.hypot(cwp[i * 3] - hx, cwp[i * 3 + 1] - hy, cwp[i * 3 + 2] - hz);
        if (d < best) best = d;
      }
      if (best < Infinity) wristGapCm = Math.max(wristGapCm, best * 100);
    }
  }

  const maxDepthMm = hits.reduce((m, h) => Math.max(m, h.depthMm), 0);
  // Suppress intentional waist tuck: pants-vs-shirt waistband is excluded; keep all >15mm visible hand/layer penetrations.
  void THIGH_L_IDX; void THIGH_R_IDX;
  return { count: hits.length, maxDepthMm: +maxDepthMm.toFixed(1), wristGapCm: +wristGapCm.toFixed(2), byGarment, hits };
}

function renderSixSides(root, hits, mode = 'check') {
  const saved = [];
  if (mode === 'check') {
    root.traverse((o) => {
      if (!o.isMesh) return;
      saved.push([o, o.material]);
      const sl = slotOfName(o.name);
      const isHitMat = o.userData.isSyntheticInner;
      o.material = new THREE.MeshBasicMaterial({
        color: isHitMat ? 0xff1122 : (sl === 'shirt' || sl === 'pants' || sl === 'shoes') ? 0x2f3744 : 0x9aa4b2,
        transparent: hits.length > 0 && (sl === 'shirt' || sl === 'pants'),
        opacity: hits.length > 0 && (sl === 'shirt' || sl === 'pants') ? 0.45 : 1.0,
        depthWrite: !(hits.length > 0 && (sl === 'shirt' || sl === 'pants')),
      });
    });
  }
  const markers = new THREE.Group();
  const sGeo = new THREE.SphereGeometry(0.022, 8, 6);
  const sMat = new THREE.MeshBasicMaterial({ color: 0xff1122, depthTest: false, depthWrite: false, transparent: true, opacity: 0.96 });
  if (mode === 'check') {
    for (const h of hits.slice(0, 200)) {
      const sp = new THREE.Mesh(sGeo, sMat);
      sp.position.set(h.pos[0], h.pos[1], h.pos[2]);
      sp.renderOrder = 999;
      markers.add(sp);
    }
  }
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(mode === 'game' ? 0xdde3ec : 0xeef1f5);
  if (mode === 'game') {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7280, 1.35));
    const dl = new THREE.DirectionalLight(0xfff5e8, 1.8);
    dl.position.set(2, 4, 3);
    scene.add(dl);
  }
  scene.add(root);
  scene.add(markers);

  const box = new THREE.Box3().setFromObject(root);
  // Expand box carefully from skinned vertex bounds (SkinnedMesh Box3 uses rest pose unless computed via vertices).
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const wp = getSkinnedWorldPositions(o);
    for (let i = 0; i < wp.length; i += 3) box.expandByPoint(new THREE.Vector3(wp[i], wp[i + 1], wp[i + 2]));
  });
  const c = new THREE.Vector3(), sz = new THREE.Vector3();
  box.getCenter(c); box.getSize(sz);
  const span = Math.max(sz.x, sz.y, sz.z, 0.5) * 0.62;
  const cam = new THREE.OrthographicCamera(-span, span, span, -span, 0.01, 20);
  const dirs = [
    ['+Z front', [0, 0, 3]], ['-Z back', [0, 0, -3]],
    ['+X left', [3, 0, 0]], ['-X right', [-3, 0, 0]],
    ['+Y top', [0, 3, 0.01]], ['-Y bottom', [0, -3, 0.01]],
  ];
  const images = [];
  for (const [label, d] of dirs) {
    cam.position.set(c.x + d[0], c.y + d[1], c.z + d[2]);
    cam.lookAt(c);
    renderer.render(scene, cam);
    images.push({ label, dataUrl: canvas.toDataURL('image/png') });
  }
  scene.remove(markers);
  sGeo.dispose(); sMat.dispose();
  for (const [o, m] of saved) { o.material.dispose(); o.material = m; }
  return images;
}

window.__runSelfTest = () => {
  const mkMannequin = (innerScale, handX) => {
    const g = new THREE.Group();
    const shirt = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.22, 4, 4, 4));
    shirt.name = 'shirt'; shirt.material = new THREE.MeshBasicMaterial({ name: 'shirt' });
    shirt.position.set(0, 1.15, 0);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.30 * innerScale, 0.46, 0.18 * innerScale, 4, 4, 4));
    inner.name = 'inner_skin'; inner.material = new THREE.MeshBasicMaterial({ name: 'skin' });
    inner.userData.isSyntheticInner = true;
    inner.position.set(0, 1.15, 0);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.08, 2, 2, 2));
    hand.name = 'skin'; hand.material = new THREE.MeshBasicMaterial({ name: 'skin' });
    hand.position.set(handX, 1.15, 0);
    g.add(shirt, inner, hand);
    g.updateMatrixWorld(true);
    return { g, meshes: [shirt, inner, hand] };
  };
  const clean = mkMannequin(1.0, -0.34);
  const resClean = checkSkinnedFrame(clean.meshes, true);
  const badBody = mkMannequin(1.45, -0.34);
  const resBadBody = checkSkinnedFrame(badBody.meshes, true);
  const badHand = mkMannequin(1.0, -0.05);
  const resBadHand = checkSkinnedFrame(badHand.meshes, true);
  return {
    clean: { count: resClean.count, maxDepthMm: resClean.maxDepthMm, imgs: renderSixSides(clean.g, resClean.hits) },
    badBody: { count: resBadBody.count, maxDepthMm: resBadBody.maxDepthMm, imgs: renderSixSides(badBody.g, resBadBody.hits) },
    badHand: { count: resBadHand.count, maxDepthMm: resBadHand.maxDepthMm, imgs: renderSixSides(badHand.g, resBadHand.hits) },
  };
};

window.__scanGlb = async (name, url, steps, onlyMotion, useGuard = false) => {
  const gltf = await new GLTFLoader().loadAsync(url);
  const { root, skinned } = prepareCharacterLikeGame(gltf.scene, false);
  const guard = useGuard ? createHandGuard(root) : null;
  const mixer = new THREE.AnimationMixer(root);
  const summary = [];
  const worst = [];
  const clips = gltf.animations.filter((c) => !onlyMotion || c.name === onlyMotion);
  for (const clip of clips) {
    const act = mixer.clipAction(clip);
    act.reset().play();
    let maxHits = 0, maxDepthMm = 0, worstU = 0, worstGarments = {}, maxWristGapCm = 0;
    for (let s = 0; s < steps; s++) {
      const u = steps === 1 ? 0 : s / (steps - 1);
      mixer.setTime(u * clip.duration);
      root.updateMatrixWorld(true);
      if (guard) guard.apply(0);
      const r = checkSkinnedFrame(skinned, false);
      if (r.wristGapCm > maxWristGapCm) maxWristGapCm = r.wristGapCm;
      if (r.count > maxHits || (r.count === maxHits && r.maxDepthMm > maxDepthMm)) {
        maxHits = r.count; maxDepthMm = r.maxDepthMm; worstU = u; worstGarments = r.byGarment;
      }
    }
    act.stop();
    summary.push({ person: name, motion: clip.name, maxHits, maxDepthMm, maxWristGapCm, garments: worstGarments, worstU: +worstU.toFixed(2) });
    if (maxHits > 0) worst.push({ person: name, motion: clip.name, maxHits, maxDepthMm, maxWristGapCm, worstU, garments: worstGarments });
  }
  worst.sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm);
  return { summary, top: worst.slice(0, 3) };
};

window.__benchGuard = async (url, motionName, u, iters = 400) => {
  const gltf = await new GLTFLoader().loadAsync(url);
  const { root } = prepareCharacterLikeGame(gltf.scene, false);
  const clip = gltf.animations.find((c) => c.name === motionName) ?? gltf.animations[0];
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).reset().play();
  mixer.setTime(u * clip.duration);
  root.updateMatrixWorld(true);
  const guard = createHandGuard(root);
  for (let i = 0; i < 40; i++) { mixer.setTime(u * clip.duration); guard.apply(1 / 60); }
  const t0 = performance.now();
  for (let i = 0; i < iters; i++) {
    mixer.setTime(u * clip.duration);
    guard.apply(1 / 60);
  }
  const dt = performance.now() - t0;
  const t1 = performance.now();
  for (let i = 0; i < iters; i++) mixer.setTime(u * clip.duration);
  const base = performance.now() - t1;
  return { totalMs: +(dt / iters).toFixed(4), baseMs: +(base / iters).toFixed(4), guardMs: +((dt - base) / iters).toFixed(4), capsules: guard.capsules.length };
};

window.__renderGlbFrame = async (url, motionName, u, mode = 'check', useGuard = false) => {
  const gltf = await new GLTFLoader().loadAsync(url);
  const { root, skinned } = prepareCharacterLikeGame(gltf.scene, mode === 'game');
  const guard = useGuard ? createHandGuard(root) : null;
  const clip = gltf.animations.find((c) => c.name === motionName);
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).reset().play();
  mixer.setTime(u * clip.duration);
  root.updateMatrixWorld(true);
  if (guard) guard.apply(0);
  const r = checkSkinnedFrame(skinned, false);
  return { count: r.count, maxDepthMm: r.maxDepthMm, wristGapCm: r.wristGapCm, imgs: renderSixSides(root, r.hits, mode) };
};

window.__renderLoop = async (url, motionName, frames = 28, useGuard = false) => {
  const gltf = await new GLTFLoader().loadAsync(url);
  const { root, skinned } = prepareCharacterLikeGame(gltf.scene, true);
  const guard = useGuard ? createHandGuard(root) : null;
  const clip = gltf.animations.find((c) => c.name === motionName);
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).reset().play();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdde3ec);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7280, 1.35));
  const dl = new THREE.DirectionalLight(0xfff5e8, 1.8);
  dl.position.set(2, 4, 3);
  scene.add(dl);
  scene.add(root);
  const cam = new THREE.PerspectiveCamera(34, 1, 0.05, 20);
  cam.position.set(1.25, 1.38, 2.35);
  cam.lookAt(0, 0.96, 0);
  const out = [];
  const dt = clip.duration / frames;
  if (guard) guard.reset();
  for (let i = 0; i < frames; i++) {
    mixer.setTime(i * dt);
    root.updateMatrixWorld(true);
    if (guard) guard.apply(i === 0 ? 0 : dt);
    renderer.render(scene, cam);
    const r = checkSkinnedFrame(skinned, false);
    out.push({ dataUrl: canvas.toDataURL('image/png'), hits: r.count, depth: r.maxDepthMm });
  }
  return { frames: out, durationMs: Math.round(clip.duration * 1000) };
};
window.__ready = true;
</script></body></html>`;

const rootDir = process.cwd();
const server = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (p === '/' || p === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return void res.end(PAGE_HTML);
  }
  if (p === '/__keepHandsOut.mjs') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return void res.end(handGuardBundle);
  }
  const cand = p.startsWith('/node_modules/')
    ? join(rootDir, p)
    : p.startsWith('/assets/')
      ? join(rootDir, 'examples/public', p)
      : join(rootDir, p);
  if (existsSync(cand)) {
    res.writeHead(200, { 'Content-Type': TYPES[extname(cand)] ?? 'application/octet-stream' });
    return void res.end(readFileSync(cand));
  }
  res.writeHead(404);
  res.end('Not found');
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
mkdirSync(outDir, { recursive: true });

async function saveSixSideSheet(rows, outPath) {
  const tw = 220, th = 220, pad = 6;
  const composites = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.imgs.length; c++) {
      const buf = Buffer.from(row.imgs[c].dataUrl.split(',')[1], 'base64');
      const label = Buffer.from(`<svg width="${tw}" height="32"><rect width="${tw}" height="32" fill="rgba(15,23,42,0.72)"/><text x="6" y="13" font-family="sans-serif" font-size="10" fill="#fff">${row.title}</text><text x="6" y="26" font-family="sans-serif" font-size="10" fill="#fda4af">${row.imgs[c].label} · ${row.count} hits</text></svg>`);
      const tile = await sharp(buf).resize(tw, th).composite([{ input: label, left: 0, top: 0 }]).png().toBuffer();
      composites.push({ input: tile, left: pad + c * (tw + pad), top: pad + r * (th + pad) });
    }
  }
  await sharp({
    create: { width: pad + 6 * (tw + pad), height: pad + rows.length * (th + pad), channels: 4, background: { r: 22, g: 24, b: 30, alpha: 1 } },
  }).composite(composites).jpeg({ quality: 86 }).toFile(outPath);
  console.log(`SAVED ${outPath}`);
}

const browser = await launchGpuBrowser('vulkan');
try {
  const ctx = await browser.newContext({ viewport: { width: 260, height: 260 } });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => console.error('PAGEERROR:', e.stack || e.message));
  await pg.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 30_000 });
  await pg.waitForFunction(() => window.__ready === true, null, { timeout: 20_000 });

  if (doSelfTest) {
    const st = await pg.evaluate(() => window.__runSelfTest());
    console.log('=== SELF-TEST ===');
    console.log(`  clean:   hits=${st.clean.count} depth=${st.clean.maxDepthMm}mm (expect 0)`);
    console.log(`  badBody: hits=${st.badBody.count} depth=${st.badBody.maxDepthMm}mm (expect >0)`);
    console.log(`  badHand: hits=${st.badHand.count} depth=${st.badHand.maxDepthMm}mm (expect >0)`);
    if (st.clean.count !== 0 || st.badBody.count === 0 || st.badHand.count === 0) {
      throw new Error('clip-check self-test FAILED');
    }
    if (!doCompare) {
      await saveSixSideSheet([
        { title: 'Clean (expect 0)', count: st.clean.count, imgs: st.clean.imgs },
        { title: 'Fault: skin out', count: st.badBody.count, imgs: st.badBody.imgs },
        { title: 'Fault: hand in torso', count: st.badHand.count, imgs: st.badHand.imgs },
      ], join(outDir, 'j335_selftest.jpg'));
    }
  }

  if (glbList.length && doCompare) {
    const beforeSum = [], afterSum = [], beforeTop = [];
    for (const g of glbList) {
      const rb = await pg.evaluate(([n, u, s, m]) => window.__scanGlb(n, u, s, m, false), [g.name, g.url, steps, onlyMotion]);
      const ra = await pg.evaluate(([n, u, s, m]) => window.__scanGlb(n, u, s, m, true), [g.name, g.url, steps, onlyMotion]);
      beforeSum.push(...rb.summary);
      afterSum.push(...ra.summary);
      for (const t of rb.top) beforeTop.push({ ...t, url: g.url });
      const fb = rb.summary.filter((x) => x.maxHits > 0).length;
      const fa = ra.summary.filter((x) => x.maxHits > 0).length;
      console.log(`  compare ${g.name.padEnd(12)} · ${fb} -> ${fa} / ${rb.summary.length} flagged`);
    }
    const totalPairs = beforeSum.length;
    const beforeFlagged = beforeSum.filter((x) => x.maxHits > 0);
    const afterFlagged = afterSum.filter((x) => x.maxHits > 0);
    const newlyFlagged = afterFlagged.filter((a) => !beforeFlagged.some((b) => b.person === a.person && b.motion === a.motion));
    const benchThrow = await pg.evaluate(() => window.__benchGuard('/assets/curbside/tuna.glb', 'Throw', 0.43, 400));
    const benchIdle = await pg.evaluate(() => window.__benchGuard('/assets/curbside/player.glb', 'Idle', 0.25, 400));
    console.log(`SUMMARY: ${beforeFlagged.length}/${totalPairs} -> ${afterFlagged.length}/${totalPairs} flagged (new: ${newlyFlagged.length})`);
    console.log(`PERF tuna Throw: guard=${benchThrow.guardMs}ms/person (total=${benchThrow.totalMs}, mixer=${benchThrow.baseMs}, caps=${benchThrow.capsules})`);
    console.log(`PERF player Idle: guard=${benchIdle.guardMs}ms/person (total=${benchIdle.totalMs}, mixer=${benchIdle.baseMs}, caps=${benchIdle.capsules})`);

    beforeTop.sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm);
    const fiveWorst = beforeTop.slice(0, 5);
    const sheetRows = [];
    for (const w of fiveWorst) {
      const rb = await pg.evaluate(([u, m, frac]) => window.__renderGlbFrame(u, m, frac, 'check', false), [w.url, w.motion, w.worstU]);
      const ra = await pg.evaluate(([u, m, frac]) => window.__renderGlbFrame(u, m, frac, 'check', true), [w.url, w.motion, w.worstU]);
      sheetRows.push({ title: `BEFORE ${w.person} · ${w.motion} (u=${w.worstU.toFixed(2)})`, count: rb.count, imgs: rb.imgs });
      sheetRows.push({ title: `AFTER  ${w.person} · ${w.motion} (u=${w.worstU.toFixed(2)})`, count: ra.count, imgs: ra.imgs });
    }
    if (sheetRows.length) await saveSixSideSheet(sheetRows, join(outDir, 'j339_five_worst_before_after.jpg'));

    // Animated WebP loop: tuna · Throw before (left) beside after (right), <= 2 MB.
    const loopB = await pg.evaluate(() => window.__renderLoop('/assets/curbside/tuna.glb', 'Throw', 28, false));
    const loopA = await pg.evaluate(() => window.__renderLoop('/assets/curbside/tuna.glb', 'Throw', 28, true));
    const fw = 240, fh = 240;
    const rawFrames = [];
    const delays = [];
    const stepMs = Math.max(40, Math.round(loopB.durationMs / loopB.frames.length));
    for (let i = 0; i < loopB.frames.length; i++) {
      const bBuf = Buffer.from(loopB.frames[i].dataUrl.split(',')[1], 'base64');
      const aBuf = Buffer.from(loopA.frames[i].dataUrl.split(',')[1], 'base64');
      const lblL = Buffer.from(`<svg width="${fw}" height="24"><rect width="${fw}" height="24" fill="rgba(15,23,42,0.72)"/><text x="6" y="16" font-family="sans-serif" font-size="11" fill="#fda4af">Before (${loopB.frames[i].hits} hits)</text></svg>`);
      const lblR = Buffer.from(`<svg width="${fw}" height="24"><rect width="${fw}" height="24" fill="rgba(15,23,42,0.72)"/><text x="6" y="16" font-family="sans-serif" font-size="11" fill="#86efac">After (${loopA.frames[i].hits} hits)</text></svg>`);
      const frameRaw = await sharp({
        create: { width: fw * 2, height: fh, channels: 4, background: { r: 221, g: 227, b: 236, alpha: 1 } },
      }).composite([
        { input: bBuf, left: 0, top: 0 },
        { input: aBuf, left: fw, top: 0 },
        { input: lblL, left: 0, top: 0 },
        { input: lblR, left: fw, top: 0 },
      ]).raw().toBuffer();
      rawFrames.push(frameRaw);
      delays.push(i === 0 ? 180 : stepMs);
    }
    const loopPath = join(outDir, 'j339_tuna_throw_loop.webp');
    await sharp(Buffer.concat(rawFrames), {
      raw: { width: fw * 2, height: fh * rawFrames.length, channels: 4, pageHeight: fh },
    }).webp({ loop: 0, delay: delays, quality: 72, effort: 4 }).toFile(loopPath);
    const loopBytes = readFileSync(loopPath).length;
    console.log(`SAVED ${loopPath} (${(loopBytes / 1024).toFixed(1)} KB, limit 2048 KB)`);

    const mdLines = [
      '# Job 339 — `keepHandsOut` Hand Guard Results (Before vs After)',
      '',
      `Checked ${glbList.length} GLBs × ${steps} frames/motion (${totalPairs} pairs). Threshold > 15 mm; waist-hem tuck excluded.`,
      '',
      `- **Before:** \`${beforeFlagged.length} / ${totalPairs}\` pairs clip > 15 mm`,
      `- **After:** \`${afterFlagged.length} / ${totalPairs}\` pairs clip > 15 mm (**new:** \`${newlyFlagged.length}\`)`,
      `- **CPU cost (Quadro P1000 headless Chrome, 400 warm iters):** \`${benchThrow.guardMs} ms/person\` on \`tuna · Throw\` (\`${benchThrow.capsules}\` capsules), \`${benchIdle.guardMs} ms/person\` on \`player · Idle\``,
      '',
      '| Person | Motion | Before Hits | Before Depth (mm) | After Hits | After Depth (mm) | New? |',
      '|---|---|---:|---:|---:|---:|---|',
    ];
    for (const a of afterSum) {
      const b = beforeSum.find((x) => x.person === a.person && x.motion === a.motion);
      if ((b?.maxHits ?? 0) === 0 && a.maxHits === 0) continue;
      mdLines.push(`| ${a.person} | ${a.motion} | ${b?.maxHits ?? 0} | ${b?.maxDepthMm ?? 0} | ${a.maxHits} | ${a.maxDepthMm} | ${(b?.maxHits ?? 0) === 0 && a.maxHits > 0 ? 'YES' : 'no'} |`);
    }
    if (!beforeFlagged.length && !afterFlagged.length) mdLines.push('| (none) | - | 0 | 0 | 0 | 0 | no |');
    writeFileSync(join(outDir, 'j339_table.md'), mdLines.join('\n') + '\n');
    writeFileSync(join(outDir, 'j339_compare.json'), JSON.stringify({ beforeFlagged, afterFlagged, newlyFlagged, benchThrow, benchIdle }, null, 2));
    console.log(`WROTE ${join(outDir, 'j339_table.md')}`);
  } else if (glbList.length) {
    const allSummary = [];
    const allTop = [];
    for (const g of glbList) {
      const r = await pg.evaluate(([n, u, s, m, ug]) => window.__scanGlb(n, u, s, m, ug), [g.name, g.url, steps, onlyMotion, useGuard]);
      allSummary.push(...r.summary);
      for (const t of r.top) allTop.push({ ...t, url: g.url });
      const flagged = r.summary.filter((x) => x.maxHits > 0).length;
      const maxGap = Math.max(...r.summary.map((x) => x.maxWristGapCm || 0));
      console.log(`  scanned ${g.name.padEnd(12)} · ${r.summary.length} motions · ${flagged} flagged · maxWristGap=${maxGap.toFixed(2)}cm`);
    }

    if (args.all === 'true') {
      const chk = await pg.evaluate(([ug]) => window.__renderGlbFrame('/assets/curbside/tuna.glb', 'Throw', 0.43, 'check', ug), [useGuard]);
      const gm = await pg.evaluate(([ug]) => window.__renderGlbFrame('/assets/curbside/tuna.glb', 'Throw', 0.43, 'game', ug), [useGuard]);
      console.log(`PARITY tuna Throw u=0.43: hits=${chk.count} depth=${chk.maxDepthMm}mm wristGap=${chk.wristGapCm}cm`);
      await saveSixSideSheet([
        { title: 'clip-check (skinned) · tuna Throw u=0.43', count: chk.count, imgs: chk.imgs },
        { title: 'game renderer (skinned) · tuna Throw u=0.43', count: gm.count, imgs: gm.imgs },
      ], join(outDir, 'j335_tuna_throw_parity.jpg'));
    }

    allTop.sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm);
    const fiveWorst = allTop.slice(0, 5);
    if (fiveWorst.length) {
      const rows = [];
      for (const w of fiveWorst) {
        const rendered = await pg.evaluate(([u, m, frac, ug]) => window.__renderGlbFrame(u, m, frac, 'check', ug), [w.url, w.motion, w.worstU, useGuard]);
        rows.push({ title: `${w.person} · ${w.motion} (u=${w.worstU.toFixed(2)})`, count: rendered.count, imgs: rendered.imgs });
      }
      await saveSixSideSheet(rows, join(outDir, 'j335_five_worst.jpg'));
    }

    const mdLines = [
      '# Job 335 — Clip Check Results (Skinned like `avatar.ts`, All Curbside People × 26 Motions)',
      '',
      `Checked ${glbList.length} GLBs × ${steps} frames/motion (${allSummary.length} person×motion pairs). Depth threshold > 15 mm; waist-hem tuck excluded. Guard: ${useGuard ? 'ON' : 'OFF'}.`,
      '',
      '| Person | Flagged Motions | Worst Motion | Max Hits | Max Depth (mm) | Max Wrist Gap (cm) | Garments |',
      '|---|---|---|---:|---:|---:|---|',
    ];
    for (const g of glbList) {
      const mine = allSummary.filter((s) => s.person === g.name);
      const flagged = mine.filter((s) => s.maxHits > 0).sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm);
      const w = flagged[0];
      const maxGap = Math.max(...mine.map((x) => x.maxWristGapCm || 0));
      mdLines.push(`| ${g.name} | ${flagged.length} / ${mine.length} | ${w ? `${w.motion} (u=${w.worstU.toFixed(2)})` : 'none'} | ${w?.maxHits ?? 0} | ${w?.maxDepthMm ?? 0} | ${maxGap.toFixed(2)} | ${w ? Object.entries(w.garments).map(([k, v]) => `${k}:${v}`).join(', ') : '-'} |`);
    }
    mdLines.push('', '## Top 10 Worst Pairs', '', '| Person | Motion | Frame (u) | Hits | Max Depth (mm) | Garments |', '|---|---|---:|---:|---:|---|');
    const sorted = [...allSummary].filter((s) => s.maxHits > 0).sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm).slice(0, 10);
    for (const s of sorted) {
      mdLines.push(`| ${s.person} | ${s.motion} | ${s.worstU.toFixed(2)} | ${s.maxHits} | ${s.maxDepthMm} | ${Object.entries(s.garments).map(([k, v]) => `${k}:${v}`).join(', ')} |`);
    }
    if (!sorted.length) mdLines.push('| (none) | - | - | 0 | 0 | - |');
    writeFileSync(join(outDir, 'j335_table.md'), mdLines.join('\n') + '\n');
    writeFileSync(join(outDir, 'j335_results.json'), JSON.stringify(allSummary, null, 2));
    console.log(`WROTE ${join(outDir, 'j335_table.md')}`);
  }
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
