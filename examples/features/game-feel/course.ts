/**
 * Warm stone-and-timber training courtyard, engine-kit humanoid Scout & Wooden Guard,
 * rolling grassy hills, and `DesignedTree` grove for the Game Feel page (Job 314 second look).
 * Zero downloaded files, zero gore, zero existing-game references; procedural engine assets only.
 */
import * as T from 'three/webgpu';
import { DesignedTree, gameFeel, grove, treeMaps, type Plant } from 'fresnel-engine/experimental';
import { buildHumanoidBody, buildHumanoidClips, buildHumanoidRig, humanoidDims, mergeRigidParts, type HumanoidSlot } from '../../../src/assets/humanoid';
import { allAtOnce } from '../../../src/core/steps';

export interface PlatformBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly topY: number;
}

export interface ScoutBot {
  readonly root: T.Group;
  readonly body: T.Group;
  readonly leftArm: T.Group;
  readonly rightArm: T.Group;
  readonly leftLeg: T.Group;
  readonly rightLeg: T.Group;
  readonly hpLights: T.MeshStandardNodeMaterial[];
  readonly stLights: T.MeshStandardNodeMaterial[];
  readonly backpackGroup: T.Group;
  setGauges(hpFrac: number, stFrac: number, visible: boolean): void;
  animate(dt: number, speed: number, grounded: boolean, swingT: number): void;
}

export interface CourseRig {
  readonly platforms: PlatformBox[];
  readonly guideMats: T.MeshStandardNodeMaterial[];
  readonly lanternMats: T.MeshStandardNodeMaterial[];
  readonly dummyPivot: T.Group;
  readonly dummyPos: T.Vector3;
  readonly guardRoot: T.Group;
  readonly guardArm: T.Object3D;
  readonly guardEyeMat: T.MeshStandardNodeMaterial;
  readonly guardRingMat: T.MeshStandardNodeMaterial;
  readonly guardPos: T.Vector3;
  readonly chestLid: T.Group;
  readonly chestGlowMat: T.MeshStandardNodeMaterial;
  readonly chestToken: T.Mesh;
  readonly chestPos: T.Vector3;
  readonly lostLedgeMat: T.MeshStandardNodeMaterial;
  readonly lostHandleMat: T.MeshStandardNodeMaterial;
  readonly gatePos: T.Vector3;
  readonly dustPool: { mesh: T.Mesh; vel: T.Vector3; life: number }[];
  readonly contrastValue: number;
  setLeading(on: boolean): void;
  updateTrees(camera: T.Camera, dt: number): void;
  spawnPuff(x: number, y: number, z: number, color: number, count?: number): void;
  tickPuffs(dt: number): void;
  dispose(): void;
}

function makeFlagstoneTexture(): T.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c8baa2';
  g.fillRect(0, 0, 512, 512);
  let s = 4207;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
  const rows = 4;
  const rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4;
    const off = (r % 2) * 64;
    for (let col = -1; col <= cols; col++) {
      const cw = 512 / cols;
      const x = col * cw + off;
      const y = r * rh;
      const v = Math.round(186 + (rand() - 0.5) * 28);
      g.fillStyle = `rgb(${v + 8},${v},${v - 18})`;
      g.fillRect(x + 3, y + 3, cw - 6, rh - 6);
      g.strokeStyle = 'rgba(78,66,52,0.45)';
      g.lineWidth = 4;
      g.strokeRect(x + 2, y + 2, cw - 4, rh - 4);
    }
  }
  for (let i = 0; i < 650; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    g.fillStyle = rand() > 0.5 ? 'rgba(255,248,232,0.08)' : 'rgba(72,62,48,0.08)';
    g.fillRect(px, py, 2 + rand() * 6, 2 + rand() * 5);
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function makeWoodTexture(): T.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9c6e44';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const wave = Math.sin(y * 0.17) * 8 + Math.sin(y * 0.53) * 4;
    const v = Math.round(135 + wave);
    g.fillStyle = `rgb(${v + 18},${Math.round(v * 0.72)},${Math.round(v * 0.45)})`;
    g.fillRect(0, y, 256, 2);
  }
  for (let p = 64; p < 256; p += 64) {
    g.fillStyle = 'rgba(56,34,18,0.45)';
    g.fillRect(0, p - 1, 256, 2);
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

/** Build a merged, skinned humanoid from the engine's own `src/assets/humanoid` kit (zero bare boxes). */
function buildKitHumanoid(
  name: string,
  palette: Partial<Record<HumanoidSlot, number>>,
  dims: ReturnType<typeof humanoidDims>,
  spec: Parameters<typeof buildHumanoidBody>[1],
) {
  const rig = buildHumanoidRig(dims);
  const holder = new T.Group();
  holder.add(rig.root);
  const mats = new Map<HumanoidSlot, T.MeshStandardNodeMaterial>();
  const getMat = (slot: HumanoidSlot) => {
    let m = mats.get(slot);
    if (!m) {
      const hex = palette[slot] ?? 0x888888;
      m = new T.MeshStandardNodeMaterial({
        name: slot,
        color: hex,
        roughness: slot === 'badge' || slot === 'lens' ? 0.3 : slot === 'skin' ? 0.62 : 0.78,
        metalness: slot === 'badge' ? 0.45 : 0.04,
      });
      mats.set(slot, m);
    }
    return m;
  };
  const parts = buildHumanoidBody(name, spec, dims);
  for (const p of parts) {
    if (p.lod !== 0) continue;
    // Keep default anatomy without optional crowd-variety variants.
    if (p.variant !== undefined) continue;
    const mesh = new T.Mesh(p.geometry, getMat(p.slot));
    mesh.name = p.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    rig.bones[p.bone].add(mesh);
  }
  mergeRigidParts(holder);
  holder.traverse((o) => {
    if ((o as T.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return { holder, rig, mats };
}

/** Rolling countryside heightfield outside the courtyard paving (`[-11..11, -36..12]` kept flat below slab). */
function hillHeight(x: number, z: number): number {
  // Smooth courtyard clearance factor: 0 inside courtyard, rising outside walls & behind the archway gate.
  const dx = Math.max(0, Math.abs(x) - 10.5);
  const dzBack = Math.max(0, -35.5 - z);
  const dzFront = Math.max(0, z - 10.5);
  const distOut = Math.hypot(dx, Math.max(dzBack, dzFront));
  const mask = Math.min(1, Math.max(0, (distOut - 1.5) / 14));
  const smooth = mask * mask * (3 - 2 * mask);
  if (smooth <= 0.001) return -0.95;
  const ridge =
    3.6 * Math.sin(x * 0.055 + 0.6) * Math.cos(z * 0.048 - 0.3) +
    2.4 * Math.sin(z * 0.08 + x * 0.03) +
    1.5 * Math.cos(x * 0.11 - z * 0.09) +
    Math.max(0, -z - 34) * 0.16;
  return -0.75 + smooth * (4.4 + ridge);
}

export function createScoutBot(): ScoutBot {
  const root = new T.Group();
  const body = new T.Group();
  root.add(body);

  const dims = humanoidDims({ height: 1.0, shoulders: 0.96, depth: 0.98, hips: 0.96 });
  const { holder, rig } = buildKitHumanoid(
    'Scout',
    {
      skin: 0xe3b896,
      hair: 0x3b2c22,
      shirt: 0x2c6f7e,
      pants: 0x313a46,
      shoes: 0x523724,
      badge: 0xd9a44a,
      accent: 0xc28748,
      lens: 0x4cd4c7,
    },
    dims,
    { hair: 'cap', sleeves: 'long', jacket: true, wristCuffs: true },
  );
  // Standard humanoid faces +Z; course faces -Z downrange.
  holder.rotation.y = Math.PI;
  body.add(holder);

  const clips = buildHumanoidClips(dims, []);
  const mixer = new T.AnimationMixer(rig.root);
  const idleClip = clips.find((c) => c.name === 'Idle');
  const walkClip = clips.find((c) => c.name === 'Walk') ?? idleClip;
  const runClip = clips.find((c) => c.name === 'Run') ?? walkClip;
  const idleAct = idleClip ? mixer.clipAction(idleClip).play() : null;
  const walkAct = walkClip && walkClip !== idleClip ? mixer.clipAction(walkClip).play() : null;
  const runAct = runClip && runClip !== walkClip ? mixer.clipAction(runClip).play() : null;
  if (idleAct) idleAct.weight = 1;
  if (walkAct) walkAct.weight = 0;
  if (runAct) runAct.weight = 0;

  // Wooden practice stick gripped in the right hand.
  const stickMat = new T.MeshStandardNodeMaterial({ color: 0xa46f3c, roughness: 0.78 });
  const stick = new T.Mesh(new T.CylinderGeometry(0.022, 0.030, 0.96, 8), stickMat);
  stick.rotation.x = Math.PI * 0.45;
  stick.position.set(0, -0.06, 0.42);
  stick.castShadow = true;
  rig.bones.handR.add(stick);

  // Diegetic backpack with 5 health lights & 5 stamina lights (`gameFeel.gaugeLights`) on the scout's back (-Z in bone space).
  const slate = new T.MeshStandardNodeMaterial({ color: 0x364652, roughness: 0.58, metalness: 0.25 });
  const backpackGroup = new T.Group();
  backpackGroup.position.set(0, 0.09, -0.155);
  const pack = new T.Mesh(new T.BoxGeometry(0.30, 0.36, 0.12), slate);
  pack.castShadow = true;
  backpackGroup.add(pack);

  const hpLights: T.MeshStandardNodeMaterial[] = [];
  const stLights: T.MeshStandardNodeMaterial[] = [];
  const ledGeo = new T.BoxGeometry(0.044, 0.042, 0.032);
  for (let i = 0; i < 5; i++) {
    const hMat = new T.MeshStandardNodeMaterial({ color: 0x162428, emissive: 0x52e092, emissiveIntensity: 1.8, roughness: 0.25 });
    const hMesh = new T.Mesh(ledGeo, hMat);
    hMesh.position.set(-0.096 + i * 0.048, 0.065, -0.056);
    backpackGroup.add(hMesh);
    hpLights.push(hMat);

    const sMat = new T.MeshStandardNodeMaterial({ color: 0x162428, emissive: 0x54d2f2, emissiveIntensity: 1.8, roughness: 0.25 });
    const sMesh = new T.Mesh(ledGeo, sMat);
    sMesh.position.set(-0.096 + i * 0.048, -0.055, -0.056);
    backpackGroup.add(sMesh);
    stLights.push(sMat);
  }
  rig.bones.chest.add(backpackGroup);

  // Dummy compatibility pivots matching `ScoutBot` interface.
  const leftArm = new T.Group();
  const rightArm = new T.Group();
  const leftLeg = new T.Group();
  const rightLeg = new T.Group();
  const swingQuat = new T.Quaternion();
  const swingEuler = new T.Euler();

  return {
    root,
    body,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    hpLights,
    stLights,
    backpackGroup,
    setGauges(hpFrac, stFrac, visible) {
      backpackGroup.visible = visible;
      const hpG = gameFeel.gaugeLights(hpFrac, 5);
      const stG = gameFeel.gaugeLights(stFrac, 5);
      for (let i = 0; i < 5; i++) {
        hpLights[i].emissive.setHex(hpG.low ? 0xf25b49 : hpFrac < 0.55 ? 0xf3b84c : 0x52e092);
        hpLights[i].emissiveIntensity = hpG.lights[i] * 2.2;
        hpLights[i].color.setHex(hpG.lights[i] > 0.05 ? 0x26353a : 0x141b20);
        stLights[i].emissive.setHex(stG.low ? 0xf6a945 : 0x54d2f2);
        stLights[i].emissiveIntensity = stG.lights[i] * 2.2;
        stLights[i].color.setHex(stG.lights[i] > 0.05 ? 0x26353a : 0x141b20);
      }
    },
    animate(dt, speed, grounded, swingT) {
      const moveAmt = Math.min(1, speed / 5.5);
      const runAmt = Math.min(1, Math.max(0, (speed - 2.6) / 3.0));
      if (idleAct) idleAct.weight = 1 - moveAmt;
      if (walkAct) walkAct.weight = moveAmt * (1 - runAmt);
      if (runAct) runAct.weight = moveAmt * runAmt;
      mixer.update(Math.max(0, dt) * (grounded ? 1 : 0.35));

      if (!grounded) {
        rig.bones.thighL.rotation.x = -0.35;
        rig.bones.thighR.rotation.x = 0.28;
        rig.bones.shinL.rotation.x = 0.45;
        rig.bones.shinR.rotation.x = 0.32;
      }
      if (swingT > 0) {
        const s = Math.sin(Math.min(1, swingT) * Math.PI);
        swingEuler.set(-1.65 * s, 0, -0.35 * s);
        swingQuat.setFromEuler(swingEuler);
        rig.bones.upperArmR.quaternion.multiply(swingQuat);
        rig.bones.chest.rotation.y = 0.22 * s;
      } else {
        rig.bones.chest.rotation.y *= 0.8;
      }
    },
  };
}

export function buildCourse(scene: T.Scene, small: boolean): CourseRig {
  const disposable: (T.BufferGeometry | T.Material | T.Texture)[] = [];
  const track = <X extends T.BufferGeometry | T.Material | T.Texture>(x: X): X => {
    disposable.push(x);
    return x;
  };
  const cleanupFns: (() => void)[] = [];

  // Bright warm late-afternoon sky dome
  const skyGeo = track(new T.SphereGeometry(95, 24, 16));
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 4;
  skyCanvas.height = 128;
  const sg = skyCanvas.getContext('2d')!;
  const grad = sg.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#4f86c2');
  grad.addColorStop(0.45, '#9ec3de');
  grad.addColorStop(0.62, '#f2dfb8');
  grad.addColorStop(1.0, '#c8b496');
  sg.fillStyle = grad;
  sg.fillRect(0, 0, 4, 128);
  const skyTex = track(new T.CanvasTexture(skyCanvas));
  skyTex.colorSpace = T.SRGBColorSpace;
  const skyMat = track(new T.MeshBasicNodeMaterial({ map: skyTex, side: T.BackSide, depthWrite: false }));
  scene.add(new T.Mesh(skyGeo, skyMat));

  scene.fog = new T.Fog(0xdccdb3, 52, 148);

  const hemi = new T.HemisphereLight(0xcbe2fa, 0x8b7454, 0.95);
  scene.add(hemi);
  const sun = new T.DirectionalLight(0xfff1d4, 2.5);
  sun.position.set(16, 26, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 90;
  sun.shadow.camera.left = -24;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -42;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const stoneTex = track(makeFlagstoneTexture());
  const woodTex = track(makeWoodTexture());
  const stoneMat = track(new T.MeshStandardNodeMaterial({ map: stoneTex, roughness: 0.9, metalness: 0.02 }));
  const wallMat = track(new T.MeshStandardNodeMaterial({ color: 0xc2b399, roughness: 0.92, metalness: 0.02 }));
  const woodMat = track(new T.MeshStandardNodeMaterial({ map: woodTex, roughness: 0.85, metalness: 0.04 }));
  const gapMat = track(new T.MeshStandardNodeMaterial({ color: 0x3b352d, roughness: 1.0 }));
  const guideColor = 0xf2c96d;
  const contrastValue = gameFeel.contrastRatio(guideColor, 0x26323a);

  const platforms: PlatformBox[] = [];
  const addPlatform = (cx: number, cz: number, w: number, d: number, topY: number, thick = 1.6, mat = stoneMat) => {
    const geo = track(new T.BoxGeometry(w, thick, d));
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(cx, topY - thick / 2, cz);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    scene.add(mesh);
    platforms.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, topY });
    return mesh;
  };

  // 1) Courtyard deck split by a jumpable gap (`z: -5.2 .. -8.6`, 3.4 m span!)
  addPlatform(0, 2.4, 15.6, 15.2, 0);
  addPlatform(0, -22.2, 16.4, 27.2, 0);
  const trough = new T.Mesh(track(new T.BoxGeometry(16.0, 0.6, 3.6)), gapMat);
  trough.position.set(0, -2.1, -6.9);
  trough.receiveShadow = true;
  scene.add(trough);

  // Warm stone perimeter curbs & parapet walls
  for (const sx of [-7.9, 7.9]) {
    const rail = new T.Mesh(track(new T.BoxGeometry(0.65, 1.35, 15.6)), wallMat);
    rail.position.set(sx, 0.675, 2.4);
    rail.receiveShadow = true;
    rail.castShadow = true;
    scene.add(rail);
  }
  for (const sx of [-8.3, 8.3]) {
    const rail = new T.Mesh(track(new T.BoxGeometry(0.65, 1.55, 27.4)), wallMat);
    rail.position.set(sx, 0.775, -22.2);
    rail.receiveShadow = true;
    rail.castShadow = true;
    scene.add(rail);
  }
  const lip = new T.Mesh(track(new T.BoxGeometry(15.6, 0.14, 0.42)), track(new T.MeshStandardNodeMaterial({ color: 0xe6d4ae, roughness: 0.7 })));
  lip.position.set(0, 0.01, -5.0);
  scene.add(lip);
  const landLip = new T.Mesh(track(new T.BoxGeometry(16.4, 0.14, 0.42)), track(new T.MeshStandardNodeMaterial({ color: 0xe6d4ae, roughness: 0.7 })));
  landLip.position.set(0, 0.01, -8.8);
  scene.add(landLip);

  // 2) Leading Lines & Warm Lantern Posts guiding the eye toward the goal archway
  const guideMats: T.MeshStandardNodeMaterial[] = [];
  const lanternMats: T.MeshStandardNodeMaterial[] = [];
  const addStrip = (x: number, z: number, len: number, w = 0.28) => {
    const mat = track(new T.MeshStandardNodeMaterial({ color: guideColor, emissive: guideColor, emissiveIntensity: 0.75, roughness: 0.35 }));
    guideMats.push(mat);
    const bezel = new T.Mesh(track(new T.BoxGeometry(w + 0.12, 0.025, len + 0.1)), gapMat);
    bezel.position.set(x, 0.008, z);
    scene.add(bezel);
    const m = new T.Mesh(track(new T.BoxGeometry(w, 0.036, len)), mat);
    m.position.set(x, 0.016, z);
    scene.add(m);
  };
  addStrip(0, 2.2, 6.2, 0.34);
  addStrip(0, -13.0, 6.2, 0.34);
  addStrip(0, -23.0, 10.6, 0.34);

  const postMat = track(new T.MeshStandardNodeMaterial({ color: 0x4f4337, roughness: 0.85 }));
  const addLantern = (x: number, z: number) => {
    const post = new T.Mesh(track(new T.CylinderGeometry(0.11, 0.14, 2.9, 8)), postMat);
    post.position.set(x, 1.45, z);
    post.castShadow = true;
    scene.add(post);
    const mat = track(new T.MeshStandardNodeMaterial({ color: 0xffe49e, emissive: 0xffbe55, emissiveIntensity: 1.65, roughness: 0.2 }));
    lanternMats.push(mat);
    const bulb = new T.Mesh(track(new T.OctahedronGeometry(0.24, 0)), mat);
    bulb.position.set(x, 3.08, z);
    scene.add(bulb);
  };
  for (const lz of [-4.6, -9.2, -16.2, -23.8, -30.5]) {
    addLantern(-4.2, lz);
    addLantern(4.2, lz);
  }

  // 3) Training Dummy (target for hit pause + shake + stick impact)
  const dummyPos = new T.Vector3(-2.3, 0, -12.0);
  const dummyBase = new T.Mesh(track(new T.CylinderGeometry(0.65, 0.72, 0.18, 12)), wallMat);
  dummyBase.position.set(dummyPos.x, 0.09, dummyPos.z);
  dummyBase.receiveShadow = true;
  scene.add(dummyBase);
  const dummyPivot = new T.Group();
  dummyPivot.position.set(dummyPos.x, 0.18, dummyPos.z);
  const dPost = new T.Mesh(track(new T.CylinderGeometry(0.1, 0.12, 1.55, 10)), woodMat);
  dPost.position.y = 0.78;
  dPost.castShadow = true;
  const dCross = new T.Mesh(track(new T.CylinderGeometry(0.06, 0.06, 1.18, 8)), woodMat);
  dCross.rotation.z = Math.PI / 2;
  dCross.position.y = 1.2;
  dCross.castShadow = true;
  const dBody = new T.Mesh(track(new T.CylinderGeometry(0.32, 0.26, 0.78, 12)), track(new T.MeshStandardNodeMaterial({ color: 0xb98d59, roughness: 0.9 })));
  dBody.position.y = 1.12;
  dBody.castShadow = true;
  const dHead = new T.Mesh(track(new T.SphereGeometry(0.22, 12, 10)), track(new T.MeshStandardNodeMaterial({ color: 0xd0a875, roughness: 0.85 })));
  dHead.position.y = 1.72;
  dHead.castShadow = true;
  const dTarget = new T.Mesh(track(new T.RingGeometry(0.09, 0.18, 20)), track(new T.MeshStandardNodeMaterial({ color: 0xd94e3f, roughness: 0.6, side: T.DoubleSide })));
  dTarget.position.set(0, 1.12, 0.3);
  dummyPivot.add(dPost, dCross, dBody, dHead, dTarget);
  scene.add(dummyPivot);

  // 4) Wooden Guard — real engine-kit humanoid wearing carved oak armor (announced Telegraph swing!)
  const guardPos = new T.Vector3(2.2, 0, -17.8);
  const guardRingMat = track(new T.MeshStandardNodeMaterial({ color: 0x5c6870, emissive: 0xffa733, emissiveIntensity: 0.05, roughness: 0.5 }));
  const guardRing = new T.Mesh(track(new T.RingGeometry(1.55, 1.82, 28)), guardRingMat);
  guardRing.rotation.x = -Math.PI / 2;
  guardRing.position.set(guardPos.x, 0.03, guardPos.z);
  scene.add(guardRing);

  const gDims = humanoidDims({ height: 1.08, shoulders: 1.16, depth: 1.12, hips: 1.05 });
  const guardBuilt = buildKitHumanoid(
    'Guard',
    {
      skin: 0xb88454,
      hair: 0x4f321b,
      shirt: 0x8d5b34,
      pants: 0x3b332d,
      shoes: 0x2a211b,
      badge: 0xc29248,
      accent: 0x6f4324,
      lens: 0xffa236,
    },
    gDims,
    { hair: 'none', sleeves: 'long', jacket: true, wristCuffs: true },
  );
  const guardRoot = new T.Group();
  guardRoot.position.copy(guardPos);
  guardRoot.add(guardBuilt.holder);

  const guardEyeMat = track(new T.MeshStandardNodeMaterial({ color: 0x26201a, emissive: 0xffa236, emissiveIntensity: 0.25, roughness: 0.2 }));
  const gVisor = new T.Mesh(track(new T.BoxGeometry(0.18, 0.055, 0.06)), guardEyeMat);
  gVisor.position.set(0, 0.11, 0.11);
  guardBuilt.rig.bones.head.add(gVisor);

  // Wooden guard practice stick mounted in right hand; `upperArmR` rotates to telegraph & strike.
  const gStick = new T.Mesh(
    track(new T.CylinderGeometry(0.032, 0.042, 1.32, 8)),
    track(new T.MeshStandardNodeMaterial({ color: 0x7b4c24, roughness: 0.8 })),
  );
  gStick.rotation.x = Math.PI * 0.48;
  gStick.position.set(0, -0.05, 0.56);
  gStick.castShadow = true;
  guardBuilt.rig.bones.handR.add(gStick);
  const guardArm: T.Object3D = guardBuilt.rig.bones.upperArmR;
  scene.add(guardRoot);

  // 5) Fair Chance Chest on carved plinth
  const chestPos = new T.Vector3(-2.3, 0, -24.2);
  const plinth = new T.Mesh(track(new T.BoxGeometry(2.1, 0.34, 1.7)), wallMat);
  plinth.position.set(chestPos.x, 0.17, chestPos.z);
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  scene.add(plinth);
  const chestBase = new T.Mesh(track(new T.BoxGeometry(1.16, 0.56, 0.78)), woodMat);
  chestBase.position.set(chestPos.x, 0.62, chestPos.z);
  chestBase.castShadow = true;
  scene.add(chestBase);
  const chestGlowMat = track(new T.MeshStandardNodeMaterial({ color: 0xd9a44a, emissive: 0xffc64b, emissiveIntensity: 0.15, roughness: 0.3, metalness: 0.7 }));
  const chestTrim = new T.Mesh(track(new T.BoxGeometry(1.22, 0.09, 0.82)), chestGlowMat);
  chestTrim.position.set(chestPos.x, 0.89, chestPos.z);
  scene.add(chestTrim);
  const chestLid = new T.Group();
  chestLid.position.set(chestPos.x, 0.9, chestPos.z - 0.39);
  const lidMesh = new T.Mesh(track(new T.BoxGeometry(1.18, 0.28, 0.78)), woodMat);
  lidMesh.position.set(0, 0.14, 0.39);
  lidMesh.castShadow = true;
  chestLid.add(lidMesh);
  scene.add(chestLid);
  const chestToken = new T.Mesh(track(new T.OctahedronGeometry(0.24, 0)), track(new T.MeshStandardNodeMaterial({ color: 0xffd564, emissive: 0xffb326, emissiveIntensity: 1.5, roughness: 0.2, metalness: 0.8 })));
  chestToken.position.set(chestPos.x, 1.25, chestPos.z);
  chestToken.visible = false;
  scene.add(chestToken);

  // 6) Archway Goal Gate + side Lost-Player glowing ledge (`LostHelp` after 20 s)
  const gatePos = new T.Vector3(0, 0, -31.8);
  for (const gx of [-2.4, 2.4]) {
    const col = new T.Mesh(track(new T.BoxGeometry(0.9, 4.8, 0.9)), wallMat);
    col.position.set(gx, 2.4, gatePos.z);
    col.castShadow = true;
    col.receiveShadow = true;
    scene.add(col);
  }
  const lintel = new T.Mesh(track(new T.BoxGeometry(6.2, 0.85, 1.05)), wallMat);
  lintel.position.set(0, 5.1, gatePos.z);
  lintel.castShadow = true;
  scene.add(lintel);
  const lostHandleMat = track(new T.MeshStandardNodeMaterial({ color: 0xd9a44a, emissive: 0xffc83b, emissiveIntensity: 0, roughness: 0.3, metalness: 0.75 }));
  const gateCrest = new T.Mesh(track(new T.OctahedronGeometry(0.55, 0)), lostHandleMat);
  gateCrest.position.set(0, 3.3, gatePos.z + 0.15);
  scene.add(gateCrest);

  // Side climbable ledge that begins glowing softly after 20 s for lost players
  const lostLedgeMat = track(new T.MeshStandardNodeMaterial({ color: 0xd6c7ae, emissive: 0xffcc3d, emissiveIntensity: 0, roughness: 0.65 }));
  addPlatform(4.3, -29.2, 2.6, 2.4, 0.75, 0.75, lostLedgeMat);

  // 7) Rolling grassy hills & engine `DesignedTree` grove behind the archway and along both flanks
  const hillsGeo = track(new T.PlaneGeometry(148, 128, small ? 40 : 64, small ? 36 : 52));
  hillsGeo.rotateX(-Math.PI / 2);
  hillsGeo.translate(0, 0, -24);
  const hPos = hillsGeo.getAttribute('position');
  const hCol = new Float32Array(hPos.count * 3);
  const tmpC = new T.Color();
  for (let i = 0; i < hPos.count; i++) {
    const x = hPos.getX(i);
    const z = hPos.getZ(i);
    const y = hillHeight(x, z);
    hPos.setY(i, y);
    const t = Math.min(1, Math.max(0, (y + 0.4) / 10));
    tmpC.setRGB(0.38 + 0.20 * t, 0.50 + 0.12 * t, 0.28 + 0.14 * t);
    hCol[i * 3] = tmpC.r;
    hCol[i * 3 + 1] = tmpC.g;
    hCol[i * 3 + 2] = tmpC.b;
  }
  hillsGeo.setAttribute('color', new T.BufferAttribute(hCol, 3));
  hillsGeo.computeVertexNormals();
  const hillMat = track(new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0 }));
  const hillsMesh = new T.Mesh(hillsGeo, hillMat);
  hillsMesh.receiveShadow = true;
  scene.add(hillsMesh);

  const maps = treeMaps(!small);
  const oak = DesignedTree.build({ preset: 'oak_medium', years: 56, seed: 314 }, small ? 'phone' : 'high');
  const pine = DesignedTree.build({ preset: 'pine_large', years: 60, seed: 315 }, small ? 'phone' : 'high');
  const bush = DesignedTree.build({ preset: 'bush_1', years: 28, seed: 316 }, 'phone');
  allAtOnce(maps.steps(oak.shape));
  allAtOnce(maps.steps(pine.shape));
  allAtOnce(maps.steps(bush.shape));

  const placeAt = (x: number, z: number, yaw: number, scale: number): Plant => ({
    x,
    y: Math.max(-0.5, hillHeight(x, z) - 0.18),
    z,
    yaw,
    scale,
  });
  const oakPlants: Plant[] = [
    [-14.5, -39.5, 0.4, 0.95], [-6.8, -43.5, 1.9, 1.12], [7.8, -42.0, 2.7, 1.05],
    [16.2, -36.5, 4.1, 0.92], [-18.5, -21.0, 1.1, 0.88], [18.0, -19.5, 3.5, 0.96],
    [-19.5, -8.0, 2.2, 0.86], [20.5, -5.0, 5.1, 0.90],
  ].map(([x, z, yaw, s]) => placeAt(x, z, yaw, s));
  const pinePlants: Plant[] = [
    [-10.5, -49.0, 0.7, 1.05], [-2.0, -51.5, 1.8, 1.18], [5.2, -52.5, 3.1, 1.12],
    [12.5, -48.0, 4.6, 1.02], [21.5, -44.0, 0.3, 1.08], [-22.5, -38.0, 2.5, 1.02],
    [-16.0, -56.0, 3.9, 1.24], [1.5, -60.0, 5.4, 1.20], [18.0, -56.0, 1.3, 1.16],
    [-25.0, -14.0, 4.0, 0.96], [25.0, -13.0, 2.9, 1.00],
  ].map(([x, z, yaw, s]) => placeAt(x, z, yaw, s));
  const bushPlants: Plant[] = [
    [-11.8, -36.0, 0.2, 0.85], [11.6, -36.2, 1.4, 0.92], [-4.5, -39.2, 2.8, 0.88],
    [4.4, -39.0, 4.1, 0.82], [-13.5, -16.0, 0.9, 0.78], [13.5, -14.5, 3.3, 0.80],
    [-12.5, -27.5, 2.1, 0.84], [12.8, -26.8, 5.0, 0.86],
  ].map(([x, z, yaw, s]) => placeAt(x, z, yaw, s));

  const forest = grove(
    small
      ? [
          { tree: oak, plants: oakPlants.slice(0, 5) },
          { tree: pine, plants: pinePlants.slice(0, 7) },
          { tree: bush, plants: bushPlants.slice(0, 5) },
        ]
      : [
          { tree: oak, plants: oakPlants },
          { tree: pine, plants: pinePlants },
          { tree: bush, plants: bushPlants },
        ],
    maps,
    false,
  );
  scene.add(forest.group);
  cleanupFns.push(() => {
    forest.group.removeFromParent();
    forest.dispose();
    oak.dispose();
    pine.dispose();
    bush.dispose();
  });

  // Dust/spark puff pool (zero gore — warm timber dust & brass sparks!)
  const dustPool: { mesh: T.Mesh; vel: T.Vector3; life: number }[] = [];
  const puffGeo = track(new T.BoxGeometry(0.11, 0.11, 0.11));
  for (let i = 0; i < 24; i++) {
    const mat = track(new T.MeshBasicNodeMaterial({ color: 0xffe4a1, transparent: true, opacity: 0.85 }));
    const mesh = new T.Mesh(puffGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    dustPool.push({ mesh, vel: new T.Vector3(), life: 0 });
  }

  return {
    platforms,
    guideMats,
    lanternMats,
    dummyPivot,
    dummyPos,
    guardRoot,
    guardArm,
    guardEyeMat,
    guardRingMat,
    guardPos,
    chestLid,
    chestGlowMat,
    chestToken,
    chestPos,
    lostLedgeMat,
    lostHandleMat,
    gatePos,
    dustPool,
    contrastValue,
    setLeading(on: boolean) {
      for (const m of guideMats) {
        m.emissiveIntensity = on ? 0.75 : 0;
        m.color.setHex(on ? guideColor : 0x9b9081);
      }
      for (const m of lanternMats) {
        m.emissiveIntensity = on ? 1.65 : 0.05;
        m.color.setHex(on ? 0xffe49e : 0x867d70);
      }
    },
    updateTrees(camera: T.Camera, dt: number) {
      forest.update(camera, dt, 0.35, 1, -1);
    },
    spawnPuff(x, y, z, color, count = 8) {
      let n = 0;
      for (const p of dustPool) {
        if (p.life > 0) continue;
        p.mesh.visible = true;
        p.mesh.position.set(x, y, z);
        (p.mesh.material as T.MeshBasicNodeMaterial).color.setHex(color);
        (p.mesh.material as T.MeshBasicNodeMaterial).opacity = 0.9;
        const a = (n / count) * Math.PI * 2 + Math.random() * 0.6;
        const sp = 1.4 + Math.random() * 2.2;
        p.vel.set(Math.cos(a) * sp, 1.5 + Math.random() * 2.6, Math.sin(a) * sp);
        p.life = 0.42 + Math.random() * 0.2;
        if (++n >= count) break;
      }
    },
    tickPuffs(dt) {
      for (const p of dustPool) {
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.mesh.visible = false;
          continue;
        }
        p.vel.y -= 9.5 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(Math.max(0.15, p.life * 2.1));
        (p.mesh.material as T.MeshBasicNodeMaterial).opacity = Math.max(0, p.life * 2.2);
      }
    },
    dispose() {
      for (const fn of cleanupFns) fn();
      for (const d of disposable) d.dispose();
    },
  };
}
