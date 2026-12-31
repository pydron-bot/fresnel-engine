/**
 * Warm stone-and-timber training courtyard + ceramic Scout Bot + props for the Game Feel page.
 * Zero downloaded files, zero gore, zero existing-game references; procedural canvas textures only.
 */
import * as T from 'three/webgpu';
import { gameFeel } from 'fresnel-engine/experimental';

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
  readonly guardArm: T.Group;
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

export function createScoutBot(): ScoutBot {
  const root = new T.Group();
  const body = new T.Group();
  root.add(body);

  const ceramic = new T.MeshStandardNodeMaterial({ color: 0xf1eadc, roughness: 0.36, metalness: 0.05 });
  const slate = new T.MeshStandardNodeMaterial({ color: 0x3b4d5a, roughness: 0.55, metalness: 0.35 });
  const brass = new T.MeshStandardNodeMaterial({ color: 0xd9a44a, roughness: 0.35, metalness: 0.75 });
  const visorMat = new T.MeshStandardNodeMaterial({ color: 0x203744, emissive: 0x4cd4c7, emissiveIntensity: 0.9, roughness: 0.2 });
  const stickMat = new T.MeshStandardNodeMaterial({ color: 0xa46f3c, roughness: 0.78 });

  // Torso
  const torso = new T.Mesh(new T.BoxGeometry(0.56, 0.62, 0.36), ceramic);
  torso.position.y = 0.98;
  torso.castShadow = true;
  body.add(torso);

  const belt = new T.Mesh(new T.BoxGeometry(0.58, 0.1, 0.38), brass);
  belt.position.y = 0.74;
  body.add(belt);

  // Head
  const head = new T.Mesh(new T.BoxGeometry(0.42, 0.36, 0.36), ceramic);
  head.position.y = 1.5;
  head.castShadow = true;
  body.add(head);

  const visor = new T.Mesh(new T.BoxGeometry(0.32, 0.12, 0.06), visorMat);
  visor.position.set(0, 1.51, -0.17);
  body.add(visor);

  const antenna = new T.Mesh(new T.CylinderGeometry(0.015, 0.018, 0.18, 8), brass);
  antenna.position.set(0.12, 1.76, 0);
  body.add(antenna);
  const bulb = new T.Mesh(new T.SphereGeometry(0.04, 10, 8), visorMat);
  bulb.position.set(0.12, 1.86, 0);
  body.add(bulb);

  // Legs
  const leftLeg = new T.Group();
  leftLeg.position.set(-0.14, 0.66, 0);
  const legGeo = new T.BoxGeometry(0.16, 0.56, 0.18);
  const lLegMesh = new T.Mesh(legGeo, slate);
  lLegMesh.position.y = -0.28;
  lLegMesh.castShadow = true;
  const footGeo = new T.BoxGeometry(0.18, 0.1, 0.28);
  const lFoot = new T.Mesh(footGeo, brass);
  lFoot.position.set(0, -0.6, -0.04);
  leftLeg.add(lLegMesh, lFoot);
  body.add(leftLeg);

  const rightLeg = new T.Group();
  rightLeg.position.set(0.14, 0.66, 0);
  const rLegMesh = new T.Mesh(legGeo, slate);
  rLegMesh.position.y = -0.28;
  rLegMesh.castShadow = true;
  const rFoot = new T.Mesh(footGeo, brass);
  rFoot.position.set(0, -0.6, -0.04);
  rightLeg.add(rLegMesh, rFoot);
  body.add(rightLeg);

  // Arms + wooden practice stick in right hand
  const leftArm = new T.Group();
  leftArm.position.set(-0.36, 1.2, 0);
  const armGeo = new T.BoxGeometry(0.14, 0.48, 0.15);
  const lArmMesh = new T.Mesh(armGeo, slate);
  lArmMesh.position.y = -0.22;
  lArmMesh.castShadow = true;
  leftArm.add(lArmMesh);
  body.add(leftArm);

  const rightArm = new T.Group();
  rightArm.position.set(0.36, 1.2, 0);
  const rArmMesh = new T.Mesh(armGeo, slate);
  rArmMesh.position.y = -0.22;
  rArmMesh.castShadow = true;
  const stick = new T.Mesh(new T.CylinderGeometry(0.024, 0.032, 0.92, 8), stickMat);
  stick.rotation.x = Math.PI * 0.45;
  stick.position.set(0, -0.44, -0.42);
  stick.castShadow = true;
  rightArm.add(rArmMesh, stick);
  body.add(rightArm);

  // Diegetic backpack with 5 health lights & 5 stamina lights (`gameFeel.gaugeLights`)
  const backpackGroup = new T.Group();
  backpackGroup.position.set(0, 1.0, 0.24);
  const pack = new T.Mesh(new T.BoxGeometry(0.46, 0.48, 0.14), slate);
  pack.castShadow = true;
  backpackGroup.add(pack);

  const hpLights: T.MeshStandardNodeMaterial[] = [];
  const stLights: T.MeshStandardNodeMaterial[] = [];
  const ledGeo = new T.BoxGeometry(0.068, 0.056, 0.04);
  for (let i = 0; i < 5; i++) {
    const hMat = new T.MeshStandardNodeMaterial({ color: 0x162428, emissive: 0x52e092, emissiveIntensity: 1.8, roughness: 0.25 });
    const hMesh = new T.Mesh(ledGeo, hMat);
    hMesh.position.set(-0.148 + i * 0.074, 0.09, 0.065);
    backpackGroup.add(hMesh);
    hpLights.push(hMat);

    const sMat = new T.MeshStandardNodeMaterial({ color: 0x162428, emissive: 0x54d2f2, emissiveIntensity: 1.8, roughness: 0.25 });
    const sMesh = new T.Mesh(ledGeo, sMat);
    sMesh.position.set(-0.148 + i * 0.074, -0.06, 0.065);
    backpackGroup.add(sMesh);
    stLights.push(sMat);
  }
  body.add(backpackGroup);

  let walkPhase = 0;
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
      if (grounded) walkPhase += dt * (4 + speed * 2.2);
      const legSwing = grounded ? Math.sin(walkPhase) * 0.55 * moveAmt : 0.32;
      leftLeg.rotation.x = legSwing;
      rightLeg.rotation.x = -legSwing;
      leftArm.rotation.x = grounded ? -legSwing * 0.85 : -0.4;
      body.position.y = grounded ? Math.abs(Math.sin(walkPhase * 2)) * 0.045 * moveAmt : 0.04;
      if (swingT > 0) {
        const s = Math.sin(Math.min(1, swingT) * Math.PI);
        rightArm.rotation.x = -1.65 * s;
        rightArm.rotation.z = -0.35 * s;
        body.rotation.y = 0.25 * s;
      } else {
        rightArm.rotation.x = grounded ? legSwing * 0.65 : -0.5;
        rightArm.rotation.z = 0;
        body.rotation.y = 0;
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

  scene.fog = new T.Fog(0xdccdb3, 28, 86);

  const hemi = new T.HemisphereLight(0xcbe2fa, 0x8b7454, 0.95);
  scene.add(hemi);
  const sun = new T.DirectionalLight(0xfff1d4, 2.5);
  sun.position.set(16, 26, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 90;
  sun.shadow.camera.left = -22;
  sun.shadow.camera.right = 22;
  sun.shadow.camera.top = 26;
  sun.shadow.camera.bottom = -42;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const flagTex = track(makeFlagstoneTexture());
  const woodTex = track(makeWoodTexture());
  const stoneMat = track(new T.MeshStandardNodeMaterial({ map: flagTex, color: 0xe6dac5, roughness: 0.86 }));
  const wallMat = track(new T.MeshStandardNodeMaterial({ color: 0xbda88e, roughness: 0.9 }));
  const woodMat = track(new T.MeshStandardNodeMaterial({ map: woodTex, color: 0xc29362, roughness: 0.78 }));
  const mossMat = track(new T.MeshStandardNodeMaterial({ color: 0x566c49, roughness: 0.96 }));
  const brassMat = track(new T.MeshStandardNodeMaterial({ color: 0xd9a44a, roughness: 0.35, metalness: 0.78 }));

  const platforms: PlatformBox[] = [];
  const addPlatform = (cx: number, cz: number, w: number, d: number, topY: number, h: number, mat: T.Material) => {
    const mesh = new T.Mesh(track(new T.BoxGeometry(w, h, d)), mat);
    mesh.position.set(cx, topY - h / 2, cz);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    scene.add(mesh);
    platforms.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, topY });
    return mesh;
  };

  // Lower courtyard floor under the gap (soft mossy trough, zero harm!)
  const trough = new T.Mesh(track(new T.BoxGeometry(46, 0.8, 70)), mossMat);
  trough.position.set(0, -1.9, -15);
  trough.receiveShadow = true;
  scene.add(trough);

  // 1) Start terrace (z = +4 .. -4.8) with a gentle teaching step before the gap
  addPlatform(0, -0.4, 11, 8.8, 0, 2.2, stoneMat);
  // Subtle teaching step rising 0.35 m right before the gap lip
  addPlatform(0, -3.9, 6.2, 1.8, 0.35, 0.35, woodMat);

  // 2) Main training courtyard past the forgiving 3.2 m gap (z = -8.0 .. -33.5)
  addPlatform(0, -20.8, 13, 25.6, 0, 2.2, stoneMat);

  // Low courtyard balustrades along the sides (clear sightlines to the gate)
  for (const sx of [-6.1, 6.1]) {
    const rail = new T.Mesh(track(new T.BoxGeometry(0.55, 0.9, 25.4)), wallMat);
    rail.position.set(sx, 0.45, -20.8);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }
  for (const sx of [-5.1, 5.1]) {
    const rail = new T.Mesh(track(new T.BoxGeometry(0.55, 0.9, 8.4)), wallMat);
    rail.position.set(sx, 0.45, -0.4);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }

  // Timber safety edge planks at the jump lip & landing
  const lip = new T.Mesh(track(new T.BoxGeometry(6.2, 0.14, 0.45)), brassMat);
  lip.position.set(0, 0.3, -4.7);
  scene.add(lip);
  const landLip = new T.Mesh(track(new T.BoxGeometry(6.2, 0.14, 0.45)), brassMat);
  landLip.position.set(0, -0.02, -8.1);
  scene.add(landLip);

  // Leading-the-eye inlaid floor strips + warm lanterns running all the way to the Gate
  const guideMats: T.MeshStandardNodeMaterial[] = [];
  const lanternMats: T.MeshStandardNodeMaterial[] = [];
  const guideColor = 0xffe066;
  const bezelMat = track(new T.MeshStandardNodeMaterial({ color: 0x26323a, roughness: 0.85 }));
  const contrastValue = gameFeel.contrastRatio(guideColor, 0x26323a);

  const addGuideStrip = (x: number, y: number, z: number, w: number, d: number) => {
    const bezel = new T.Mesh(track(new T.BoxGeometry(w + 0.16, 0.03, d + 0.12)), bezelMat);
    bezel.position.set(x, y - 0.006, z);
    scene.add(bezel);
    const mat = track(new T.MeshStandardNodeMaterial({ color: guideColor, emissive: guideColor, emissiveIntensity: 0.78, roughness: 0.32 }));
    const m = new T.Mesh(track(new T.BoxGeometry(w, 0.04, d)), mat);
    m.position.set(x, y, z);
    scene.add(m);
    guideMats.push(mat);
  };
  addGuideStrip(0, 0.02, 0.4, 0.32, 6.2);
  addGuideStrip(0, 0.37, -3.9, 0.32, 1.7);
  addGuideStrip(0, 0.02, -19.8, 0.32, 23.0);

  for (const lz of [-2.4, -9.2, -15.0, -21.0, -27.2]) {
    for (const lx of [-3.4, 3.4]) {
      const post = new T.Mesh(track(new T.CylinderGeometry(0.11, 0.14, 2.3, 8)), wallMat);
      post.position.set(lx, 1.15, lz);
      post.castShadow = true;
      scene.add(post);
      const lMat = track(new T.MeshStandardNodeMaterial({ color: 0xffe49e, emissive: 0xffb84d, emissiveIntensity: 1.6, roughness: 0.2 }));
      const bulb = new T.Mesh(track(new T.BoxGeometry(0.32, 0.38, 0.32)), lMat);
      bulb.position.set(lx, 2.42, lz);
      scene.add(bulb);
      lanternMats.push(lMat);
    }
  }

  // 3) Training Dummy (spring pivot, wooden post, woven sack head)
  const dummyPos = new T.Vector3(-2.3, 0, -12.0);
  const dummyBase = new T.Mesh(track(new T.CylinderGeometry(0.65, 0.72, 0.18, 12)), wallMat);
  dummyBase.position.set(dummyPos.x, 0.09, dummyPos.z);
  dummyBase.receiveShadow = true;
  scene.add(dummyBase);
  const dummyPivot = new T.Group();
  dummyPivot.position.set(dummyPos.x, 0.18, dummyPos.z);
  const dPost = new T.Mesh(track(new T.CylinderGeometry(0.1, 0.12, 1.55, 8)), woodMat);
  dPost.position.y = 0.78;
  dPost.castShadow = true;
  const dCross = new T.Mesh(track(new T.BoxGeometry(1.15, 0.14, 0.14)), woodMat);
  dCross.position.y = 1.15;
  dCross.castShadow = true;
  const sackMat = track(new T.MeshStandardNodeMaterial({ color: 0xd8c398, roughness: 0.92 }));
  const dBody = new T.Mesh(track(new T.CylinderGeometry(0.28, 0.32, 0.78, 12)), sackMat);
  dBody.position.y = 1.05;
  dBody.castShadow = true;
  const dHead = new T.Mesh(track(new T.SphereGeometry(0.23, 12, 10)), sackMat);
  dHead.position.y = 1.65;
  dHead.castShadow = true;
  const dTarget = new T.Mesh(track(new T.CylinderGeometry(0.16, 0.16, 0.06, 12)), track(new T.MeshStandardNodeMaterial({ color: 0xc8553d, roughness: 0.6 })));
  dTarget.rotation.x = Math.PI / 2;
  dTarget.position.set(0, 1.12, 0.3);
  dummyPivot.add(dPost, dCross, dBody, dHead, dTarget);
  scene.add(dummyPivot);

  // 4) Wooden Guard automaton (announced Telegraph swing!)
  const guardPos = new T.Vector3(2.2, 0, -17.8);
  const guardRingMat = track(new T.MeshStandardNodeMaterial({ color: 0x5c6870, emissive: 0xffa733, emissiveIntensity: 0.05, roughness: 0.5 }));
  const guardRing = new T.Mesh(track(new T.RingGeometry(1.55, 1.82, 28)), guardRingMat);
  guardRing.rotation.x = -Math.PI / 2;
  guardRing.position.set(guardPos.x, 0.03, guardPos.z);
  scene.add(guardRing);

  const guardRoot = new T.Group();
  guardRoot.position.copy(guardPos);
  const gBase = new T.Mesh(track(new T.CylinderGeometry(0.45, 0.52, 0.42, 10)), woodMat);
  gBase.position.y = 0.21;
  gBase.castShadow = true;
  const gTorso = new T.Mesh(track(new T.BoxGeometry(0.76, 0.96, 0.54)), woodMat);
  gTorso.position.y = 0.92;
  gTorso.castShadow = true;
  const gHead = new T.Mesh(track(new T.BoxGeometry(0.52, 0.46, 0.48)), woodMat);
  gHead.position.y = 1.66;
  gHead.castShadow = true;
  const guardEyeMat = track(new T.MeshStandardNodeMaterial({ color: 0x26201a, emissive: 0xffa236, emissiveIntensity: 0.2, roughness: 0.2 }));
  const gVisor = new T.Mesh(track(new T.BoxGeometry(0.38, 0.12, 0.06)), guardEyeMat);
  gVisor.position.set(0, 1.67, 0.23);
  const guardArm = new T.Group();
  guardArm.position.set(-0.48, 1.24, 0.08);
  const gArmMesh = new T.Mesh(track(new T.BoxGeometry(0.18, 0.66, 0.18)), woodMat);
  gArmMesh.position.y = -0.26;
  gArmMesh.castShadow = true;
  const gStick = new T.Mesh(track(new T.CylinderGeometry(0.035, 0.045, 1.35, 8)), track(new T.MeshStandardNodeMaterial({ color: 0x7b4c24, roughness: 0.8 })));
  gStick.rotation.x = Math.PI * 0.48;
  gStick.position.set(0, -0.58, 0.62);
  gStick.castShadow = true;
  guardArm.add(gArmMesh, gStick);
  guardRoot.add(gBase, gTorso, gHead, gVisor, guardArm);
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

  // Subtle decorative shrubs & distant stone hills (warm background silhouette)
  const hillMat = track(new T.MeshStandardNodeMaterial({ color: 0x8ea085, roughness: 0.98 }));
  for (const [hx, hz, rx, ry] of [[-26, -34, 18, 9], [28, -28, 22, 11], [0, -58, 34, 14], [-32, 12, 16, 7]]) {
    const hill = new T.Mesh(track(new T.SphereGeometry(rx, 16, 10)), hillMat);
    hill.scale.set(1, ry / rx, 0.75);
    hill.position.set(hx, -2.5, hz);
    scene.add(hill);
  }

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
        p.vel.y -= 7.5 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += dt * 4;
        p.mesh.rotation.y += dt * 3;
        (p.mesh.material as T.MeshBasicNodeMaterial).opacity = Math.max(0, p.life * 2);
      }
    },
    dispose() {
      for (const d of disposable) d.dispose();
    },
  };
}
