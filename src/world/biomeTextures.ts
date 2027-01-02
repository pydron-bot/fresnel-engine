/**
 * Procedural PBR Biome & Industrial Texture Generators (`src/world/biomeTextures.ts`) for Fresnel Engine (`v2.8.0`):
 *  - Zero external image files; deterministic procedural 512×512 PBR albedo + bump + roughness maps:
 *    1. `createIndustrialConcretePbr()` — Weathered concrete panels, expansion seams, form-tie bolts & hazard stripe trim
 *    2. `createCorrugatedSteelPbr()` — Ribbed metal container/siding ribs with chipped paint & grime
 *    3. `createAlienRegolithPbr()` — Wind-sculpted ochre sandstone, basalt grit & stratified rock grain
 *    4. `createTailingsGravelPbr()` — Industrial crushed gravel, slag dust & damp basin patches
 */
import * as THREE from 'three';
import { textureContext } from '../core/paper';

export interface BiomePbrSet {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  dispose: () => void;
}

function makeTex(canvas: HTMLCanvasElement, repeatX: number, repeatY: number, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function emptyPbr(): BiomePbrSet {
  const dummy = new THREE.DataTexture(new Uint8Array([160, 160, 160, 255]), 1, 1);
  dummy.needsUpdate = true;
  return { map: dummy, bumpMap: dummy, roughnessMap: dummy, dispose: () => dummy.dispose() };
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Weathered industrial concrete panels with form-tie holes, rust streaks & bottom hazard trim. */
export function createIndustrialConcretePbr(repeatX = 2, repeatY = 1): BiomePbrSet {
  if (typeof document === 'undefined') return emptyPbr();
  const S = 512;
  const cA = document.createElement('canvas'); cA.width = cA.height = S;
  const cB = document.createElement('canvas'); cB.width = cB.height = S;
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gA = textureContext(cA)!;
  const gB = textureContext(cB)!;
  const gR = textureContext(cR)!;
  const rand = seeded(1091);

  gA.fillStyle = '#7c8288'; gA.fillRect(0, 0, S, S);
  gB.fillStyle = '#828282'; gB.fillRect(0, 0, S, S);
  gR.fillStyle = '#d4d4d4'; gR.fillRect(0, 0, S, S);

  // Fine mineral grain + weathered blotches
  for (let i = 0; i < 4200; i++) {
    const x = rand() * S, y = rand() * S, r = 1 + rand() * 3.5;
    const v = 104 + Math.floor(rand() * 44);
    gA.fillStyle = `rgba(${v},${v + 2},${v + 5},0.22)`;
    gA.fillRect(x, y, r, r);
    const bv = 105 + Math.floor(rand() * 52);
    gB.fillStyle = `rgb(${bv},${bv},${bv})`;
    gB.fillRect(x, y, r, r);
  }

  // Concrete panel seams & form-tie bolts
  gA.strokeStyle = 'rgba(34,38,42,0.72)'; gA.lineWidth = 4;
  gB.strokeStyle = '#262626'; gB.lineWidth = 5;
  for (const y of [0, 256]) {
    gA.beginPath(); gA.moveTo(0, y + 2); gA.lineTo(S, y + 2); gA.stroke();
    gB.beginPath(); gB.moveTo(0, y + 2); gB.lineTo(S, y + 2); gB.stroke();
  }
  for (const x of [0, 128, 256, 384]) {
    gA.beginPath(); gA.moveTo(x + 2, 0); gA.lineTo(x + 2, S); gA.stroke();
    gB.beginPath(); gB.moveTo(x + 2, 0); gB.lineTo(x + 2, S); gB.stroke();
    // Form-tie recessed bolts + faint rust drip
    for (const py of [64, 192, 320, 448]) {
      const bx = x + 64;
      gA.fillStyle = '#383d42'; gA.beginPath(); gA.arc(bx, py, 5, 0, Math.PI * 2); gA.fill();
      gB.fillStyle = '#181818'; gB.beginPath(); gB.arc(bx, py, 6, 0, Math.PI * 2); gB.fill();
      const rust = gA.createLinearGradient(bx, py, bx, py + 42);
      rust.addColorStop(0, 'rgba(115,66,38,0.34)');
      rust.addColorStop(1, 'rgba(115,66,38,0)');
      gA.fillStyle = rust;
      gA.fillRect(bx - 4, py, 8, 42);
    }
  }

  // Industrial hazard stripe along base edge
  gA.save();
  gA.beginPath(); gA.rect(0, S - 42, S, 42); gA.clip();
  gA.fillStyle = '#c89b2b'; gA.fillRect(0, S - 42, S, 42);
  gA.fillStyle = '#24272b';
  for (let x = -64; x < S + 64; x += 48) {
    gA.beginPath();
    gA.moveTo(x, S); gA.lineTo(x + 24, S); gA.lineTo(x + 48, S - 42); gA.lineTo(x + 24, S - 42);
    gA.closePath(); gA.fill();
  }
  gA.restore();
  gR.fillStyle = '#a4a4a4'; gR.fillRect(0, S - 42, S, 42);

  const map = makeTex(cA, repeatX, repeatY, true);
  const bumpMap = makeTex(cB, repeatX, repeatY, false);
  const roughnessMap = makeTex(cR, repeatX, repeatY, false);
  return { map, bumpMap, roughnessMap, dispose: () => { map.dispose(); bumpMap.dispose(); roughnessMap.dispose(); } };
}

/** Corrugated industrial steel ribs with scratched primer & subtle grime. */
export function createCorrugatedSteelPbr(baseHex = '#536475', repeatX = 2, repeatY = 1): BiomePbrSet {
  if (typeof document === 'undefined') return emptyPbr();
  const S = 512;
  const cA = document.createElement('canvas'); cA.width = cA.height = S;
  const cB = document.createElement('canvas'); cB.width = cB.height = S;
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gA = textureContext(cA)!;
  const gB = textureContext(cB)!;
  const gR = textureContext(cR)!;
  const rand = seeded(4421);

  gA.fillStyle = baseHex; gA.fillRect(0, 0, S, S);
  gB.fillStyle = '#808080'; gB.fillRect(0, 0, S, S);
  gR.fillStyle = '#929292'; gR.fillRect(0, 0, S, S);

  const ribW = 32;
  for (let x = 0; x < S; x += ribW) {
    const gradA = gA.createLinearGradient(x, 0, x + ribW, 0);
    gradA.addColorStop(0, 'rgba(0,0,0,0.34)');
    gradA.addColorStop(0.25, 'rgba(255,255,255,0.14)');
    gradA.addColorStop(0.6, 'rgba(255,255,255,0.04)');
    gradA.addColorStop(1, 'rgba(0,0,0,0.34)');
    gA.fillStyle = gradA; gA.fillRect(x, 0, ribW, S);

    const gradB = gB.createLinearGradient(x, 0, x + ribW, 0);
    gradB.addColorStop(0, '#303030');
    gradB.addColorStop(0.3, '#e2e2e2');
    gradB.addColorStop(0.7, '#d8d8d8');
    gradB.addColorStop(1, '#303030');
    gB.fillStyle = gradB; gB.fillRect(x, 0, ribW, S);
  }

  // Horizontal structural stiffener beams + rivets
  for (const y of [12, S - 24]) {
    gA.fillStyle = 'rgba(20,24,28,0.48)'; gA.fillRect(0, y, S, 12);
    gB.fillStyle = '#efefef'; gB.fillRect(0, y, S, 12);
  }
  for (let i = 0; i < 900; i++) {
    const x = rand() * S, y = rand() * S;
    gA.fillStyle = rand() > 0.5 ? 'rgba(130,72,42,0.16)' : 'rgba(215,222,230,0.12)';
    gA.fillRect(x, y, 2 + rand() * 8, 1 + rand() * 2);
  }

  const map = makeTex(cA, repeatX, repeatY, true);
  const bumpMap = makeTex(cB, repeatX, repeatY, false);
  const roughnessMap = makeTex(cR, repeatX, repeatY, false);
  return { map, bumpMap, roughnessMap, dispose: () => { map.dispose(); bumpMap.dispose(); roughnessMap.dispose(); } };
}

/** Alien wind-rippled ochre sandstone & basalt regolith grain for off-world desert terrain. */
export function createAlienRegolithPbr(repeatX = 16, repeatY = 16): BiomePbrSet {
  if (typeof document === 'undefined') return emptyPbr();
  const S = 512;
  const cA = document.createElement('canvas'); cA.width = cA.height = S;
  const cB = document.createElement('canvas'); cB.width = cB.height = S;
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gA = textureContext(cA)!;
  const gB = textureContext(cB)!;
  const gR = textureContext(cR)!;
  const rand = seeded(7717);

  gA.fillStyle = '#d4c6ba'; gA.fillRect(0, 0, S, S); // neutral-warm so vertex colors multiply richly!
  gB.fillStyle = '#808080'; gB.fillRect(0, 0, S, S);
  gR.fillStyle = '#dcdcdc'; gR.fillRect(0, 0, S, S);

  // Wind-carved sand ripples
  for (let y = 0; y < S; y += 6) {
    const wave = Math.sin((y / S) * Math.PI * 16) * 0.5 + 0.5;
    const shade = Math.floor(195 + wave * 34);
    gA.fillStyle = `rgba(${shade},${shade - 6},${shade - 12},0.32)`;
    gA.fillRect(0, y, S, 4);
    const b = Math.floor(96 + wave * 64);
    gB.fillStyle = `rgba(${b},${b},${b},0.48)`;
    gB.fillRect(0, y, S, 4);
  }

  // Scattered basalt pebbles & mineral flecks
  for (let i = 0; i < 3600; i++) {
    const x = rand() * S, y = rand() * S, r = 1 + rand() * 3.2;
    const dark = rand() > 0.35;
    gA.fillStyle = dark ? 'rgba(92,68,56,0.28)' : 'rgba(248,225,200,0.24)';
    gA.fillRect(x, y, r, r);
    gB.fillStyle = dark ? '#505050' : '#c4c4c4';
    gB.fillRect(x, y, r, r);
    gR.fillStyle = dark ? '#b8b8b8' : '#ececec';
    gR.fillRect(x, y, r, r);
  }

  const map = makeTex(cA, repeatX, repeatY, true);
  const bumpMap = makeTex(cB, repeatX, repeatY, false);
  const roughnessMap = makeTex(cR, repeatX, repeatY, false);
  return { map, bumpMap, roughnessMap, dispose: () => { map.dispose(); bumpMap.dispose(); roughnessMap.dispose(); } };
}

/** Crushed industrial tailings gravel & mossy basin ground for industrial arenas. */
export function createTailingsGravelPbr(repeatX = 22, repeatY = 22): BiomePbrSet {
  if (typeof document === 'undefined') return emptyPbr();
  const S = 512;
  const cA = document.createElement('canvas'); cA.width = cA.height = S;
  const cB = document.createElement('canvas'); cB.width = cB.height = S;
  const cR = document.createElement('canvas'); cR.width = cR.height = S;
  const gA = textureContext(cA)!;
  const gB = textureContext(cB)!;
  const gR = textureContext(cR)!;
  const rand = seeded(9931);

  gA.fillStyle = '#c8cec4'; gA.fillRect(0, 0, S, S);
  gB.fillStyle = '#808080'; gB.fillRect(0, 0, S, S);
  gR.fillStyle = '#dadada'; gR.fillRect(0, 0, S, S);

  for (let i = 0; i < 600; i++) {
    const x = rand() * S, y = rand() * S, r = 10 + rand() * 28;
    const moss = rand() > 0.55;
    gA.fillStyle = moss ? 'rgba(92,112,86,0.16)' : 'rgba(116,110,104,0.18)';
    gA.beginPath(); gA.arc(x, y, r, 0, Math.PI * 2); gA.fill();
    gR.fillStyle = moss ? 'rgba(230,230,230,0.35)' : 'rgba(175,175,175,0.35)';
    gR.beginPath(); gR.arc(x, y, r, 0, Math.PI * 2); gR.fill();
  }
  for (let i = 0; i < 4800; i++) {
    const x = rand() * S, y = rand() * S, r = 1 + rand() * 3.0;
    const v = 78 + Math.floor(rand() * 115);
    gA.fillStyle = `rgba(${v},${v},${v - 4},0.28)`;
    gA.fillRect(x, y, r, r);
    gB.fillStyle = `rgb(${v},${v},${v})`;
    gB.fillRect(x, y, r, r);
  }

  const map = makeTex(cA, repeatX, repeatY, true);
  const bumpMap = makeTex(cB, repeatX, repeatY, false);
  const roughnessMap = makeTex(cR, repeatX, repeatY, false);
  return { map, bumpMap, roughnessMap, dispose: () => { map.dispose(); bumpMap.dispose(); roughnessMap.dispose(); } };
}
