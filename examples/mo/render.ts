/**
 * Gray-box 3D renderer for Mơ (Job 206).
 * Pure gray shapes only — NO art at all. Pre-allocates EVERY mesh & material upfront so
 * 0 pipelines compile during play, <= 40 materials (we use 14), <= 120 draws, <= 180k tris.
 */
import * as THREE from 'three/webgpu';
import { createMoGirl } from '../mo-person/model';
import { buildLacquerPond, type LacquerEnv } from './lacquer';
import type { MoState, EnemyKind } from './rules/types';
import type { MoTuning } from './rules/tuning';

export interface RenderStats {
  backend: string;
  draws: number;
  triangles: number;
  materials: number;
  compiledAfterStart: number;
  ready: boolean;
}

interface EnemyRig {
  group: THREE.Group;
  body: THREE.Mesh;
  nose: THREE.Mesh;
  extra: THREE.Mesh; // Roll Call arm / Perfect Score top stamp
  mirrorHat: THREE.Mesh; // Sleek Mirror Girl gold hat silhouette
  hpRoot: THREE.Group; // Unrotated billboarding wrapper so HP bars stay crisp & level!
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  kind: EnemyKind;
  prevState: string;
}

interface TelegraphRig {
  group: THREE.Group;
  fill: THREE.Mesh;
  ring: THREE.Mesh;
  arcFill: THREE.Mesh;
  arcEdge: THREE.Mesh;
  crossA: THREE.Mesh;
  crossB: THREE.Mesh;
  line: THREE.Mesh;
  lineBorder: THREE.Mesh;
}

interface ParticleSlot {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const MAX_ENEMIES = 20;
const MAX_PROJS = 28;
const MAX_OBSTACLES = 12;
const MAX_LANES = 6;
const MAX_DECOYS = 6;
const MAX_CRAYONS = 6;
const MAX_PARTICLES = 48;

export class MoRenderer {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly raycaster = new THREE.Raycaster();
  readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private ready = false;
  private compiledDuringPlay = 0;
  private materialCount = 0;
  private reducedShake = false;
  private lastDraws = 0;
  private lastTris = 0;

  // Player rig: ONE capsule with a nose, staff, hat, shadow & charge ring
  private playerGroup = new THREE.Group();
  private playerBody: THREE.Mesh;
  private playerNose: THREE.Mesh;
  private playerStaffPivot = new THREE.Group();
  private playerStaff: THREE.Mesh;
  private playerHat: THREE.Mesh;
  private moGirl: ReturnType<typeof createMoGirl> | null = null;
  private playerChargeRing: THREE.Mesh;
  private playerShellRing: THREE.Mesh;
  private shadowSlashMesh: THREE.Mesh;

  // Shared materials (strictly <= 40 — we create 14!)
  private mats: Record<string, THREE.MeshStandardNodeMaterial | THREE.MeshBasicNodeMaterial>;

  // Pre-allocated pools
  private enemyRigs: EnemyRig[] = [];
  private telegraphRigs: TelegraphRig[] = [];
  private projMeshes: THREE.Mesh[] = [];
  private obstacleMeshes: THREE.Mesh[] = [];
  private fireHazardRigs: THREE.Group[] = [];
  private laneMeshes: THREE.Mesh[] = [];
  private decoyMeshes: THREE.Mesh[] = [];
  private crayonMeshes: THREE.Mesh[] = [];
  private crayonMats: THREE.MeshBasicNodeMaterial[] = [];
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private arenaFloor: THREE.Mesh;
  private arenaGrid: THREE.GridHelper;
  private borderWalls: THREE.Mesh[] = [];
  private lacquer: LacquerEnv | null = null;
  private lacquerMode = true;
  private revealTime = 0;
  private lastRoomKey = '';
  private elapsedSec = 0;

  private tmpV = new THREE.Vector3();
  private shakeX = 0;
  private shakeZ = 0;

  // Last-tick enemy state tracker for telegraph audio cues
  onTelegraphStart?: (heavy: boolean) => void;

  private constructor(canvas: HTMLCanvasElement, forceWebGL: boolean, lacquerMode: boolean) {
    this.lacquerMode = lacquerMode;
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = false; // clean crisp readability at full 60 fps on phones

    this.scene.background = new THREE.Color(lacquerMode ? 0x070403 : 0x1f2226);
    this.scene.fog = new THREE.Fog(lacquerMode ? 0x070403 : 0x1f2226, lacquerMode ? 32 : 26, lacquerMode ? 62 : 48);

    this.camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.5, 90);
    this.camera.position.set(0, 17.5, 13.5);
    this.camera.lookAt(0, 0, 0.6);

    // Calm high-readability lighting (warm gold-tinted moonlight in lacquer mode!)
    const hemi = new THREE.HemisphereLight(lacquerMode ? 0xf3e4c8 : 0xf3f4f6, lacquerMode ? 0x261d14 : 0x3b3f46, lacquerMode ? 1.15 : 1.35);
    const key = new THREE.DirectionalLight(lacquerMode ? 0xffe4b0 : 0xffffff, lacquerMode ? 1.2 : 1.15);
    key.position.set(8, 18, 10);
    const rim = new THREE.DirectionalLight(0xffe0b2, 0.5);
    rim.position.set(-10, 8, -10);
    this.scene.add(hemi, key, rim);

    // Strictly <= 40 materials (16 base + 9 lacquer = 25 total!)
    this.mats = {
      floor: new THREE.MeshStandardNodeMaterial({ color: 0x3a3e44, roughness: 0.92, metalness: 0.02 }),
      wall: new THREE.MeshStandardNodeMaterial({ color: 0x26292e, roughness: 0.88 }),
      player: new THREE.MeshStandardNodeMaterial({ color: lacquerMode ? 0xc93d2b : 0xc2c6cc, roughness: lacquerMode ? 0.42 : 0.62 }), // warm vermilion (son) = HER!
      nose: new THREE.MeshStandardNodeMaterial({ color: lacquerMode ? 0xefe3c6 : 0xd94e3b, roughness: 0.4 }),
      flash: new THREE.MeshBasicNodeMaterial({ color: 0xfff3d4 }),
      enemyRoll: new THREE.MeshStandardNodeMaterial({ color: 0x767c85, roughness: 0.78 }),
      enemyWhisper: new THREE.MeshStandardNodeMaterial({ color: 0x9aa0a8, roughness: 0.75 }),
      enemyPerfect: new THREE.MeshStandardNodeMaterial({ color: 0x5c6169, roughness: 0.82 }),
      mirror: new THREE.MeshStandardNodeMaterial({ color: 0xd8bd76, roughness: 0.3, metalness: 0.55 }), // gold-tinted mirror
      telegraphGold: new THREE.MeshBasicNodeMaterial({ color: 0xf4c44e, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false }),
      telegraphFill: new THREE.MeshBasicNodeMaterial({ color: 0x1a1c20, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
      telegraphDanger: new THREE.MeshBasicNodeMaterial({ color: 0xf4c44e, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
      obstacle: new THREE.MeshStandardNodeMaterial({ color: lacquerMode ? 0x3d352e : 0x565b63, roughness: lacquerMode ? 0.55 : 0.85 }),
      hazard: new THREE.MeshBasicNodeMaterial({ color: 0xf0b840, transparent: true, opacity: 0.84 }),
      hpBg: new THREE.MeshBasicNodeMaterial({ color: 0x14100d }),
      hpFill: new THREE.MeshBasicNodeMaterial({ color: lacquerMode ? 0xefe3c6 : 0xe5e7eb }),
    };
    // 4 joyful crayon line materials for Paps · Color With Me (28 + 4 = 32 <= 40 budget!)
    const crayonColors = [0xe05a47, 0x3b82c4, 0xeab308, 0x4aa35a];
    for (const cc of crayonColors) {
      this.crayonMats.push(new THREE.MeshBasicNodeMaterial({ color: cc, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false }));
    }
    this.materialCount = Object.keys(this.mats).length + this.crayonMats.length;

    // Arena floor & subtle tactical grid (hidden in lacquer mode where Study A pond replaces them!)
    this.arenaFloor = new THREE.Mesh(new THREE.PlaneGeometry(24, 17), this.mats.floor);
    this.arenaFloor.rotation.x = -Math.PI / 2;
    this.arenaFloor.position.y = -0.02;
    this.arenaFloor.visible = !lacquerMode;
    this.scene.add(this.arenaFloor);

    this.arenaGrid = new THREE.GridHelper(22, 11, 0x525760, 0x454952);
    this.arenaGrid.scale.set(1, 1, 15 / 22);
    this.arenaGrid.position.y = 0.002;
    this.arenaGrid.visible = !lacquerMode;
    this.scene.add(this.arenaGrid);

    const wallGeo = new THREE.BoxGeometry(1, 0.85, 1);
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(wallGeo, this.mats.wall);
      w.visible = !lacquerMode;
      this.scene.add(w);
      this.borderWalls.push(w);
    }

    if (lacquerMode) {
      this.lacquer = buildLacquerPond(11.0, 7.5);
      this.scene.add(this.lacquer.group);
      this.materialCount += this.lacquer.materialCount;
      // Integrate the Studio agent's girl (`examples/mo-person/model.ts`) in place of the capsule!
      this.moGirl = createMoGirl(false);
      this.moGirl.dress(true);
      this.moGirl.group.scale.setScalar(1.12);
      this.playerGroup.add(this.moGirl.group);
      this.materialCount += 2; // cloth + leaf VertexColor materials
    }

    // Player capsule + nose + bamboo staff (Tre) + leaf hat (Nón lá)
    this.playerBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.85, 6, 14), this.mats.player);
    this.playerBody.position.y = 0.85;
    this.playerNose = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 8), this.mats.nose);
    this.playerNose.rotation.x = Math.PI / 2;
    this.playerNose.position.set(0, 1.12, 0.48);

    this.playerStaff = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.0, 8), this.mats.player);
    this.playerStaff.rotation.x = Math.PI / 2;
    this.playerStaff.position.set(0.55, 0.9, 0.9);
    this.playerStaffPivot.add(this.playerStaff);

    this.playerHat = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.34, 16), this.mats.nose);
    this.playerHat.position.set(0, 1.66, 0);

    this.playerChargeRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 24), this.mats.telegraphGold);
    this.playerChargeRing.rotation.x = -Math.PI / 2;
    this.playerChargeRing.position.y = 0.04;
    this.playerChargeRing.visible = false;

    this.playerShellRing = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.78, 24), this.mats.hpFill);
    this.playerShellRing.rotation.x = -Math.PI / 2;
    this.playerShellRing.position.y = 0.05;
    this.playerShellRing.visible = false;

    this.shadowSlashMesh = new THREE.Mesh(new THREE.RingGeometry(1.1, 2.4, 18, 1, -1.0, 2.0), this.mats.flash);
    this.shadowSlashMesh.rotation.x = -Math.PI / 2;
    this.shadowSlashMesh.position.y = 0.75;
    this.shadowSlashMesh.visible = false;

    this.playerGroup.add(this.playerBody, this.playerNose, this.playerStaffPivot, this.playerHat, this.playerChargeRing, this.playerShellRing, this.shadowSlashMesh);
    if (this.moGirl) {
      this.playerBody.visible = false;
      this.playerNose.visible = false;
      this.playerStaffPivot.visible = false;
      this.playerHat.visible = false;
    }
    this.scene.add(this.playerGroup);

    // Pre-allocate enemy pool (max 20)
    const capGeo = new THREE.CapsuleGeometry(0.42, 0.85, 5, 12);
    const noseGeo = new THREE.ConeGeometry(0.14, 0.34, 7);
    const extraGeo = new THREE.BoxGeometry(0.28, 0.25, 1.75);
    const mHatGeo = new THREE.ConeGeometry(0.58, 0.34, 16);
    const hpBgGeo = new THREE.PlaneGeometry(1.08, 0.14);
    const hpFillGeo = new THREE.PlaneGeometry(1.0, 0.09);

    for (let i = 0; i < MAX_ENEMIES; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const body = new THREE.Mesh(capGeo, this.mats.enemyRoll);
      body.position.y = 0.82;
      const nose = new THREE.Mesh(noseGeo, this.mats.telegraphGold);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, 1.0, 0.48);
      const extra = new THREE.Mesh(extraGeo, this.mats.enemyRoll);
      extra.position.set(0.45, 0.95, 0.72);
      const mirrorHat = new THREE.Mesh(mHatGeo, this.mats.mirror);
      mirrorHat.position.set(0, 1.72, 0);
      mirrorHat.visible = false;
      const hpRoot = new THREE.Group();
      hpRoot.position.set(0, 2.32, 0);
      const hpBarBg = new THREE.Mesh(hpBgGeo, this.mats.hpBg);
      hpBarBg.rotation.x = -0.68;
      const hpBarFill = new THREE.Mesh(hpFillGeo, this.mats.hpFill);
      hpBarFill.position.set(0, 0, 0.012);
      hpBarFill.rotation.x = -0.68;
      hpRoot.add(hpBarBg, hpBarFill);
      g.add(body, nose, extra, mirrorHat, hpRoot);
      this.scene.add(g);
      this.enemyRigs.push({ group: g, body, nose, extra, mirrorHat, hpRoot, hpBarBg, hpBarFill, kind: 'whisper', prevState: 'chase' });
    }

    // Pre-allocate telegraph floor indicators (gold-edged + fill, incl. true arc wedge!)
    const discGeo = new THREE.CircleGeometry(1, 28);
    const ringGeo = new THREE.RingGeometry(0.88, 1.0, 28);
    const arcSpan = 2.05; // matches Roll Call arcRad; rotated to point down +Z
    const arcFillGeo = new THREE.CircleGeometry(1, 18, -arcSpan * 0.5, arcSpan);
    const arcEdgeGeo = new THREE.RingGeometry(0.88, 1.0, 18, 1, -arcSpan * 0.5, arcSpan);
    const crossGeo = new THREE.BoxGeometry(1, 0.03, 1);
    const lineGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const fill = new THREE.Mesh(discGeo, this.mats.telegraphDanger);
      fill.rotation.x = -Math.PI / 2;
      fill.position.y = 0.03;
      const ring = new THREE.Mesh(ringGeo, this.mats.telegraphGold);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.045;
      const arcFill = new THREE.Mesh(arcFillGeo, this.mats.telegraphDanger);
      arcFill.rotation.order = 'YXZ';
      arcFill.rotation.x = -Math.PI / 2;
      arcFill.rotation.y = -Math.PI / 2;
      arcFill.position.y = 0.032;
      const arcEdge = new THREE.Mesh(arcEdgeGeo, this.mats.telegraphGold);
      arcEdge.rotation.order = 'YXZ';
      arcEdge.rotation.x = -Math.PI / 2;
      arcEdge.rotation.y = -Math.PI / 2;
      arcEdge.position.y = 0.046;
      const crossA = new THREE.Mesh(crossGeo, this.mats.telegraphDanger);
      crossA.position.y = 0.035;
      const crossB = new THREE.Mesh(crossGeo, this.mats.telegraphGold);
      crossB.position.y = 0.04;
      const line = new THREE.Mesh(lineGeo, this.mats.telegraphDanger);
      line.rotation.x = -Math.PI / 2;
      line.position.y = 0.032;
      const lineBorder = new THREE.Mesh(lineGeo, this.mats.telegraphGold);
      lineBorder.rotation.x = -Math.PI / 2;
      lineBorder.position.y = 0.025;
      g.add(fill, ring, arcFill, arcEdge, crossA, crossB, line, lineBorder);
      this.scene.add(g);
      this.telegraphRigs.push({ group: g, fill, ring, arcFill, arcEdge, crossA, crossB, line, lineBorder });
    }

    // Pre-allocate projectile pool
    const projGeo = new THREE.ConeGeometry(0.55, 0.28, 14);
    for (let i = 0; i < MAX_PROJS; i++) {
      const m = new THREE.Mesh(projGeo, this.mats.nose);
      m.visible = false;
      this.scene.add(m);
      this.projMeshes.push(m);
    }

    // Pre-allocate obstacle pool
    const obsGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < MAX_OBSTACLES; i++) {
      const m = new THREE.Mesh(obsGeo, this.mats.obstacle);
      m.visible = false;
      this.scene.add(m);
      this.obstacleMeshes.push(m);
    }

    // Pre-allocate floating water-fire hazard visuals (match exact hitbox with gold rim + flickering flame!)
    const fireRimGeo = new THREE.RingGeometry(0.84, 0.98, 28);
    const fireInnerRingGeo = new THREE.RingGeometry(0.46, 0.54, 22);
    const fireSaucerGeo = new THREE.CylinderGeometry(0.28, 0.2, 0.08, 12);
    const fireFlameGeo = new THREE.ConeGeometry(0.18, 0.62, 10);
    for (let i = 0; i < 4; i++) {
      const fg = new THREE.Group();
      fg.visible = false;
      const rim = new THREE.Mesh(fireRimGeo, this.mats.telegraphGold);
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = 0.035;
      const inner = new THREE.Mesh(fireInnerRingGeo, this.mats.telegraphGold);
      inner.rotation.x = -Math.PI / 2;
      inner.position.y = 0.038;
      const saucer = new THREE.Mesh(fireSaucerGeo, this.mats.wall);
      saucer.position.y = 0.04;
      const mainFlame = new THREE.Mesh(fireFlameGeo, this.mats.hazard);
      mainFlame.position.y = 0.36;
      const coreFlame = new THREE.Mesh(fireFlameGeo, this.mats.flash);
      coreFlame.position.y = 0.28;
      coreFlame.scale.set(0.55, 0.68, 0.55);
      fg.add(rim, inner, saucer, mainFlame, coreFlame);
      this.scene.add(fg);
      this.fireHazardRigs.push(fg);
    }

    // Pre-allocate motorbike hazard lane pool
    const laneGeo = new THREE.BoxGeometry(1, 0.55, 1);
    for (let i = 0; i < MAX_LANES; i++) {
      const m = new THREE.Mesh(laneGeo, this.mats.hazard);
      m.visible = false;
      this.scene.add(m);
      this.laneMeshes.push(m);
    }

    // Pre-allocate decoy pool (Tall Tale gift)
    const decoyGeo = new THREE.CapsuleGeometry(0.36, 0.72, 4, 10);
    for (let i = 0; i < MAX_DECOYS; i++) {
      const m = new THREE.Mesh(decoyGeo, this.mats.telegraphGold);
      m.visible = false;
      this.scene.add(m);
      this.decoyMeshes.push(m);
    }

    // Pre-allocate crayon line pool (Paps · Color With Me)
    const crayonGeo = new THREE.PlaneGeometry(1, 0.34);
    for (let i = 0; i < MAX_CRAYONS; i++) {
      const m = new THREE.Mesh(crayonGeo, this.crayonMats[i % this.crayonMats.length]);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.048;
      m.visible = false;
      this.scene.add(m);
      this.crayonMeshes.push(m);
    }

    // Pre-allocate particle burst pool (gold leaf & eggshell flat chips!)
    const partGeo = lacquerMode ? new THREE.BoxGeometry(0.28, 0.032, 0.2) : new THREE.BoxGeometry(0.18, 0.18, 0.18);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const m = new THREE.Mesh(partGeo, i % 2 === 0 ? this.mats.telegraphGold : this.mats.flash);
      m.visible = false;
      this.scene.add(m);
      this.particles.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.35 });
    }
  }

  static async create(canvas: HTMLCanvasElement, forceWebGL: boolean, lacquerMode = true): Promise<MoRenderer> {
    const r = new MoRenderer(canvas, forceWebGL, lacquerMode);
    await r.renderer.init();
    // Pre-compile every material & geometry variant BEFORE play starts so 0 pipelines compile mid-fight!
    await r.prewarm();
    return r;
  }

  private async prewarm() {
    this.renderer.info.autoReset = false;
    // Temporarily reveal one of each pool variant briefly during compileAsync so WebGPU/WebGL warms every PSO.
    const savedVis = [
      ...this.enemyRigs.map((e) => e.group.visible),
      ...this.telegraphRigs.map((t) => t.group.visible),
    ];
    this.enemyRigs[0].group.visible = true;
    this.telegraphRigs[0].group.visible = true;
    this.projMeshes[0].visible = true;
    this.obstacleMeshes[0].visible = true;
    this.fireHazardRigs[0].visible = true;
    this.laneMeshes[0].visible = true;
    this.decoyMeshes[0].visible = true;
    for (let i = 0; i < 4; i++) this.crayonMeshes[i].visible = true;
    this.particles[0].mesh.visible = true;
    this.playerChargeRing.visible = true;
    this.playerShellRing.visible = true;
    this.shadowSlashMesh.visible = true;

    if (typeof (this.renderer as unknown as { compileAsync?: unknown }).compileAsync === 'function') {
      await (this.renderer as unknown as { compileAsync: (s: THREE.Scene, c: THREE.Camera) => Promise<void> }).compileAsync(this.scene, this.camera);
    }
    this.renderer.render(this.scene, this.camera);
    // Warm non-pond lacquer floor material too so entering classroom/etc. compiles 0 pipelines mid-play!
    if (this.lacquer) {
      this.lacquer.setPondVisible(false);
      this.renderer.render(this.scene, this.camera);
      this.lacquer.setPondVisible(true);
    }

    // Hide pools again cleanly
    this.enemyRigs.forEach((e, i) => { e.group.visible = savedVis[i]; });
    this.telegraphRigs.forEach((t, i) => { t.group.visible = savedVis[MAX_ENEMIES + i]; });
    this.projMeshes[0].visible = false;
    this.obstacleMeshes[0].visible = false;
    this.fireHazardRigs[0].visible = false;
    this.laneMeshes[0].visible = false;
    this.decoyMeshes[0].visible = false;
    for (let i = 0; i < 4; i++) this.crayonMeshes[i].visible = false;
    this.particles[0].mesh.visible = false;
    this.playerChargeRing.visible = false;
    this.playerShellRing.visible = false;
    this.shadowSlashMesh.visible = false;

    // Hook pipeline creation counter honestly (only counts compilations AFTER start!).
    const backendObj = (this.renderer as unknown as { backend?: { getPipeline?: (...a: unknown[]) => unknown; _createRenderPipeline?: (...a: unknown[]) => unknown } }).backend;
    if (backendObj && typeof backendObj._createRenderPipeline === 'function') {
      const orig = backendObj._createRenderPipeline.bind(backendObj);
      backendObj._createRenderPipeline = (...args: unknown[]) => {
        if (this.ready) this.compiledDuringPlay++;
        return orig(...args);
      };
    }

    // Also render once cleanly with real initial state hidden
    this.renderer.render(this.scene, this.camera);
    this.ready = true;
  }

  setReducedShake(v: boolean) {
    this.reducedShake = v;
  }

  resize(w: number, h: number) {
    this.camera.aspect = Math.max(0.2, w / Math.max(1, h));
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  /** Project screen pointer onto floor plane (y=0) for crisp desktop mouse aim. */
  aimFromPointer(clientX: number, clientY: number, px: number, pz: number): [number, number] {
    const ndcX = (clientX / Math.max(1, innerWidth)) * 2 - 1;
    const ndcY = -(clientY / Math.max(1, innerHeight)) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.floorPlane, this.tmpV);
    if (!hit) return [0, -1];
    const dx = hit.x - px;
    const dz = hit.z - pz;
    const l = Math.hypot(dx, dz);
    return l > 0.15 ? [dx / l, dz / l] : [0, -1];
  }

  spawnBurst(x: number, z: number, count: number, heavy: boolean) {
    for (let i = 0; i < count; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const spd = (heavy ? 5.5 : 3.2) * (0.4 + Math.random() * 0.9);
      slot.mesh.visible = true;
      slot.mesh.position.set(x, 0.75 + Math.random() * 0.4, z);
      slot.mesh.scale.setScalar(heavy ? 1.2 : 0.78);
      slot.vx = Math.cos(a) * spd;
      slot.vz = Math.sin(a) * spd;
      slot.vy = 2.5 + Math.random() * 3.8;
      slot.maxLife = 0.24 + Math.random() * 0.22;
      slot.life = slot.maxLife;
    }
  }

  sync(state: MoState, tuning: MoTuning, dt: number) {
    // Border walls scaled to tuning room size
    const hw = tuning.roomHalfW;
    const hh = tuning.roomHalfH;
    this.arenaFloor.scale.set(hw / 11, hh / 7.5, 1);
    this.borderWalls[0].position.set(0, 0.42, -hh - 0.5);
    this.borderWalls[0].scale.set(hw * 2 + 2, 0.85, 1);
    this.borderWalls[1].position.set(0, 0.42, hh + 0.5);
    this.borderWalls[1].scale.set(hw * 2 + 2, 0.85, 1);
    this.borderWalls[2].position.set(-hw - 0.5, 0.42, 0);
    this.borderWalls[2].scale.set(1, 0.85, hh * 2 + 2);
    this.borderWalls[3].position.set(hw + 0.5, 0.42, 0);
    this.borderWalls[3].scale.set(1, 0.85, hh * 2 + 2);

    // Subtle camera tracking keeps whole room readable on phone & desktop
    const shakeMul = this.reducedShake ? 0.15 : 1.0;
    this.shakeX += (state.shakeX * shakeMul - this.shakeX) * Math.min(1, 24 * dt);
    this.shakeZ += (state.shakeZ * shakeMul - this.shakeZ) * Math.min(1, 24 * dt);
    const camDist = this.camera.aspect < 1.55 ? 20.5 : 17.5;
    // Lower camera slightly in lacquer mode so moon, clouds, pavilion, church & curb frame cleanly!
    const isPondRoom = state.currentRoom === 'water_puppet_stage' || state.currentRoom === 'mirror_stage';
    const camY = this.lacquerMode && isPondRoom ? (this.camera.aspect < 1.55 ? 10.6 : 10.0) : camDist;
    const camZ = this.lacquerMode && isPondRoom ? (this.camera.aspect < 1.55 ? 19.2 : 17.8) : camDist * 0.78;
    this.camera.position.set(state.px * 0.28 + this.shakeX, camY, state.pz * 0.18 + camZ + this.shakeZ);
    this.camera.lookAt(state.px * 0.14, this.lacquerMode && isPondRoom ? 0.92 : 0, state.pz * 0.1 - (this.lacquerMode && isPondRoom ? 1.8 : -0.2));

    // Rubbed-in room arrival (gold leaf first, then lacquer color over 1.25 s!)
    this.elapsedSec += dt;
    const roomKey = `${state.roomStep}:${state.currentRoom}`;
    if (roomKey !== this.lastRoomKey) {
      this.lastRoomKey = roomKey;
      this.revealTime = 0;
    }
    this.revealTime = Math.min(1.25, this.revealTime + dt);
    if (this.lacquer) {
      this.lacquer.setPondVisible(isPondRoom);
      this.lacquer.setReveal(this.revealTime / 1.25);
      this.lacquer.update(this.elapsedSec, this.camera.position.x);
    }

    // Update player (Studio girl B sliding cleanly in her dream tunic, or gray-box capsule in ?look=gray)
    this.playerGroup.position.set(state.px, 0, state.pz);
    const yaw = Math.atan2(state.facingX, state.facingZ);
    this.playerGroup.rotation.y = yaw;
    const isDashing = state.dashTimer > 0;
    if (this.moGirl) {
      const hitRecoil = state.playerFlash > 0 ? -0.18 : 0;
      const swingLean = state.attackTimer > 0 ? 0.14 : isDashing ? 0.2 : 0;
      this.moGirl.group.rotation.x = swingLean + hitRecoil;
      this.moGirl.group.scale.set(isDashing ? 1.04 : 1.12, isDashing ? 1.05 : 1.12, isDashing ? 1.18 : 1.12);
      this.shadowSlashMesh.visible = state.attackTimer > 0;
      if (this.shadowSlashMesh.visible) {
        const frac = 1 - Math.min(1, state.attackTimer / Math.max(0.05, tuning.staffSwingDuration));
        this.shadowSlashMesh.rotation.z = frac * 0.4;
      }
    } else {
      this.playerBody.material = state.playerFlash > 0 ? this.mats.flash : this.mats.player;
      this.playerBody.scale.set(isDashing ? 0.88 : 1, isDashing ? 0.82 : 1, isDashing ? 1.24 : 1);
      this.playerHat.visible = !state.hatOut;
      this.playerHat.material = state.hatEmpowered ? this.mats.telegraphGold : this.mats.nose;
      this.playerStaff.visible = state.weapon === 'staff' || state.attackTimer > 0;
      if (state.attackTimer > 0) {
        const frac = 1 - Math.min(1, state.attackTimer / Math.max(0.05, tuning.staffSwingDuration));
        const dir = state.comboStep % 2 === 0 ? 1 : -1;
        this.playerStaffPivot.rotation.y = (frac - 0.5) * 2.7 * dir;
        this.shadowSlashMesh.visible = true;
        this.shadowSlashMesh.rotation.z = frac * 0.4;
      } else {
        this.playerStaffPivot.rotation.y = 0;
        this.shadowSlashMesh.visible = false;
      }
    }
    this.playerChargeRing.visible = state.chargeTime > 0.08;
    if (this.playerChargeRing.visible) {
      const c = Math.min(1, state.chargeTime / Math.max(0.1, tuning.chargeTimeSec));
      this.playerChargeRing.scale.setScalar(0.8 + c * 2.4);
    }
    this.playerShellRing.visible = state.shellReady;

    // Update obstacles (plus flickering floating water fires for lacquer fire hazards!)
    let fireIdx = 0;
    for (let i = 0; i < MAX_OBSTACLES; i++) {
      const o = state.obstacles[i];
      const m = this.obstacleMeshes[i];
      if (!o || (o.kind === 'awning' && o.fallen)) {
        m.visible = false;
        continue;
      }
      if (o.kind === 'fire' && this.lacquerMode && fireIdx < this.fireHazardRigs.length) {
        m.visible = false;
        const fg = this.fireHazardRigs[fireIdx++];
        fg.visible = true;
        fg.position.set(o.x, 0.01, o.z);
        fg.scale.set(o.hw, 1, o.hh);
        const flick = 0.88 + Math.sin(this.elapsedSec * 7.5 + fireIdx * 1.9) * 0.14 + Math.cos(this.elapsedSec * 12.1 + fireIdx) * 0.07;
        fg.children[3].scale.set(1.0, flick, 1.0);
        fg.children[4].scale.set(0.55, 0.68 * flick, 0.55);
        const ringPulse = 0.94 + Math.sin(this.elapsedSec * 2.2 + fireIdx) * 0.06;
        fg.children[1].scale.setScalar(ringPulse);
        continue;
      }
      m.visible = true;
      if (o.kind === 'steam') {
        m.material = this.mats.telegraphFill;
        m.position.set(o.x, 0.25, o.z);
        m.scale.set(o.hw * 2, 0.5, o.hh * 2);
      } else if (o.kind === 'fire') {
        m.material = this.mats.telegraphDanger;
        m.position.set(o.x, 0.14, o.z);
        m.scale.set(o.hw * 2, 0.28, o.hh * 2);
      } else if (o.kind === 'awning') {
        m.material = this.mats.telegraphGold;
        m.position.set(o.x, 2.2, o.z);
        m.scale.set(o.hw * 2, 0.22, o.hh * 2);
      } else {
        m.material = this.mats.obstacle;
        // Keep the stage dock deck low on the water puppet pond so all 3 bamboo bays stay cleanly visible!
        const h = o.kind === 'desk' ? 0.95 : (this.lacquerMode && state.currentRoom === 'water_puppet_stage' ? 0.34 : 1.5);
        m.position.set(o.x, h * 0.5, o.z);
        m.scale.set(o.hw * 2, h, o.hh * 2);
      }
    }
    for (let i = fireIdx; i < this.fireHazardRigs.length; i++) {
      this.fireHazardRigs[i].visible = false;
    }

    // Update motorbike hazard lanes
    for (let i = 0; i < MAX_LANES; i++) {
      const l = state.lanes[i];
      const m = this.laneMeshes[i];
      if (!l) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      m.position.set(l.x, 0.35, l.z);
      m.scale.set(l.halfLen * 2, 0.7, l.halfWidth * 2);
    }

    // Update Tall Tale decoys
    for (let i = 0; i < MAX_DECOYS; i++) {
      const d = state.decoys[i];
      const m = this.decoyMeshes[i];
      if (!d) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      m.position.set(d.x, 0.72, d.z);
    }

    // Update Paps · Color With Me crayon lines
    for (let i = 0; i < MAX_CRAYONS; i++) {
      const cl = state.crayonLines[i];
      const m = this.crayonMeshes[i];
      if (!cl) {
        m.visible = false;
        continue;
      }
      const dx = cl.x2 - cl.x1;
      const dz = cl.z2 - cl.z1;
      const len = Math.max(0.2, Math.hypot(dx, dz));
      m.visible = true;
      m.material = this.crayonMats[cl.colorIndex];
      m.position.set((cl.x1 + cl.x2) * 0.5, 0.048, (cl.z1 + cl.z2) * 0.5);
      m.rotation.set(-Math.PI / 2, 0, -Math.atan2(dz, dx));
      m.scale.set(len, 1, 1);
    }

    // Update enemies + floor telegraphs
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = state.enemies[i];
      const rig = this.enemyRigs[i];
      const tgRig = this.telegraphRigs[i];
      if (!e) {
        rig.group.visible = false;
        tgRig.group.visible = false;
        rig.prevState = 'none';
        continue;
      }

      if (e.state === 'windup' && rig.prevState !== 'windup' && e.telegraph) {
        this.onTelegraphStart?.(e.telegraph.heavy);
      }
      rig.prevState = e.state;

      rig.group.visible = true;
      // Paps · Fore! parabolic golf-ball launch height arc!
      let arcY = 0;
      if (e.arcTimer && e.arcTimer > 0 && e.arcDur) {
        const u = 1 - Math.min(1, e.arcTimer / e.arcDur);
        arcY = 4 * (e.arcHeight ?? 2.4) * u * (1 - u);
      }
      rig.group.position.set(e.x, arcY, e.z);
      const eYaw = Math.atan2(e.facingX, e.facingZ);
      rig.group.rotation.y = eYaw;
      rig.hpRoot.rotation.y = -eYaw; // Keep HP bars strictly horizontal facing screen!

      const flash = e.hitFlash > 0;
      const windup = e.state === 'windup';
      const bodyMat = flash
        ? this.mats.flash
        : e.kind === 'mirror_girl'
          ? this.mats.mirror
          : e.kind === 'roll_call'
            ? this.mats.enemyRoll
            : e.kind === 'perfect_score'
              ? this.mats.enemyPerfect
              : this.mats.enemyWhisper;
      rig.body.material = bodyMat;
      rig.extra.material = windup ? this.mats.telegraphGold : bodyMat;
      rig.mirrorHat.visible = false;

      if (e.kind === 'whisper') {
        rig.body.scale.set(0.75, 0.62, 0.75);
        rig.extra.visible = false;
        rig.nose.position.set(0, 0.75, 0.35);
        rig.hpRoot.position.y = 1.65;
      } else if (e.kind === 'roll_call') {
        rig.body.scale.set(0.95, 1.15, 0.95);
        rig.extra.visible = true;
        rig.extra.scale.set(0.85, 0.9, windup ? 1.55 : 1.15);
        rig.extra.position.set(0.55, 1.15, windup ? 1.25 : 0.8);
        rig.hpRoot.position.y = 2.4;
      } else if (e.kind === 'perfect_score') {
        rig.body.scale.set(1.55, 1.15, 1.55);
        rig.extra.visible = true;
        rig.extra.scale.set(4.0, 1.4, 0.75);
        rig.extra.position.set(0, windup ? 2.45 : 1.55, 0);
        rig.hpRoot.position.y = 2.85;
      } else {
        // Mirror Girl: sleek gold mirror of Mơ with matching cone hat!
        rig.body.scale.set(1.02, 1.02, 1.02);
        rig.extra.visible = e.state === 'offer_hand';
        if (rig.extra.visible) {
          rig.extra.scale.set(0.65, 0.55, 0.85);
          rig.extra.position.set(0.28, 1.0, 0.72);
        }
        rig.mirrorHat.visible = true;
        rig.mirrorHat.material = windup ? this.mats.telegraphGold : this.mats.mirror;
        rig.hpRoot.position.y = 2.45;
      }
      // Windup lean pose (readability by pose, gold edge & sound — never color alone!)
      rig.body.rotation.x = windup ? -0.22 : 0;
      const hpFrac = Math.max(0.02, e.hp / Math.max(1, e.maxHp));
      rig.hpBarFill.scale.x = hpFrac;
      rig.hpBarFill.position.x = -(1 - hpFrac) * 0.5;
      rig.hpBarBg.visible = e.state !== 'offer_hand';
      rig.hpBarFill.visible = e.state !== 'offer_hand';

      // Telegraph floor shape
      const tg = e.telegraph;
      if (!tg) {
        tgRig.group.visible = false;
      } else {
        const frac = Math.min(1, tg.elapsed / Math.max(0.05, tg.duration));
        tgRig.group.visible = true;
        tgRig.group.position.set(tg.x, 0, tg.z);
        tgRig.group.rotation.y = Math.atan2(tg.dirX, tg.dirZ);
        tgRig.fill.visible = false;
        tgRig.ring.visible = false;
        tgRig.arcFill.visible = false;
        tgRig.arcEdge.visible = false;
        tgRig.crossA.visible = false;
        tgRig.crossB.visible = false;
        tgRig.line.visible = false;
        tgRig.lineBorder.visible = false;
        if (tg.kind === 'circle') {
          tgRig.ring.visible = true;
          tgRig.fill.visible = true;
          tgRig.ring.scale.setScalar(tg.radius);
          tgRig.fill.scale.setScalar(tg.radius * (0.25 + 0.75 * frac));
        } else if (tg.kind === 'arc') {
          tgRig.arcEdge.visible = true;
          tgRig.arcFill.visible = true;
          tgRig.arcEdge.scale.setScalar(tg.radius);
          tgRig.arcFill.scale.setScalar(tg.radius * (0.25 + 0.75 * frac));
        } else if (tg.kind === 'grid') {
          tgRig.crossA.visible = true;
          tgRig.crossB.visible = true;
          const armL = tg.length * 2;
          tgRig.crossA.scale.set(armL, 1, 2.1 * (0.3 + 0.7 * frac));
          tgRig.crossB.scale.set(2.1 * (0.3 + 0.7 * frac), 1, armL);
        } else {
          tgRig.line.visible = true;
          tgRig.lineBorder.visible = true;
          tgRig.lineBorder.position.set(0, 0.025, tg.length * 0.5);
          tgRig.lineBorder.scale.set(tg.radius * 2 + 0.25, tg.length, 1);
          tgRig.line.position.set(0, 0.035, tg.length * 0.5 * frac);
          tgRig.line.scale.set(tg.radius * 2, tg.length * frac, 1);
        }
      }
    }

    // Update projectiles
    for (let i = 0; i < MAX_PROJS; i++) {
      const p = state.projectiles[i];
      const m = this.projMeshes[i];
      if (!p) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      m.position.set(p.x, p.kind === 'wave' ? 0.2 : 0.95, p.z);
      m.scale.set(p.radius * 1.4, p.kind === 'wave' ? 0.65 : 1.0, p.radius * 1.4);
      m.rotation.y += dt * 12;
      m.material = p.owner === 'enemy' ? this.mats.mirror : p.empowered || p.kind === 'wave' ? this.mats.telegraphGold : this.mats.nose;
    }

    // Update particles
    for (const slot of this.particles) {
      if (slot.life <= 0) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.mesh.visible = false;
        continue;
      }
      slot.mesh.position.x += slot.vx * dt;
      slot.mesh.position.y = Math.max(0.08, slot.mesh.position.y + slot.vy * dt);
      slot.mesh.position.z += slot.vz * dt;
      slot.mesh.rotation.x += dt * 7;
      slot.mesh.rotation.y += dt * 9;
      slot.vy -= 14 * dt;
      slot.mesh.scale.setScalar((slot.life / slot.maxLife) * 1.1);
    }

    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera);
    const rInfo = this.renderer.info.render as unknown as { calls: number; drawCalls?: number; triangles: number };
    this.lastDraws = typeof rInfo.drawCalls === 'number' ? rInfo.drawCalls : rInfo.calls;
    this.lastTris = rInfo.triangles;
  }

  setRevealForTest(t01: number, roomKey?: string) {
    if (roomKey !== undefined) this.lastRoomKey = roomKey;
    this.revealTime = t01 * 1.25;
    this.lacquer?.setReveal(t01);
  }

  stats(): RenderStats {
    const backendObj = this.renderer.backend as unknown as { isWebGLBackend?: boolean; constructor?: { name?: string } } | undefined;
    const isGL = Boolean(backendObj?.isWebGLBackend) || Boolean(backendObj?.constructor?.name?.includes('WebGL'));
    return {
      backend: isGL ? 'WebGL2' : 'WebGPU',
      draws: this.lastDraws,
      triangles: this.lastTris,
      materials: this.materialCount,
      compiledAfterStart: this.compiledDuringPlay,
      ready: this.ready,
    };
  }
}
