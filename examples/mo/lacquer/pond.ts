/**
 * Standalone Vietnamese lacquer (sơn mài) pond & room-piece visuals (`examples/mo/lacquer/pond.ts`).
 * ZERO imports from `../rules` or game logic — accepts plain `LacquerPieceSpec[]` data so this entire
 * folder can move straight into Fresnel Engine (`src/`) as a reusable artistic effect package later!
 *
 * Updates (Job 205 b follow-up + Job 207 a):
 *  - Scales cleanly for both `44 × 28 m` (`water_puppet_stage`) and `22 × 15 m` (`mirror_stage`).
 *  - Lifts pond water & stone curb brightness one step so silhouettes pop on phones.
 *  - Airy painted tree crowns (larger leaves, open sky gaps, dark branches showing) — ZERO tree blocking church!
 *  - Pre-allocated frustum-culled piece prop pool so off-screen room pieces are NOT drawn (0 compiles mid-play!).
 */
import * as T from 'three/webgpu';
import { abs, color, cos, float, mix, positionWorld, sin, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl';
import { createLacquerArrival } from './arrival';
import {
  createCloudTexture,
  createDarkCurbTexture,
  createEggshellTexture,
  createFoliageAtlasTexture,
  createGoldLeafTexture,
  createMoonPathTexture,
  createOtherRoomFloorTexture,
  createPavilionBambooTexture,
  createReflectionTexture,
  createRoofTileTexture,
  createSkyTexture,
} from './textures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface LacquerPieceSpec {
  kind: string;
  x: number;
  z: number;
  w: number;
  h: number;
  rot?: number;
}

export interface LacquerEnv {
  readonly group: T.Group;
  readonly materialCount: number;
  readonly waterMat: T.MeshBasicNodeMaterial;
  setReveal(t01: number): void;
  setPondVisible(visible: boolean): void;
  /** Resize floor/curbs/sky/pavilion/church cleanly whenever room bounds change (`44×28`, `40×26`, `22×15`). */
  setRoomSize(halfW: number, halfH: number): void;
  /** Update visible frustum-culled room piece props without allocating or compiling mid-play. */
  setProps(props: readonly LacquerPieceSpec[], pondVisible: boolean): void;
  update(time: number, camX: number): void;
  dispose(): void;
}

const MAX_PIECE_BLOCKS = 12;
const MAX_PIECE_STONES = 12;
const MAX_PIECE_REEDS = 12;
const MAX_PIECE_TREES = 4;
const MAX_PIECE_FIRES = 6;
const MAX_PIECE_LILIES = 10;

export function buildLacquerPond(initialHalfW = 22, initialHalfH = 14): LacquerEnv {
  const group = new T.Group();
  const pondGroup = new T.Group();
  const propsGroup = new T.Group();
  group.add(pondGroup, propsGroup);

  const skyTex = createSkyTexture();
  const eggshellTex = createEggshellTexture();
  const goldTex = createGoldLeafTexture();
  const moonPathTex = createMoonPathTexture();
  const cloudTex = createCloudTexture();
  const foliageTex = createFoliageAtlasTexture();
  const curbTex = createDarkCurbTexture();
  const bambooTex = createPavilionBambooTexture();
  const tileTex = createRoofTileTexture();
  const reflTex = createReflectionTexture();
  const otherFloorTex = createOtherRoomFloorTexture();

  const uTime: N = uniform(0);
  const uCamX: N = uniform(0);
  const arrival = createLacquerArrival(1.0, Math.hypot(initialHalfW, initialHalfH) + 2.5);

  // ---- 15 shared materials (stays <= 40 budget together with moGirl + school enemies + FX!) ----
  const waterMat = new T.MeshBasicNodeMaterial();
  const q: N = uv();
  const wp: N = positionWorld;
  const { revealGold, revealColor, arrivalGoldRim } = arrival.sample(wp);

  const waveA: N = sin(wp.z.mul(1.85).add(uTime.mul(1.0)).add(wp.x.mul(0.32))).mul(0.016);
  const waveB: N = cos(wp.x.mul(1.25).sub(uTime.mul(0.82)).add(wp.z.mul(0.42))).mul(0.015);
  const goldSample: N = texture(goldTex, q.mul(vec2(5.2, 4.0)).add(vec2(waveA, waveB))).rgb;

  // Lifted ONE step from near-pitch-black (`#101711/#181f16` -> `#1e2b21/#2b3a2d`) so phones read clearly!
  const edgeFade: N = smoothstep(0.58, 1.0, abs(q.x.sub(0.5)).mul(2.0).max(abs(q.y.sub(0.5)).mul(2.0)));
  const jadeNoise: N = sin(wp.x.mul(0.32).add(wp.z.mul(0.26))).mul(0.5).add(0.5);
  const jade: N = mix(mix(color(0x1e2b21), color(0x2b3a2d), jadeNoise.mul(0.58)), color(0x121812), edgeFade);

  // Silver-white broken-stroke moon path (dense at far shore -Z, sparse near viewer!)
  const mpCenter: N = float(0.64).add(uCamX.mul(0.008));
  const mpU1: N = q.x.sub(mpCenter).mul(1.95).add(0.5).add(sin(wp.z.mul(1.3).add(uTime.mul(0.45))).mul(0.010));
  const mpV1: N = q.y;
  const mpU2: N = q.x.sub(mpCenter).mul(2.3).add(0.5).add(cos(wp.z.mul(2.0).sub(uTime.mul(0.32))).mul(0.012));
  const mpV2: N = q.y.sub(uTime.mul(0.008)).mod(1.0);
  const mp1: N = texture(moonPathTex, vec2(mpU1, mpV1));
  const mp2: N = texture(moonPathTex, vec2(mpU2, mpV2));
  const moonStrokes: N = mp1.rgb.mul(mp1.a).add(mp2.rgb.mul(mp2.a).mul(0.34)).mul(0.95);

  const fireCoords: Array<[number, number]> = [
    [-12.5, -5.0], [-9.2, 6.2], [11.8, -7.8], [9.6, 6.8],
  ];
  let fireGlow: N = float(0);
  for (const [fx, fz] of fireCoords) {
    const fd: N = wp.xz.sub(vec2(fx, fz)).mul(vec2(2.8, 0.85)).length();
    fireGlow = fireGlow.add(smoothstep(1.15, 0.0, fd).mul(0.30));
  }

  const lacquerBase: N = jade.add(moonStrokes).add(color(0xdfb04f).mul(fireGlow));
  waterMat.colorNode = mix(
    color(0x0c0806),
    mix(goldSample.mul(0.72), lacquerBase, revealColor),
    revealGold,
  ).add(goldSample.mul(arrivalGoldRim.mul(0.88)));

  const otherFloorMat = new T.MeshBasicNodeMaterial();
  otherFloorMat.colorNode = texture(otherFloorTex, uv()).rgb;

  const skyMat = new T.MeshBasicNodeMaterial();
  skyMat.colorNode = texture(skyTex, uv()).rgb;

  const moonMat = new T.MeshBasicNodeMaterial();
  moonMat.colorNode = texture(eggshellTex, uv().mul(1.25)).rgb.mul(color(0xf8efd6));

  const cloudMat = new T.MeshBasicNodeMaterial({ transparent: true, opacity: 0.90, depthWrite: false });
  const cSample: N = texture(cloudTex, uv());
  cloudMat.colorNode = cSample.rgb;
  cloudMat.opacityNode = cSample.a.mul(0.88);

  const rimMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.14 });
  rimMat.colorNode = texture(curbTex, uv()).rgb;

  const pavBambooMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.70 });
  pavBambooMat.colorNode = texture(bambooTex, uv()).rgb;

  const pavRedMat = new T.MeshStandardNodeMaterial({ color: 0x943624, roughness: 0.44, metalness: 0.08 });

  const roofTileMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.58 });
  roofTileMat.colorNode = texture(tileTex, uv()).rgb;

  const stoneMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.74 });
  stoneMat.colorNode = texture(eggshellTex, uv().mul(2.2)).rgb.mul(color(0xc9c0ae));

  const darkWoodMat = new T.MeshStandardNodeMaterial({ color: 0x261c14, roughness: 0.78 });

  const foliageMat = new T.MeshBasicNodeMaterial({ alphaTest: 0.36, side: T.DoubleSide });
  const fSample: N = texture(foliageTex, uv());
  foliageMat.colorNode = fSample.rgb;
  foliageMat.opacityNode = fSample.a;

  const padMat = new T.MeshStandardNodeMaterial({ color: 0x3b4831, roughness: 0.54, side: T.DoubleSide });

  const flameMat = new T.MeshBasicNodeMaterial({ color: 0xffd578, transparent: true, opacity: 0.96, depthWrite: false });

  const reflMat = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide });
  const rRip: N = sin(wp.z.mul(14.0).add(uTime.mul(1.6))).mul(0.014);
  const rLine: N = smoothstep(0.18, 0.72, sin(wp.z.mul(21.0).add(sin(wp.x.mul(2.2)).mul(2.2)).sub(uTime.mul(1.2))).mul(0.5).add(0.5));
  const rSample: N = texture(reflTex, vec2(uv().x.add(rRip), uv().y));
  reflMat.colorNode = rSample.rgb;
  reflMat.opacityNode = rSample.a.mul(rLine).mul(0.70);

  // ---- Non-pond plain black lacquer floor with gold lines ----
  const otherFloor = new T.Mesh(new T.PlaneGeometry(1, 1), otherFloorMat);
  otherFloor.rotation.x = -Math.PI / 2;
  otherFloor.position.y = -0.025;
  otherFloor.visible = false;
  group.add(otherFloor);

  // ---- Pond surface ----
  const pond = new T.Mesh(new T.PlaneGeometry(1, 1), waterMat);
  pond.rotation.x = -Math.PI / 2;
  pond.position.y = -0.025;
  pondGroup.add(pond);

  // ---- Slim lifted stone + eggshell pond curb (4 frustum-culled edges!) ----
  const curbGeo = new T.BoxGeometry(1, 0.28, 1);
  const curbEdges = [0, 1, 2, 3].map(() => {
    const m = new T.Mesh(curbGeo, rimMat);
    pondGroup.add(m);
    return m;
  });

  // ---- Smooth black sky backdrop, moon & drifting cloud ribbons ----
  const skyBackdrop = new T.Mesh(new T.PlaneGeometry(96, 28), skyMat);
  pondGroup.add(skyBackdrop);

  const moon = new T.Mesh(new T.CircleGeometry(1.35, 32), moonMat);
  pondGroup.add(moon);

  const cloudGeo = new T.PlaneGeometry(1, 1);
  const cloudBaseX = [-4.2, 1.5, 13.0];
  const cloudMeshes: T.Mesh[] = [0, 1, 2].map(() => {
    const c = new T.Mesh(cloudGeo, cloudMat);
    pondGroup.add(c);
    return c;
  });

  // ---- Thủy đình water puppet pavilion ----
  const pav = new T.Group();
  const bayW = 2.05;
  const pavH = 1.95;
  const tmpM = new T.Object3D();
  const screenIM = new T.InstancedMesh(new T.PlaneGeometry(bayW - 0.16, pavH), pavBambooMat, 3);
  [-bayW, 0, bayW].forEach((bx, i) => {
    tmpM.position.set(bx, pavH * 0.5 + 0.08, 0.02);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(1, 1, 1);
    tmpM.updateMatrix();
    screenIM.setMatrixAt(i, tmpM.matrix);
  });
  screenIM.instanceMatrix.needsUpdate = true;
  pav.add(screenIM);

  const pillarIM = new T.InstancedMesh(new T.BoxGeometry(0.18, pavH + 0.12, 0.20), pavRedMat, 4);
  [-bayW * 1.5, -bayW * 0.5, bayW * 0.5, bayW * 1.5].forEach((px, i) => {
    tmpM.position.set(px, pavH * 0.5 + 0.06, 0.06);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(1, 1, 1);
    tmpM.updateMatrix();
    pillarIM.setMatrixAt(i, tmpM.matrix);
  });
  pillarIM.instanceMatrix.needsUpdate = true;
  pav.add(pillarIM);

  const pavRoofFront = new T.Mesh(new T.BoxGeometry(bayW * 3 + 0.72, 0.12, 1.45), roofTileMat);
  pavRoofFront.position.set(0, pavH + 0.42, 0.42);
  pavRoofFront.rotation.x = 0.46;
  const pavRoofBack = new T.Mesh(new T.BoxGeometry(bayW * 3 + 0.72, 0.12, 1.45), roofTileMat);
  pavRoofBack.position.set(0, pavH + 0.42, -0.62);
  pavRoofBack.rotation.x = -0.46;
  pav.add(pavRoofFront, pavRoofBack);
  pondGroup.add(pav);

  const pavReflGeo = new T.PlaneGeometry(6.6, 3.2);
  const prUv = pavReflGeo.attributes.uv;
  for (let i = 0; i < prUv.count; i++) prUv.setX(i, prUv.getX(i) * 0.5);
  const pavRefl = new T.Mesh(pavReflGeo, reflMat);
  pavRefl.rotation.x = -Math.PI / 2;
  pondGroup.add(pavRefl);

  // ---- Small upright Phát Diệm stone church & bell tower (COMPLETELY CLEAR of trees!) ----
  const church = new T.Group();
  church.scale.setScalar(0.74);
  church.rotation.y = -0.20;
  const nave = new T.Mesh(new T.BoxGeometry(3.0, 1.75, 4.4), stoneMat);
  nave.position.y = 0.87;
  const gableShape = new T.Shape();
  gableShape.moveTo(-1.5, 0); gableShape.lineTo(1.5, 0); gableShape.lineTo(0, 1.15); gableShape.closePath();
  const gableGeo = new T.ExtrudeGeometry(gableShape, { depth: 4.4, bevelEnabled: false });
  gableGeo.translate(0, 1.75, -2.2);
  const gableBody = new T.Mesh(gableGeo, stoneMat);
  const cRoofGeo = new T.BoxGeometry(2.05, 0.12, 4.7);
  const cRoofL = new T.Mesh(cRoofGeo, roofTileMat); cRoofL.position.set(-0.88, 2.26, 0); cRoofL.rotation.z = 0.65;
  const cRoofR = new T.Mesh(cRoofGeo, roofTileMat); cRoofR.position.set(0.88, 2.26, 0); cRoofR.rotation.z = -0.65;
  const door = new T.Mesh(new T.PlaneGeometry(0.62, 1.0), darkWoodMat); door.position.set(0, 0.50, 2.215);
  const oculus = new T.Mesh(new T.CircleGeometry(0.20, 14), darkWoodMat); oculus.position.set(0, 1.94, 2.215);
  const tower = new T.Mesh(new T.BoxGeometry(1.12, 3.85, 1.12), stoneMat); tower.position.set(1.58, 1.92, -0.75);
  const belfry = new T.Mesh(new T.PlaneGeometry(0.52, 0.78), darkWoodMat); belfry.position.set(1.58, 3.16, -0.18);
  const towerCap = new T.Mesh(new T.ConeGeometry(0.90, 0.52, 4), stoneMat); towerCap.rotation.y = Math.PI / 4; towerCap.position.set(1.58, 4.08, -0.75);
  const crossV = new T.Mesh(new T.BoxGeometry(0.11, 0.80, 0.11), stoneMat); crossV.position.set(1.58, 4.68, -0.75);
  const crossH = new T.Mesh(new T.BoxGeometry(0.52, 0.11, 0.11), stoneMat); crossH.position.set(1.58, 4.82, -0.75);
  church.add(nave, gableBody, cRoofL, cRoofR, door, oculus, tower, belfry, towerCap, crossV, crossH);
  pondGroup.add(church);

  // Continuous low dark shoreline bank behind pond curb so church sits grounded (never floating!)
  const churchBank = new T.Mesh(new T.BoxGeometry(64, 0.34, 6.2), darkWoodMat);
  pondGroup.add(churchBank);

  const chReflGeo = new T.PlaneGeometry(4.8, 4.6);
  const crUv = chReflGeo.attributes.uv;
  for (let i = 0; i < crUv.count; i++) crUv.setX(i, 0.5 + crUv.getX(i) * 0.5);
  const chRefl = new T.Mesh(chReflGeo, reflMat);
  chRefl.rotation.x = -Math.PI / 2;
  pondGroup.add(chRefl);

  // ---- Airy painted shoreline trees (ZERO tree card blocking the church at X ∈ [4..15]!) ----
  const leafCardGeo = new T.PlaneGeometry(1, 1);
  const lcUv = leafCardGeo.attributes.uv;
  for (let i = 0; i < lcUv.count; i++) lcUv.setY(i, 0.5 + lcUv.getY(i) * 0.5);

  const bananaGeo = new T.PlaneGeometry(1, 1);
  const bUv = bananaGeo.attributes.uv;
  for (let i = 0; i < bUv.count; i++) bUv.setY(i, bUv.getY(i) * 0.5);

  const branchGeo = new T.CylinderGeometry(0.06, 0.17, 1.0, 6);
  const branchMeshes: T.Mesh[] = [];
  const leafMeshes: T.Mesh[] = [];
  // Keep right-shore tree well right of the church (`x >= 16.2` on 44m, `x >= 12.6` on 22m)!
  for (let i = 0; i < 6; i++) {
    const b = new T.Mesh(branchGeo, darkWoodMat);
    pondGroup.add(b);
    branchMeshes.push(b);
    const l = new T.Mesh(leafCardGeo, foliageMat);
    pondGroup.add(l);
    leafMeshes.push(l);
  }
  const bananaMeshes: T.Mesh[] = [0, 1].map(() => {
    const bm = new T.Mesh(bananaGeo, foliageMat);
    pondGroup.add(bm);
    return bm;
  });

  // Ambient lily pads & calm shore fires (pre-allocated)
  const padGeo = new T.CircleGeometry(0.56, 14, 0.18, Math.PI * 1.88);
  const padIM = new T.InstancedMesh(padGeo, padMat, 12);
  pondGroup.add(padIM);

  const flameGeo = new T.ConeGeometry(0.09, 0.28, 10);
  const flameIM = new T.InstancedMesh(flameGeo, flameMat, fireCoords.length);
  pondGroup.add(flameIM);

  // ---- Pre-allocated frustum-culled room piece prop pools (ZERO runtime allocations/compiles!) ----
  const pieceBlockGeo = new T.BoxGeometry(1, 1, 1);
  const pieceBlocks = Array.from({ length: MAX_PIECE_BLOCKS }, () => {
    const m = new T.Mesh(pieceBlockGeo, rimMat);
    m.visible = false;
    propsGroup.add(m);
    return m;
  });
  const pieceStoneGeo = new T.CylinderGeometry(0.5, 0.56, 0.14, 8);
  const pieceStones = Array.from({ length: MAX_PIECE_STONES }, () => {
    const m = new T.Mesh(pieceStoneGeo, stoneMat);
    m.visible = false;
    propsGroup.add(m);
    return m;
  });
  const pieceReeds = Array.from({ length: MAX_PIECE_REEDS }, () => {
    const m = new T.Mesh(bananaGeo, foliageMat);
    m.visible = false;
    propsGroup.add(m);
    return m;
  });
  const pieceTrees = Array.from({ length: MAX_PIECE_TREES }, () => {
    const g = new T.Group();
    const trunk = new T.Mesh(branchGeo, darkWoodMat);
    trunk.position.set(0, 1.3, 0);
    trunk.scale.set(1.0, 2.6, 1.0);
    trunk.rotation.z = -0.18;
    const crown = new T.Mesh(leafCardGeo, foliageMat);
    crown.position.set(0.25, 2.75, 0.05);
    crown.scale.set(4.4, 2.7, 1);
    crown.rotation.x = -0.18;
    const bank = new T.Mesh(new T.CylinderGeometry(1.1, 1.35, 0.24, 10), rimMat);
    bank.position.set(0, 0.06, 0);
    g.add(bank, trunk, crown);
    g.visible = false;
    propsGroup.add(g);
    return g;
  });
  const pieceFires = Array.from({ length: MAX_PIECE_FIRES }, () => {
    const m = new T.Mesh(flameGeo, flameMat);
    m.visible = false;
    propsGroup.add(m);
    return m;
  });
  const pieceLilies = Array.from({ length: MAX_PIECE_LILIES }, () => {
    const m = new T.Mesh(padGeo, padMat);
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    propsGroup.add(m);
    return m;
  });

  function setRoomSize(hw: number, hh: number) {
    arrival.setRadius(Math.hypot(hw, hh) + 2.5);
    otherFloor.scale.set(hw * 2 + 1.2, hh * 2 + 1.2, 1);
    pond.scale.set(hw * 2 + 1.0, hh * 2 + 1.0, 1);

    const curbW = 0.48;
    const specs: Array<[number, number, number, number]> = [
      [0, -hh - curbW * 0.5, hw * 2 + curbW * 2, curbW],
      [0, hh + curbW * 0.5, hw * 2 + curbW * 2, curbW],
      [-hw - curbW * 0.5, 0, curbW, hh * 2],
      [hw + curbW * 0.5, 0, curbW, hh * 2],
    ];
    curbEdges.forEach((m, i) => {
      const [cx, cz, sx, sz] = specs[i];
      m.position.set(cx, 0.07, cz);
      m.scale.set(sx, 1, sz);
    });

    const isWide = hw > 15;
    skyBackdrop.position.set(0, 4.2, -hh - 9.2);
    moon.position.set(isWide ? 5.0 : 4.2, isWide ? 3.55 : 3.5, -hh - 7.4);
    moon.scale.setScalar(0.86);

    const cPos: Array<[number, number, number, number]> = isWide
      ? [[-4.8, 3.65, 5.2, 0.90], [0.6, 3.15, 3.3, 0.64], [10.6, 3.5, 4.0, 0.74]]
      : [[-2.4, 3.5, 4.4, 0.85], [0.8, 3.05, 2.9, 0.58], [8.8, 3.4, 3.4, 0.66]];
    cPos.forEach(([x, y, w, h], i) => {
      cloudBaseX[i] = x;
      cloudMeshes[i].position.set(x, y, -hh - 7.1);
      cloudMeshes[i].scale.set(w, h, 1);
    });

    const pavX = isWide ? -3.4 : -1.8;
    pav.position.set(pavX, 0.04, -hh - 0.55);
    pavRefl.position.set(pavX, -0.006, -hh + 1.55);

    // Church cleanly grounded on the continuous dark shoreline bank (FULL tower + cross visible, ZERO tree in front!)
    const chX = isWide ? 8.2 : 6.8;
    const chZ = -hh - 2.9;
    church.scale.setScalar(0.56);
    church.position.set(chX, 0.02, chZ);
    churchBank.position.set(0, -0.04, -hh - 3.3);
    chRefl.position.set(chX - 0.2, -0.006, -hh + 2.0);

    // Shoreline trees placed STRICTLY left of pavilion / far left / far right — wide clear window around church!
    const treeDefs: Array<[number, number, number, number, number]> = isWide
      ? [
          [-15.8, -hh - 1.2, -0.25, 5.4, 3.1],
          [-9.6, -hh - 1.8, -0.15, 4.8, 2.8],
          [-21.2, -hh * 0.4, -0.30, 4.8, 2.8],
          [16.8, -hh - 1.4, 0.22, 5.0, 2.9], // far right of church!
          [21.4, -hh * 0.3, 0.28, 4.6, 2.7],
          [-21.0, hh * 0.45, -0.20, 4.4, 2.5],
        ]
      : [
          [-10.6, -hh - 0.9, -0.26, 4.6, 2.7],
          [-7.2, -hh - 2.2, -0.12, 4.2, 2.5],
          [-11.8, -2.5, -0.30, 4.2, 2.4],
          [12.4, -hh - 0.6, 0.22, 4.4, 2.6], // clear of church!
          [12.9, -2.0, 0.30, 4.0, 2.3],
          [-11.2, 4.0, -0.22, 3.8, 2.2],
        ];
    treeDefs.forEach(([tx, tz, lean, cw, ch], i) => {
      branchMeshes[i].position.set(tx, 1.25, tz);
      branchMeshes[i].rotation.set(0, 0, lean);
      branchMeshes[i].scale.set(0.95, 2.5, 0.95);
      leafMeshes[i].position.set(tx - lean * 1.3, 2.72, tz + 0.12);
      leafMeshes[i].rotation.set(-0.18, lean * 0.3, 0);
      leafMeshes[i].scale.set(cw, ch, 1);
    });

    bananaMeshes[0].position.set(pavX - 3.9, 1.24, -hh - 0.5);
    bananaMeshes[0].scale.set(2.6, 2.4, 1);
    bananaMeshes[1].position.set(pavX + 4.0, 1.32, -hh - 0.5);
    bananaMeshes[1].scale.set(2.8, 2.55, 1);

    const padSpots: Array<[number, number, number]> = [
      [-hw + 2.2, hh - 1.8, 1.0], [-hw + 3.8, hh - 1.4, 0.72], [-hw + 1.8, hh - 3.4, 0.76],
      [hw - 2.2, hh - 1.8, 1.04], [hw - 3.8, hh - 1.4, 0.74], [hw - 1.9, hh - 3.5, 0.68],
      [-hw + 2.2, -hh + 1.8, 0.88], [-hw + 3.6, -hh + 1.4, 0.68], [hw - 2.3, -hh + 1.8, 0.82],
      [hw - 4.0, -hh + 1.5, 0.65], [-hw + 4.4, -hh + 2.2, 0.60], [hw - 4.6, hh - 2.2, 0.62],
    ];
    padSpots.forEach(([px, pz, sc], i) => {
      tmpM.position.set(px, 0.014, pz);
      tmpM.rotation.set(-Math.PI / 2, 0, px * 0.5);
      tmpM.scale.setScalar(sc);
      tmpM.updateMatrix();
      padIM.setMatrixAt(i, tmpM.matrix);
    });
    padIM.instanceMatrix.needsUpdate = true;
    padIM.computeBoundingSphere();

    // Update ambient shore fires proportionally to room size
    const sx = isWide ? 1 : 0.64;
    fireCoords.forEach(([fx, fz], i) => {
      tmpM.position.set(fx * sx, 0.14, fz * sx);
      tmpM.rotation.set(0, 0, 0);
      tmpM.scale.set(1, 1, 1);
      tmpM.updateMatrix();
      flameIM.setMatrixAt(i, tmpM.matrix);
    });
    flameIM.instanceMatrix.needsUpdate = true;
    flameIM.computeBoundingSphere();
  }

  setRoomSize(initialHalfW, initialHalfH);

  function setProps(props: readonly LacquerPieceSpec[], pondVisible: boolean) {
    let bi = 0;
    let si = 0;
    let ri = 0;
    let ti = 0;
    let fi = 0;
    let li = 0;
    for (const p of props) {
      if ((p.kind === 'jetty' || p.kind === 'pavilion_apron' || p.kind === 'sunken_wall' || p.kind === 'bridge_pier' || p.kind === 'crate' || p.kind === 'chalk_stand' || p.kind === 'spice_rack') && bi < MAX_PIECE_BLOCKS) {
        const m = pieceBlocks[bi++];
        m.visible = true;
        const h = p.kind === 'jetty' || p.kind === 'pavilion_apron' ? 0.18 : p.kind === 'sunken_wall' ? 0.28 : 0.48;
        m.material = p.kind === 'jetty' ? darkWoodMat : p.kind === 'bridge_pier' || p.kind === 'sunken_wall' ? rimMat : darkWoodMat;
        m.position.set(p.x, h * 0.5, p.z);
        m.scale.set(p.w, h, p.h);
      } else if (p.kind === 'lantern_gate' && bi + 1 < MAX_PIECE_BLOCKS) {
        const m1 = pieceBlocks[bi++];
        const m2 = pieceBlocks[bi++];
        m1.visible = m2.visible = true;
        m1.material = m2.material = pavRedMat;
        m1.position.set(p.x - 3.2, 1.15, p.z); m1.scale.set(0.55, 2.3, 0.55);
        m2.position.set(p.x + 3.2, 1.15, p.z); m2.scale.set(0.55, 2.3, 0.55);
      } else if (p.kind === 'stepping_stones' && si < MAX_PIECE_STONES) {
        const m = pieceStones[si++];
        m.visible = true;
        m.position.set(p.x, 0.02, p.z);
        m.scale.set(p.w, 1, p.h);
      } else if (p.kind === 'reeds' && ri < MAX_PIECE_REEDS && pondVisible) {
        const m = pieceReeds[ri++];
        m.visible = true;
        m.position.set(p.x, 0.72, p.z);
        m.scale.set(p.w * 0.9, p.h * 1.15, 1);
      } else if (p.kind === 'tree_bank' && ti < MAX_PIECE_TREES && pondVisible) {
        const g = pieceTrees[ti++];
        g.visible = true;
        g.position.set(p.x, 0, p.z);
      } else if (p.kind === 'shore_fire' && fi < MAX_PIECE_FIRES) {
        const m = pieceFires[fi++];
        m.visible = true;
        m.position.set(p.x, 0.16, p.z);
        m.scale.setScalar(1.1);
      } else if (p.kind === 'lily_cove' && li + 2 < MAX_PIECE_LILIES && pondVisible) {
        for (const [dx, dz, sc] of [[-0.9, -0.5, 0.95], [0.7, 0.4, 0.85], [-0.1, 0.8, 0.72]]) {
          const m = pieceLilies[li++];
          m.visible = true;
          m.position.set(p.x + dx, 0.018, p.z + dz);
          m.scale.setScalar(sc);
        }
      }
    }
    for (let i = bi; i < MAX_PIECE_BLOCKS; i++) pieceBlocks[i].visible = false;
    for (let i = si; i < MAX_PIECE_STONES; i++) pieceStones[i].visible = false;
    for (let i = ri; i < MAX_PIECE_REEDS; i++) pieceReeds[i].visible = false;
    for (let i = ti; i < MAX_PIECE_TREES; i++) pieceTrees[i].visible = false;
    for (let i = fi; i < MAX_PIECE_FIRES; i++) pieceFires[i].visible = false;
    for (let i = li; i < MAX_PIECE_LILIES; i++) pieceLilies[i].visible = false;
  }

  return {
    group,
    materialCount: 15,
    waterMat,
    setReveal: (t01) => arrival.set(t01),
    setPondVisible(visible: boolean) {
      pondGroup.visible = visible;
      otherFloor.visible = !visible;
    },
    setRoomSize,
    setProps,
    update(time: number, camX: number) {
      uTime.value = time;
      uCamX.value = camX;
      cloudMeshes[0].position.x = cloudBaseX[0] + Math.sin(time * 0.07) * 0.45;
      cloudMeshes[1].position.x = cloudBaseX[1] + Math.cos(time * 0.05) * 0.35;
      cloudMeshes[2].position.x = cloudBaseX[2] + Math.sin(time * 0.06 + 1) * 0.3;
    },
    dispose() {
      skyTex.dispose(); eggshellTex.dispose(); goldTex.dispose(); moonPathTex.dispose();
      cloudTex.dispose(); foliageTex.dispose(); curbTex.dispose(); bambooTex.dispose();
      tileTex.dispose(); reflTex.dispose(); otherFloorTex.dispose();
      waterMat.dispose(); otherFloorMat.dispose(); skyMat.dispose(); moonMat.dispose();
      cloudMat.dispose(); rimMat.dispose(); pavBambooMat.dispose(); pavRedMat.dispose();
      roofTileMat.dispose(); stoneMat.dispose(); darkWoodMat.dispose(); foliageMat.dispose();
      padMat.dispose(); flameMat.dispose(); reflMat.dispose();
    },
  };
}
