/**
 * Job 205: Vietnamese lacquer (sơn mài) environment for the water puppet pond (Study A).
 * Pure WebGPU / WebGL 2 TSL (no `.assign()`/`toVar()` outside Fn(), no external assets).
 *
 * Respects `docs/roadmap/mo.md` Faith & motif rules:
 *   - Plain block placeholder on the far center shore for the water puppet pavilion
 *     (Studio agent is redrawing its roof — do NOT build the roof from the present sheet).
 *   - Small stone church & bell tower on the far right shore (after Phát Diệm) as quiet
 *     scenery only — never an enemy, weapon, power, price, or joke.
 *   - ZERO Buddhist motifs (no Buddha, pagoda, temple pavilion, lotus throne, or prayer beads).
 */
import * as T from 'three/webgpu';
import {
  abs,
  color,
  cos,
  float,
  mix,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
} from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface LacquerEnv {
  readonly group: T.Group;
  readonly materialCount: number;
  readonly waterMat: T.MeshBasicNodeMaterial;
  setReveal(t01: number): void;
  update(time: number, camX: number): void;
  dispose(): void;
}

/** Deterministic PRNG for procedural eggshell craquelure, gold leaf & lacquer grain. */
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Deep warm-umber rubbed sơn mài sky backdrop with fine lacquer brush grain & gold dust. */
function createSkyTexture(): T.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20501);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#0a0503');
  grad.addColorStop(0.45, '#160b06');
  grad.addColorStop(0.85, '#241209');
  grad.addColorStop(1.0, '#180c06');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal rubbed lacquer brush variation
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(66,34,16,0.08)' : 'rgba(8,4,2,0.14)';
    ctx.fillRect(rnd() * w, rnd() * h, 40 + rnd() * 140, 1 + rnd() * 3);
  }
  // Sparse fine gold-dust (nhũ vàng) lacquer flecks
  for (let i = 0; i < 190; i++) {
    ctx.fillStyle = `rgba(218,176,84,${0.06 + rnd() * 0.16})`;
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 1.5);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Crushed eggshell (cẩn trứng) craquelure CanvasTexture (Voronoi-style angular tesserae). */
function createEggshellTexture(): T.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rnd = makeRng(20511);
  const count = 155;
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i < count; i++) pts.push([rnd() * size, rnd() * size, 0.88 + rnd() * 0.12]);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let d1 = 1e9;
      let d2 = 1e9;
      let shade = 1;
      for (let i = 0; i < count; i++) {
        let dx = Math.abs(x - pts[i][0]);
        let dy = Math.abs(y - pts[i][1]);
        if (dx > size * 0.5) dx = size - dx;
        if (dy > size * 0.5) dy = size - dy;
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          shade = pts[i][2];
        } else if (d < d2) {
          d2 = d;
        }
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      const crack = edge < 1.15 ? 0.28 : edge < 1.9 ? 0.78 : 1.0;
      const o = (y * size + x) * 4;
      img.data[o] = Math.round(230 * shade * crack);
      img.data[o + 1] = Math.round(216 * shade * crack);
      img.data[o + 2] = Math.round(184 * shade * crack);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/**
 * Authentic beaten gold leaf (dát vàng) — organic rubbed mottling & delicate worn lacquer seams
 * (NO high-contrast uniform grid checkerboard!).
 */
function createGoldLeafTexture(): T.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20522);
  ctx.fillStyle = '#c99c3c';
  ctx.fillRect(0, 0, size, size);

  // Soft overlapping rubbed leaf clouds
  for (let i = 0; i < 95; i++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const rad = 22 + rnd() * 54;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    const bright = rnd() > 0.45;
    g.addColorStop(0, bright ? 'rgba(242,208,118,0.22)' : 'rgba(138,94,30,0.20)');
    g.addColorStop(1, 'rgba(200,155,58,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  // Very faint overlapping gold-leaf square hairlines (only ~5% shift!)
  ctx.strokeStyle = 'rgba(72,48,18,0.16)';
  ctx.lineWidth = 1;
  for (let p = 64; p < size; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  // Fine rubbed horizontal brush wear & dark lacquer pinholes
  for (let i = 0; i < 620; i++) {
    ctx.fillStyle = rnd() > 0.42 ? 'rgba(28,18,9,0.24)' : 'rgba(255,235,172,0.20)';
    ctx.fillRect(rnd() * size, rnd() * size, 2 + rnd() * 14, 1 + rnd() * 1.6);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Tapered lacquer cloud ribbon filled with crushed eggshell craquelure alpha silhouette. */
function createCloudTexture(): T.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20544);
  ctx.clearRect(0, 0, w, h);

  // Layered soft ribbon ellipses mimicking the inlaid cloud wisps of Study A
  const lobes: Array<[number, number, number, number]> = [
    [52, 39, 34, 9], [86, 32, 42, 14], [128, 28, 48, 17],
    [168, 33, 44, 13], [204, 40, 34, 8], [116, 42, 62, 9],
  ];
  ctx.fillStyle = '#ddd0af';
  for (const [x, y, rx, ry] of lobes) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle eggshell crackle lines inside the silhouette
  ctx.globalCompositeOperation = 'source-atop';
  ctx.strokeStyle = 'rgba(42,26,16,0.42)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 65; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 26, y + (rnd() - 0.5) * 18);
    ctx.stroke();
  }
  // Warm lacquer shadow along the underside of the cloud ribbon
  const sg = ctx.createLinearGradient(0, 12, 0, h - 8);
  sg.addColorStop(0, 'rgba(255,244,218,0.22)');
  sg.addColorStop(0.65, 'rgba(220,204,168,0)');
  sg.addColorStop(1, 'rgba(48,30,16,0.35)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, h);

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Warm terracotta Vietnamese clay roof tile courses for the far-shore stone church nave. */
function createRoofTileTexture(): T.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20533);
  ctx.fillStyle = '#33150e';
  ctx.fillRect(0, 0, size, size);
  const rows = 8;
  const cols = 8;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = 0.78 + rnd() * 0.34;
      ctx.fillStyle = `rgb(${Math.round(142 * t)},${Math.round(58 * t)},${Math.round(35 * t)})`;
      ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
      ctx.fillStyle = 'rgba(220,178,104,0.14)';
      ctx.fillRect(c * cw + 1, r * rh + rh - 3, cw - 2, 2);
    }
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(3, 1.4);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export function buildLacquerPond(roomHalfW: number, roomHalfH: number): LacquerEnv {
  const group = new T.Group();
  const skyTex = createSkyTexture();
  const eggshellTex = createEggshellTexture();
  const goldTex = createGoldLeafTexture();
  const cloudTex = createCloudTexture();
  const tileTex = createRoofTileTexture();

  const uTime: N = uniform(0);
  const uReveal: N = uniform(1.0); // 0 -> 1 rubbed-in arrival: gold leaf first, then jade lacquer!
  const uCamX: N = uniform(0);

  // ---- Shared materials (11 new materials + 16 base = 27 total, well under 40!) ----
  // 1. Glossy olive-jade lacquer pond water: broken gold-leaf moon path, fire/church reflections, rubbed arrival
  const waterMat = new T.MeshBasicNodeMaterial();
  const q: N = uv();
  const wp: N = positionWorld;

  // Noise-warped organic rubbed-in reveal front (gold emerges first, jade follows behind!)
  const warp: N = sin(wp.x.mul(0.85).add(wp.z.mul(1.1))).mul(0.09)
    .add(cos(wp.x.mul(1.9).sub(wp.z.mul(1.4))).mul(0.045));
  const rDist: N = wp.xz.length().div(14.0).add(warp);
  const revealGold: N = smoothstep(rDist.sub(0.20), rDist.add(0.05), uReveal.mul(1.40));
  const revealColor: N = smoothstep(rDist.sub(0.04), rDist.add(0.16), uReveal.mul(1.16));

  const waveA: N = sin(wp.z.mul(1.9).add(uTime.mul(1.05)).add(wp.x.mul(0.35))).mul(0.018);
  const waveB: N = cos(wp.x.mul(1.3).sub(uTime.mul(0.85)).add(wp.z.mul(0.45))).mul(0.016);
  const goldSample: N = texture(goldTex, q.mul(vec2(3.8, 3.2)).add(vec2(waveA, waveB))).rgb;

  // Deep olive-jade lacquer base warming to dark brown edges (matching Study A!)
  const edgeFade: N = smoothstep(0.56, 1.0, abs(q.x.sub(0.5)).mul(2.0).max(abs(q.y.sub(0.5)).mul(2.0)));
  const jadeNoise: N = sin(wp.x.mul(0.48).add(wp.z.mul(0.33))).mul(0.5).add(0.5);
  const jade: N = mix(mix(color(0x162218), color(0x21291c), jadeNoise.mul(0.55)), color(0x0f0b07), edgeFade);

  // Broken organic gold-leaf moon path tracking camera parallax (NOT uniform parallel stripes!)
  const pathCenter: N = float(4.35).add(uCamX.mul(0.36)).add(sin(wp.z.mul(0.55).add(uTime.mul(0.3))).mul(0.42));
  const moonSpread: N = smoothstep(2.9, 0.08, abs(wp.x.sub(pathCenter)));
  const hStroke1: N = sin(wp.z.mul(4.6).sub(uTime.mul(1.25)).add(sin(wp.x.mul(1.4)).mul(1.8)));
  const hStroke2: N = sin(wp.z.mul(11.3).sub(uTime.mul(0.75)).add(cos(wp.x.mul(2.1).add(wp.z.mul(0.7))).mul(1.6)));
  const breakMask: N = smoothstep(0.15, 0.85, hStroke1.mul(0.55).add(hStroke2.mul(0.45)).mul(0.5).add(0.5));
  const moonSheen: N = moonSpread.mul(pow(breakMask, 2.2).mul(0.88).add(0.12))
    .mul(smoothstep(-8.2, 6.5, wp.z).mul(0.48).add(0.52));

  // Soft vertical lacquer reflections of the pavilion block & far stone church + bell tower
  const pavRipple: N = sin(wp.z.mul(7.2).add(uTime.mul(0.85)).add(wp.x.mul(1.2))).mul(0.3).add(0.7);
  const pavRefl: N = smoothstep(3.2, 0.25, abs(wp.x)).mul(smoothstep(-1.5, -7.8, wp.z)).mul(0.28).mul(pavRipple);
  const churchRefl: N = smoothstep(1.9, 0.2, abs(wp.x.sub(7.4))).mul(smoothstep(-1.2, -7.8, wp.z)).mul(0.26).mul(pavRipple);

  // Subtle golden glow rings under the 4 calm decorative floating water fires
  const fireCoords: Array<[number, number]> = [
    [-8.4, 2.1], [-7.4, -5.2], [8.2, -4.3], [7.8, 4.9],
  ];
  let fireGlow: N = float(0);
  for (const [fx, fz] of fireCoords) {
    const fd: N = wp.xz.sub(vec2(fx, fz)).length();
    fireGlow = fireGlow.add(smoothstep(1.75, 0.0, fd).mul(0.36));
  }

  const lacquerBase: N = jade
    .add(goldSample.mul(moonSheen.mul(0.95).add(fireGlow)))
    .add(color(0x8e4222).mul(pavRefl))
    .add(color(0xcdbda0).mul(churchRefl));

  const arrivalGoldRim: N = revealGold.sub(revealColor).max(0);
  waterMat.colorNode = mix(
    color(0x0b0704),
    mix(goldSample.mul(0.68), lacquerBase, revealColor),
    revealGold,
  ).add(goldSample.mul(arrivalGoldRim.mul(0.85)));

  // 2. Eggshell moon material (inlaid warm ivory craquelure with subtle inner warmth)
  const moonMat = new T.MeshBasicNodeMaterial();
  moonMat.colorNode = texture(eggshellTex, uv().mul(1.15)).rgb.mul(color(0xfaeccd));

  // 3. Soft moonlit eggshell stone church limestone (lit naturally, NOT glowing bright white!)
  const stoneMat = new T.MeshStandardNodeMaterial({ color: 0xafa38d, roughness: 0.78, metalness: 0.04 });
  stoneMat.colorNode = texture(eggshellTex, uv().mul(2.1)).rgb.mul(color(0x9b8f79));

  // 4. Warm-umber rubbed sky backdrop
  const skyMat = new T.MeshBasicNodeMaterial();
  skyMat.colorNode = texture(skyTex, uv()).rgb;

  // 5. Eggshell cloud ribbon (transparent cutout)
  const cloudMat = new T.MeshBasicNodeMaterial({ transparent: true, opacity: 0.88, depthWrite: false });
  const cSample: N = texture(cloudTex, uv());
  cloudMat.colorNode = cSample.rgb;
  cloudMat.opacityNode = cSample.a.mul(0.85);

  // 6. Stone pond rim curb with rubbed bronze-gold fleck
  const rimMat = new T.MeshStandardNodeMaterial({ color: 0x3b2a1c, roughness: 0.45, metalness: 0.25 });
  rimMat.colorNode = mix(color(0x281c13), texture(goldTex, uv().mul(vec2(5.0, 1.0))).rgb, float(0.28));

  // 7. Plain dark-brown lacquered pavilion block placeholder (NO roof yet!)
  const pavilionBlockMat = new T.MeshStandardNodeMaterial({ color: 0x2e1b12, roughness: 0.36, metalness: 0.16 });

  // 8. Terracotta clay roof tiles for the far-shore church nave
  const churchRoofMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.58 });
  churchRoofMat.colorNode = texture(tileTex, uv()).rgb;

  // 9. Dark lacquer wood / arch recess / tree trunks
  const darkWoodMat = new T.MeshStandardNodeMaterial({ color: 0x150d08, roughness: 0.78 });

  // 10. Eggshell + gold-dappled organic tree canopy (high-freq crackle breaks up smooth lobes!)
  const canopyMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.14 });
  const cEgg: N = texture(eggshellTex, uv().mul(4.5)).rgb;
  const cGold: N = texture(goldTex, uv().mul(3.2)).rgb;
  const cDapple: N = smoothstep(0.32, 0.78, cEgg.r).mul(smoothstep(0.34, 0.88, uv().y));
  canopyMat.colorNode = mix(color(0x13160f), mix(cEgg, cGold, float(0.45)), cDapple.mul(0.68));

  // 11. Pond lily pads + floating water fire glow (amber-gold flames & delicate ripple rings, never vermilion!)
  const padMat = new T.MeshStandardNodeMaterial({ color: 0x2c3825, roughness: 0.52, side: T.DoubleSide });
  const flameMat = new T.MeshBasicNodeMaterial({ color: 0xffd570, transparent: true, opacity: 0.94, depthWrite: false });
  const goldTrimMat = new T.MeshStandardNodeMaterial({ color: 0xd9b55c, roughness: 0.28, metalness: 0.82 });

  // Note: total materials added = 12 (28 total <= 40 budget!)

  // ---- Pond water surface ----
  const pond = new T.Mesh(new T.PlaneGeometry(roomHalfW * 2 + 1.2, roomHalfH * 2 + 1.2), waterMat);
  pond.rotation.x = -Math.PI / 2;
  pond.position.y = -0.025;
  group.add(pond);

  // Stone pond rim curbs (4 sides merged into 1 InstancedMesh -> 1 draw!)
  const curbH = 0.44;
  const curbW = 0.58;
  const curbGeo = new T.BoxGeometry(1, curbH, 1);
  const curbs: Array<[number, number, number, number]> = [
    [0, -roomHalfH - curbW * 0.5, roomHalfW * 2 + curbW * 2, curbW],
    [0, roomHalfH + curbW * 0.5, roomHalfW * 2 + curbW * 2, curbW],
    [-roomHalfW - curbW * 0.5, 0, curbW, roomHalfH * 2],
    [roomHalfW + curbW * 0.5, 0, curbW, roomHalfH * 2],
  ];
  const tmpM = new T.Object3D();
  const curbIM = new T.InstancedMesh(curbGeo, rimMat, curbs.length);
  curbs.forEach(([cx, cz, sx, sz], i) => {
    tmpM.position.set(cx, curbH * 0.35, cz);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(sx, 1, sz);
    tmpM.updateMatrix();
    curbIM.setMatrixAt(i, tmpM.matrix);
  });
  curbIM.instanceMatrix.needsUpdate = true;
  group.add(curbIM);

  // ---- Rubbed lacquer sky backdrop, eggshell moon & drifting cloud ribbons (clear of phone top HUD!) ----
  const skyBackdrop = new T.Mesh(new T.PlaneGeometry(68, 20), skyMat);
  skyBackdrop.position.set(0, 4.6, -18.5);
  group.add(skyBackdrop);

  const moon = new T.Mesh(new T.CircleGeometry(1.18, 32), moonMat);
  moon.position.set(5.15, 4.7, -16.6);
  group.add(moon);

  const cloudGeo = new T.PlaneGeometry(1, 1);
  const clouds: Array<[number, number, number, number]> = [
    [-2.8, 4.55, 5.4, 1.05],
    [0.5, 3.85, 3.6, 0.72],
    [9.2, 4.5, 4.0, 0.8],
  ];
  const cloudMeshes: T.Mesh[] = [];
  for (const [x, y, w, h] of clouds) {
    const c = new T.Mesh(cloudGeo, cloudMat);
    c.position.set(x, y, -16.4);
    c.scale.set(w, h, 1);
    group.add(c);
    cloudMeshes.push(c);
  }

  // ---- Plain block placeholder for the village pavilion (NO roof yet per 17:30 UTC note!) ----
  const pavPlaceholder = new T.Mesh(new T.BoxGeometry(6.8, 2.15, 1.25), pavilionBlockMat);
  pavPlaceholder.position.set(0, 0.98, -roomHalfH - 1.25);
  group.add(pavPlaceholder);

  // ---- Small stone church & bell tower on far right shore (after Phát Diệm; quiet scenery only!) ----
  const church = new T.Group();
  church.position.set(8.6, 0.16, -roomHalfH - 4.9);
  church.scale.setScalar(0.76);

  const nave = new T.Mesh(new T.BoxGeometry(3.1, 1.65, 4.4), stoneMat);
  nave.position.y = 0.82;
  // Proper triangular gable front & back walls
  const gableShape = new T.Shape();
  gableShape.moveTo(-1.55, 0);
  gableShape.lineTo(1.55, 0);
  gableShape.lineTo(0, 1.22);
  gableShape.closePath();
  const gableGeo = new T.ExtrudeGeometry(gableShape, { depth: 4.4, bevelEnabled: false });
  gableGeo.translate(0, 1.65, -2.2);
  const gableBody = new T.Mesh(gableGeo, stoneMat);
  // Crisp pitched terracotta roof planes meeting cleanly along the ridge
  const roofSlopeGeo = new T.BoxGeometry(2.15, 0.12, 4.85);
  const roofL = new T.Mesh(roofSlopeGeo, churchRoofMat);
  roofL.position.set(-0.92, 2.2, 0);
  roofL.rotation.z = 0.67;
  const roofR = new T.Mesh(roofSlopeGeo, churchRoofMat);
  roofR.position.set(0.92, 2.2, 0);
  roofR.rotation.z = -0.67;
  // Front arched doorway + small oculus window + side arched recesses
  const door = new T.Mesh(new T.PlaneGeometry(0.62, 0.96), darkWoodMat);
  door.position.set(0, 0.48, 2.215);
  const oculus = new T.Mesh(new T.CircleGeometry(0.2, 14), darkWoodMat);
  oculus.position.set(0, 1.88, 2.215);
  const winGeo = new T.PlaneGeometry(0.32, 0.56);
  const winIM = new T.InstancedMesh(winGeo, darkWoodMat, 4);
  [-1.25, -0.35, 0.55, 1.45].forEach((wz, i) => {
    tmpM.position.set(-1.56, 0.88, wz);
    tmpM.rotation.set(0, -Math.PI / 2, 0);
    tmpM.scale.set(1, 1, 1);
    tmpM.updateMatrix();
    winIM.setMatrixAt(i, tmpM.matrix);
  });
  winIM.instanceMatrix.needsUpdate = true;
  church.add(winIM);
  // Square bell tower behind the nave's right shoulder
  const tower = new T.Mesh(new T.BoxGeometry(1.18, 3.85, 1.18), stoneMat);
  tower.position.set(1.55, 1.92, -0.8);
  const belfry = new T.Mesh(new T.PlaneGeometry(0.54, 0.78), darkWoodMat);
  belfry.position.set(1.55, 3.16, -0.2);
  const bell = new T.Mesh(new T.ConeGeometry(0.17, 0.34, 8), goldTrimMat);
  bell.position.set(1.55, 3.06, -0.18);
  const towerCap = new T.Mesh(new T.ConeGeometry(0.96, 0.56, 4), stoneMat);
  towerCap.rotation.y = Math.PI / 4;
  towerCap.position.set(1.55, 4.12, -0.8);
  const crossV = new T.Mesh(new T.BoxGeometry(0.11, 0.78, 0.11), stoneMat);
  crossV.position.set(1.55, 4.72, -0.8);
  const crossH = new T.Mesh(new T.BoxGeometry(0.5, 0.11, 0.11), stoneMat);
  crossH.position.set(1.55, 4.86, -0.8);
  church.add(nave, gableBody, roofL, roofR, door, oculus, tower, belfry, bell, towerCap, crossV, crossH);
  // Subtle gentle orientation so side arched windows show like Study A!
  church.rotation.y = -0.34;
  group.add(church);

  // ---- Organic dark lacquer tree clusters (instanced: 7 trunks = 1 draw, 28 lobes = 1 draw!) ----
  const trunkGeo = new T.CylinderGeometry(0.11, 0.22, 3.1, 7);
  const lobeGeo = new T.SphereGeometry(1.0, 10, 7);
  const treeSpots: Array<[number, number, number, number]> = [
    [-11.8, -8.4, 1.25, -0.24],
    [-8.6, -10.4, 0.96, -0.14],
    [-5.6, -11.4, 0.85, 0.08],
    [-12.8, -2.8, 0.95, -0.20],
    [4.4, -10.8, 0.82, 0.12],
    [12.2, -7.8, 1.08, 0.22],
    [13.2, -2.4, 0.92, 0.18],
  ];
  const trunkIM = new T.InstancedMesh(trunkGeo, darkWoodMat, treeSpots.length);
  const crownOffsets: Array<[number, number, number, number, number, number]> = [
    [0, 2.75, 0, 1.48, 0.52, 1.08],
    [-0.95, 2.38, 0.25, 0.95, 0.42, 0.85],
    [0.92, 2.48, -0.22, 1.02, 0.44, 0.88],
    [0.18, 3.12, -0.12, 0.82, 0.34, 0.72],
  ];
  const lobeIM = new T.InstancedMesh(lobeGeo, canopyMat, treeSpots.length * crownOffsets.length);
  let lobeIdx = 0;
  treeSpots.forEach(([tx, tz, sc, lean], ti) => {
    tmpM.position.set(tx, 1.4 * sc, tz);
    tmpM.rotation.set(0, 0, lean);
    tmpM.scale.setScalar(sc);
    tmpM.updateMatrix();
    trunkIM.setMatrixAt(ti, tmpM.matrix);
    const ox = -lean * 2.2;
    for (const [cx, cy, cz, sx, sy, sz] of crownOffsets) {
      tmpM.position.set(tx + (ox + cx) * sc, cy * sc, tz + cz * sc);
      tmpM.rotation.set(0, ti * 0.45 + cx, 0);
      tmpM.scale.set(sx * sc, sy * sc, sz * sc);
      tmpM.updateMatrix();
      lobeIM.setMatrixAt(lobeIdx++, tmpM.matrix);
    }
  });
  trunkIM.instanceMatrix.needsUpdate = true;
  lobeIM.instanceMatrix.needsUpdate = true;
  group.add(trunkIM, lobeIM);

  // ---- Corner water-lily pads (instanced: 9 pads = 1 draw!) ----
  const padGeo = new T.CircleGeometry(0.62, 14, 0.18, Math.PI * 1.88);
  const padSpots: Array<[number, number, number]> = [
    [-9.7, 6.2, 1.02], [-8.4, 6.5, 0.72], [-10.1, 4.9, 0.78],
    [9.7, 6.1, 1.05], [8.5, 6.4, 0.78], [10.0, 4.7, 0.68],
    [-9.8, -6.1, 0.9], [-8.7, -6.4, 0.7], [9.6, -6.2, 0.85],
  ];
  const padIM = new T.InstancedMesh(padGeo, padMat, padSpots.length);
  padSpots.forEach(([px, pz, sc], i) => {
    tmpM.position.set(px, 0.012, pz);
    tmpM.rotation.set(-Math.PI / 2, 0, px * 0.7);
    tmpM.scale.setScalar(sc);
    tmpM.updateMatrix();
    padIM.setMatrixAt(i, tmpM.matrix);
  });
  padIM.instanceMatrix.needsUpdate = true;
  group.add(padIM);

  // ---- 4 serene floating water fires (instanced: 1 saucer + 1 flame + 2 rings = 4 draws total!) ----
  const saucerGeo = new T.CylinderGeometry(0.22, 0.16, 0.06, 12);
  const flameGeo = new T.ConeGeometry(0.11, 0.34, 10);
  const ring1Geo = new T.RingGeometry(0.32, 0.36, 22);
  const ring2Geo = new T.RingGeometry(0.56, 0.59, 24);
  const saucerIM = new T.InstancedMesh(saucerGeo, darkWoodMat, fireCoords.length);
  const flameIM = new T.InstancedMesh(flameGeo, flameMat, fireCoords.length);
  const r1IM = new T.InstancedMesh(ring1Geo, flameMat, fireCoords.length);
  const r2IM = new T.InstancedMesh(ring2Geo, flameMat, fireCoords.length);
  fireCoords.forEach(([fx, fz], i) => {
    tmpM.position.set(fx, 0.04, fz);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(1, 1, 1);
    tmpM.updateMatrix();
    saucerIM.setMatrixAt(i, tmpM.matrix);
    tmpM.position.set(fx, 0.24, fz);
    tmpM.updateMatrix();
    flameIM.setMatrixAt(i, tmpM.matrix);
    tmpM.position.set(fx, 0.03, fz);
    tmpM.rotation.set(-Math.PI / 2, 0, 0);
    tmpM.updateMatrix();
    r1IM.setMatrixAt(i, tmpM.matrix);
    tmpM.position.set(fx, 0.028, fz);
    tmpM.updateMatrix();
    r2IM.setMatrixAt(i, tmpM.matrix);
  });
  saucerIM.instanceMatrix.needsUpdate = true;
  flameIM.instanceMatrix.needsUpdate = true;
  r1IM.instanceMatrix.needsUpdate = true;
  r2IM.instanceMatrix.needsUpdate = true;
  group.add(saucerIM, flameIM, r1IM, r2IM);

  const materialCount = 12;
  return {
    group,
    materialCount,
    waterMat,
    setReveal(t01: number) {
      uReveal.value = Math.max(0, Math.min(1, t01));
    },
    update(time: number, camX: number) {
      uTime.value = time;
      uCamX.value = camX;
      cloudMeshes[0].position.x = -2.8 + Math.sin(time * 0.07) * 0.55;
      cloudMeshes[1].position.x = 0.5 + Math.cos(time * 0.05) * 0.4;
      cloudMeshes[2].position.x = 9.2 + Math.sin(time * 0.06 + 1) * 0.35;
      for (let i = 0; i < fireCoords.length; i++) {
        const [fx, fz] = fireCoords[i];
        const flick = 0.9 + Math.sin(time * 6.5 + i * 2.1) * 0.12 + Math.cos(time * 11.2 + i) * 0.06;
        tmpM.position.set(fx, 0.24, fz);
        tmpM.rotation.set(0, 0, 0);
        tmpM.scale.set(0.95, flick, 0.95);
        tmpM.updateMatrix();
        flameIM.setMatrixAt(i, tmpM.matrix);
        const pulse = 0.92 + ((time * 0.42 + i * 0.27) % 1) * 0.45;
        tmpM.position.set(fx, 0.028, fz);
        tmpM.rotation.set(-Math.PI / 2, 0, 0);
        tmpM.scale.setScalar(pulse);
        tmpM.updateMatrix();
        r2IM.setMatrixAt(i, tmpM.matrix);
      }
      flameIM.instanceMatrix.needsUpdate = true;
      r2IM.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      skyTex.dispose();
      eggshellTex.dispose();
      goldTex.dispose();
      cloudTex.dispose();
      tileTex.dispose();
      waterMat.dispose();
      moonMat.dispose();
      stoneMat.dispose();
      skyMat.dispose();
      cloudMat.dispose();
      rimMat.dispose();
      pavilionBlockMat.dispose();
      churchRoofMat.dispose();
      darkWoodMat.dispose();
      canopyMat.dispose();
      padMat.dispose();
      flameMat.dispose();
      goldTrimMat.dispose();
    },
  };
}
