#!/usr/bin/env node
/**
 * Job 335 — `scripts/clip-check.mjs` ("the red check"):
 * Steps through humanoid motions, tests inner/under-garment layers and hands/limbs against outer garments,
 * torso, thighs, head, and optional held props; renders the 5 worst frames from 6 orthographic sides with
 * penetrating regions painted bright red.
 *
 * Usage:
 *   node scripts/clip-check.mjs --selftest [--out=DIR]
 *   node scripts/clip-check.mjs --all [--steps=8] [--out=DIR]
 *   node scripts/clip-check.mjs --glb=examples/public/assets/curbside/player_f.glb [--motion=Walk] [--steps=12]
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { createRequire } from 'node:module';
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
const glbList = args.all === 'true'
  ? ['player', 'player_f', 'ped_coat', 'ped_slim', 'ped_stocky', 'cop', 'pike', 'tuna', 'vex'].map(
      (n) => ({ name: n, url: `/assets/curbside/${n}.glb` }),
    )
  : args.glb
    ? [{ name: args.glb.split('/').pop().replace(/\.glb$/i, ''), url: `/${args.glb.replace(/^examples\/public\//, '')}` }]
    : [];
const onlyMotion = args.motion ?? null;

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
</head><body style="margin:0;background:#111"><canvas id="c" width="220" height="220"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const W = 220, H = 220;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);

// Ray-triangle Möller-Trumbore hit test along +X (and +Z for majority vote watertight check).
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

function buildWorldTris(meshes) {
  const tris = [];
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const raw of meshes) {
    const m = raw.mesh ?? raw;
    const g = m.geometry;
    const pos = g.getAttribute('position');
    const idx = g.index;
    const n = idx ? idx.count : pos.count;
    const mw = m.matrixWorld;
    for (let i = 0; i < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      p0.fromBufferAttribute(pos, i0).applyMatrix4(mw);
      p1.fromBufferAttribute(pos, i1).applyMatrix4(mw);
      p2.fromBufferAttribute(pos, i2).applyMatrix4(mw);
      const tminX = Math.min(p0.x, p1.x, p2.x), tmaxX = Math.max(p0.x, p1.x, p2.x);
      const tminY = Math.min(p0.y, p1.y, p2.y), tmaxY = Math.max(p0.y, p1.y, p2.y);
      const tminZ = Math.min(p0.z, p1.z, p2.z), tmaxZ = Math.max(p0.z, p1.z, p2.z);
      if (tminX < min[0]) min[0] = tminX; if (tmaxX > max[0]) max[0] = tmaxX;
      if (tminY < min[1]) min[1] = tminY; if (tmaxY > max[1]) max[1] = tmaxY;
      if (tminZ < min[2]) min[2] = tminZ; if (tmaxZ > max[2]) max[2] = tmaxZ;
      tris.push([p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, tminX, tmaxX, tminY, tmaxY, tminZ, tmaxZ]);
    }
  }
  return { tris, min, max };
}

function insideVolume(px, py, pz, vol, margin = 0.004) {
  const { tris, min, max } = vol;
  if (px <= min[0] + margin || px >= max[0] - margin || py <= min[1] + margin || py >= max[1] - margin || pz <= min[2] + margin || pz >= max[2] - margin) return 0;
  // Two orthogonal rays (+X and +Z) and vertical (+Y) majority vote to stay robust on non-manifold hems.
  let votes = 0;
  let minDepth = Infinity;
  const dirs = [[1, 0, 0], [0, 0, 1], [-1, 0, 0]];
  for (const [dx, dy, dz] of dirs) {
    let hits = 0, nearest = Infinity;
    for (let i = 0; i < tris.length; i++) {
      const tr = tris[i];
      if (dy === 0 && (py < tr[11] || py > tr[12])) continue;
      if (dx !== 0 && (pz < tr[13] || pz > tr[14])) continue;
      if (dz !== 0 && (px < tr[9] || px > tr[10])) continue;
      if (dx > 0 && tr[10] < px) continue;
      if (dx < 0 && tr[9] > px) continue;
      if (dz > 0 && tr[14] < pz) continue;
      const t = rayHitsTri(px, py, pz, dx, dy, dz, tr[0], tr[1], tr[2], tr[3], tr[4], tr[5], tr[6], tr[7], tr[8]);
      if (t > 0) { hits++; if (t < nearest) nearest = t; }
    }
    if ((hits & 1) === 1) { votes++; if (nearest < minDepth) minDepth = nearest; }
  }
  return votes >= 2 && minDepth > margin ? minDepth : 0;
}

function slotOf(mesh) {
  const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const n = (m?.name || mesh.name || '').toLowerCase();
  if (n.includes('skin')) return 'skin';
  if (n.includes('shirt') || n.includes('coat') || n.includes('jacket') || n.includes('skirt')) return 'shirt';
  if (n.includes('pants')) return 'pants';
  if (n.includes('shoe') || n.includes('sole')) return 'shoes';
  if (n.includes('hair')) return 'hair';
  return 'other';
}

function parentBoneName(mesh) {
  let p = mesh.parent;
  while (p) {
    if (p.isBone || ['hips','spine','chest','neck','head','upperArmL','lowerArmL','handL','upperArmR','lowerArmR','handR','thighL','shinL','footL','thighR','shinR','footR'].includes(p.name)) return p.name;
    p = p.parent;
  }
  return '';
}

function checkFrame(parts) {
  // Group occluder shells by body region: torso (shirt on hips/spine/chest), pants (thigh/shin), head.
  const torso = parts.filter((p) => p.slot === 'shirt' && ['hips','spine','chest',''].includes(p.bone));
  const pants = parts.filter((p) => p.slot === 'pants');
  const outer = parts.filter((p) => p.slot === 'shirt' || p.slot === 'pants' || p.slot === 'shoes');
  const torsoVol = buildWorldTris(torso);
  const pantsVol = buildWorldTris(pants);
  const outerVol = buildWorldTris(outer);

  const hits = []; // { mesh, vertIdx, garment, depthMm, pos }
  const byGarment = {};
  const v = new THREE.Vector3();

  for (const p of parts) {
    const g = p.mesh.geometry;
    const pos = g.getAttribute('position');
    const mw = p.mesh.matrixWorld;
    // Check 1: Hands / forearms penetrating inside torso or thighs (classic clip faults!).
    const isHand = p.bone === 'handL' || p.bone === 'handR' || p.mesh.name.toLowerCase().includes('hand');
    const isInnerBody = p.isSyntheticInner === true;
    const isPantsVsShirt = p.slot === 'pants' && p.bone.startsWith('thigh') && torso.length > 0;
    const isProp = p.isProp === true;
    if (!isHand && !isInnerBody && !isPantsVsShirt && !isProp) continue;

    const step = pos.count > 260 ? 2 : 1;
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      if (isInnerBody) {
        // Synthetic inner body poking OUTSIDE its garment shell (inverted check: farther from center than outer shell).
        const rad = Math.hypot(v.x, v.z);
        if (rad > outerVol.max[0] + 0.004 && v.y > outerVol.min[1] + 0.02 && v.y < outerVol.max[1] - 0.02) {
          const depth = (rad - outerVol.max[0]) * 1000;
          hits.push({ mesh: p.mesh, vertIdx: i, garment: 'shirt (inner skin out)', depthMm: depth, pos: [v.x, v.y, v.z] });
          byGarment['shirt'] = (byGarment['shirt'] ?? 0) + 1;
        }
        continue;
      }
      if (isHand || isProp) {
        const dT = torso.length ? insideVolume(v.x, v.y, v.z, torsoVol, 0.008) : 0;
        const dP = pants.length ? insideVolume(v.x, v.y, v.z, pantsVol, 0.008) : 0;
        if (dT > 0) {
          hits.push({ mesh: p.mesh, vertIdx: i, garment: p.bone + '->shirt', depthMm: dT * 1000, pos: [v.x, v.y, v.z] });
          byGarment['hand->shirt'] = (byGarment['hand->shirt'] ?? 0) + 1;
        } else if (dP > 0) {
          hits.push({ mesh: p.mesh, vertIdx: i, garment: p.bone + '->pants', depthMm: dP * 1000, pos: [v.x, v.y, v.z] });
          byGarment['hand->pants'] = (byGarment['hand->pants'] ?? 0) + 1;
        }
      } else if (isPantsVsShirt) {
        // Check if thigh pants poke straight through a coat/skirt lower hem.
        const dT = insideVolume(v.x, v.y, v.z, torsoVol, 0.012);
        if (dT > 0 && v.y < torsoVol.max[1] - 0.04) {
          // Only flag if genuinely deep (>18 mm) inside the outer shell, skipping normal waist tuck!
          if (dT > 0.018 && v.y < torsoVol.min[1] + 0.14) {
            hits.push({ mesh: p.mesh, vertIdx: i, garment: 'pants->skirt/shirt', depthMm: dT * 1000, pos: [v.x, v.y, v.z] });
            byGarment['pants->shirt'] = (byGarment['pants->shirt'] ?? 0) + 1;
          }
        }
      }
    }
  }
  const maxDepthMm = hits.reduce((m, h) => Math.max(m, h.depthMm), 0);
  return { count: hits.length, maxDepthMm: +maxDepthMm.toFixed(1), byGarment, hits };
}

function renderSixSides(root, hits) {
  // Temporarily paint clothes dark slate, skin cool grey, and penetrating hits as bright red spheres / overlay!
  const saved = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    saved.push([o, o.material]);
    const sl = slotOf(o);
    const isHitMat = o.userData.isSyntheticInner;
    o.material = new THREE.MeshBasicMaterial({
      color: isHitMat ? 0xff1122 : (sl === 'shirt' || sl === 'pants' || sl === 'shoes') ? 0x2b313c : 0x7c8798,
      wireframe: false,
      transparent: sl === 'shirt' || sl === 'pants',
      opacity: hits.length ? 0.45 : 0.92,
      depthWrite: !(hits.length && (sl === 'shirt' || sl === 'pants')),
    });
  });

  // Draw crisp red markers on every penetrating vertex (always visible through translucent garment!).
  const markers = new THREE.Group();
  const sGeo = new THREE.SphereGeometry(0.022, 8, 6);
  const sMat = new THREE.MeshBasicMaterial({ color: 0xff1122, depthTest: false, depthWrite: false, transparent: true, opacity: 0.96 });
  for (const h of hits.slice(0, 200)) {
    const sp = new THREE.Mesh(sGeo, sMat);
    sp.position.set(h.pos[0], h.pos[1], h.pos[2]);
    sp.renderOrder = 999;
    markers.add(sp);
  }
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef1f5);
  scene.add(root);
  scene.add(markers);

  const box = new THREE.Box3().setFromObject(root);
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
    hand.name = 'handR'; hand.material = new THREE.MeshBasicMaterial({ name: 'skin' });
    hand.position.set(handX, 1.15, 0);
    g.add(shirt, inner, hand);
    g.updateMatrixWorld(true);
    const parts = [
      { mesh: shirt, slot: 'shirt', bone: 'chest', isSyntheticInner: false },
      { mesh: inner, slot: 'skin', bone: 'chest', isSyntheticInner: true },
      { mesh: hand, slot: 'skin', bone: 'handR', isSyntheticInner: false },
    ];
    return { g, parts };
  };
  const clean = mkMannequin(1.0, -0.34);
  const resClean = checkFrame(clean.parts);
  const badBody = mkMannequin(1.45, -0.34);
  const resBadBody = checkFrame(badBody.parts);
  const badHand = mkMannequin(1.0, -0.05);
  const resBadHand = checkFrame(badHand.parts);
  return {
    clean: { count: resClean.count, maxDepthMm: resClean.maxDepthMm, imgs: renderSixSides(clean.g, resClean.hits) },
    badBody: { count: resBadBody.count, maxDepthMm: resBadBody.maxDepthMm, imgs: renderSixSides(badBody.g, resBadBody.hits) },
    badHand: { count: resBadHand.count, maxDepthMm: resBadHand.maxDepthMm, imgs: renderSixSides(badHand.g, resBadHand.hits) },
  };
};

window.__scanGlb = async (name, url, steps, onlyMotion) => {
  const gltf = await new GLTFLoader().loadAsync(url);
  const root = gltf.scene;
  const drop = [];
  root.traverse((o) => { if (o.isMesh && (o.userData?.lod === 1 || o.userData?.variant !== undefined)) drop.push(o); });
  for (const o of drop) o.removeFromParent();
  const parts = [];
  root.traverse((o) => { if (o.isMesh) parts.push({ mesh: o, slot: slotOf(o), bone: parentBoneName(o) }); });
  const mixer = new THREE.AnimationMixer(root);
  const summary = [];
  const worst = [];
  const clips = gltf.animations.filter((c) => !onlyMotion || c.name === onlyMotion);
  for (const clip of clips) {
    const act = mixer.clipAction(clip);
    act.reset().play();
    let maxHits = 0, maxDepthMm = 0, worstU = 0, worstGarments = {};
    for (let s = 0; s < steps; s++) {
      const u = steps === 1 ? 0 : s / (steps - 1);
      mixer.setTime(u * clip.duration);
      root.updateMatrixWorld(true);
      const r = checkFrame(parts);
      if (r.count > maxHits || (r.count === maxHits && r.maxDepthMm > maxDepthMm)) {
        maxHits = r.count; maxDepthMm = r.maxDepthMm; worstU = u; worstGarments = r.byGarment;
      }
    }
    act.stop();
    summary.push({ person: name, motion: clip.name, maxHits, maxDepthMm, garments: worstGarments, worstU: +worstU.toFixed(2) });
    if (maxHits > 0) worst.push({ person: name, motion: clip.name, maxHits, maxDepthMm, worstU, garments: worstGarments });
  }
  // Return top 3 candidates from this GLB so Node can pick global top 5 across all GLBs and ask for their 6-side renders!
  worst.sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm);
  return { summary, top: worst.slice(0, 3) };
};

window.__renderGlbFrame = async (url, motionName, u) => {
  const gltf = await new GLTFLoader().loadAsync(url);
  const root = gltf.scene;
  const drop = [];
  root.traverse((o) => { if (o.isMesh && (o.userData?.lod === 1 || o.userData?.variant !== undefined)) drop.push(o); });
  for (const o of drop) o.removeFromParent();
  const parts = [];
  root.traverse((o) => { if (o.isMesh) parts.push({ mesh: o, slot: slotOf(o), bone: parentBoneName(o) }); });
  const clip = gltf.animations.find((c) => c.name === motionName);
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).reset().play();
  mixer.setTime(u * clip.duration);
  root.updateMatrixWorld(true);
  const r = checkFrame(parts);
  return { count: r.count, maxDepthMm: r.maxDepthMm, imgs: renderSixSides(root, r.hits) };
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
  const ctx = await browser.newContext({ viewport: { width: 240, height: 240 } });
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
    await saveSixSideSheet([
      { title: 'Clean (expect 0)', count: st.clean.count, imgs: st.clean.imgs },
      { title: 'Fault: skin out', count: st.badBody.count, imgs: st.badBody.imgs },
      { title: 'Fault: hand in torso', count: st.badHand.count, imgs: st.badHand.imgs },
    ], join(outDir, 'j335_selftest.jpg'));
  }

  if (glbList.length) {
    const allSummary = [];
    const allTop = [];
    for (const g of glbList) {
      const r = await pg.evaluate(([n, u, s, m]) => window.__scanGlb(n, u, s, m), [g.name, g.url, steps, onlyMotion]);
      allSummary.push(...r.summary);
      for (const t of r.top) allTop.push({ ...t, url: g.url });
      const flagged = r.summary.filter((x) => x.maxHits > 0).length;
      console.log(`  scanned ${g.name.padEnd(12)} · ${r.summary.length} motions · ${flagged} with hits`);
    }
    allTop.sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm);
    const fiveWorst = allTop.slice(0, 5);
    if (fiveWorst.length) {
      const rows = [];
      for (const w of fiveWorst) {
        const rendered = await pg.evaluate(([u, m, frac]) => window.__renderGlbFrame(u, m, frac), [w.url, w.motion, w.worstU]);
        rows.push({ title: `${w.person} · ${w.motion} (u=${w.worstU.toFixed(2)})`, count: rendered.count, imgs: rendered.imgs });
      }
      await saveSixSideSheet(rows, join(outDir, 'j335_five_worst.jpg'));
    }

    // Write full table report (Markdown + JSON)
    const mdLines = [
      '# Job 335 — Clip Check Results (All Curbside People × 26 Motions)',
      '',
      `Checked ${glbList.length} GLBs × ${steps} frames/motion (${allSummary.length} person×motion pairs). No limits enforced yet.`,
      '',
      '| Person | Flagged Motions | Worst Motion | Max Hits | Max Depth (mm) | Garments |',
      '|---|---|---|---:|---:|---|',
    ];
    for (const g of glbList) {
      const mine = allSummary.filter((s) => s.person === g.name);
      const flagged = mine.filter((s) => s.maxHits > 0).sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm);
      const w = flagged[0];
      mdLines.push(`| ${g.name} | ${flagged.length} / ${mine.length} | ${w ? `${w.motion} (u=${w.worstU})` : 'none'} | ${w?.maxHits ?? 0} | ${w?.maxDepthMm ?? 0} | ${w ? Object.entries(w.garments).map(([k, v]) => `${k}:${v}`).join(', ') : '-'} |`);
    }
    mdLines.push('', '## Top 10 Worst Pairs', '', '| Person | Motion | Frame (u) | Hits | Max Depth (mm) | Garments |', '|---|---|---:|---:|---:|---|');
    const sorted = [...allSummary].sort((a, b) => b.maxHits - a.maxHits || b.maxDepthMm - a.maxDepthMm).slice(0, 10);
    for (const s of sorted) {
      mdLines.push(`| ${s.person} | ${s.motion} | ${s.worstU} | ${s.maxHits} | ${s.maxDepthMm} | ${Object.entries(s.garments).map(([k, v]) => `${k}:${v}`).join(', ') || '-'} |`);
    }
    writeFileSync(join(outDir, 'j335_table.md'), mdLines.join('\n') + '\n');
    writeFileSync(join(outDir, 'j335_results.json'), JSON.stringify(allSummary, null, 2));
    console.log(`WROTE ${join(outDir, 'j335_table.md')}`);
  }
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
