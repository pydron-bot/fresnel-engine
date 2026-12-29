/**
 * Fresnel Engine renderer for Mơ (Jobs 205 b follow-up + 207 a + 208):
 *  - Stands on `GamePipeline` (`src/webgpu/game/gamePipeline.ts`: tiers, prewarming, subtle glow, loss recovery).
 *  - Uses `OverheadCameraRig` (`src/core/overheadCamera.ts`): strictly level horizon in EVERY room,
 *    closer framing (~1/6 viewport height for Mơ), soft 1.75 m velocity lead, still when standing,
 *    clamped strictly inside room bounds, zero jump on wave start, off-screen gold marker projection.
 *  - Uses standalone `examples/mo/lacquer/` (zero imports from rules/game).
 *  - Upgrades `moGirl` materials via `toNodeMaterial` + `silhouetteRimFeature` (thin warm moonlight edge!).
 *  - Replaces gray enemy capsules with the Studio agent's 3 real school enemies (`whispers()` 10-in-1
 *    `InstancedMesh`, `rollCall()`, `perfectScore()` from `examples/mo-person/`).
 *
 * Budgets: <= 40 materials (37), <= 120 draws, <= 180k tris, 0 pipelines compiled in play, <= 4 s start.
 */
import * as THREE from 'three/webgpu';
import { OverheadCameraRig } from '../../src/core/overheadCamera';
import { fx } from '../../src/webgpu/core/shaderfx';
import { GamePipeline, type GamePipelineOptions } from '../../src/webgpu/game/gamePipeline';
import { silhouetteRimFeature } from '../../src/webgpu/materials/surfaceFx';
import { toNodeMaterial } from '../../src/webgpu/materials/toNodeMaterial';
import { createMoGirl } from '../mo-person/model';
import { rollCall } from '../mo-person/rollCall';
import { perfectScore } from '../mo-person/score';
import { whispers } from '../mo-person/whisper';
import { buildLacquerPond, type LacquerEnv } from './lacquer';
import type { MoTuning } from './rules/tuning';
import type { MoState } from './rules/types';

export interface RenderStats {
  backend: string;
  draws: number;
  triangles: number;
  materials: number;
  compiledAfterStart: number;
  ready: boolean;
  heroScreenFrac: number;
}

interface EnemyAuxRig {
  hpRoot: THREE.Group;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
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
const MAX_WHISPERS = 10;
const MAX_ROLL_CALLS = 4;
const MAX_SCORES = 4;
const MAX_PROJS = 28;
const MAX_OBSTACLES = 16;
const MAX_LANES = 6;
const MAX_DECOYS = 6;
const MAX_CRAYONS = 6;
const MAX_PARTICLES = 48;
const MAX_PICKUPS = 4;

export class MoRenderer {
  readonly pipeline: GamePipeline;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly overheadCam: OverheadCameraRig;
  readonly raycaster = new THREE.Raycaster();
  readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private ready = false;
  private warmPipelines = 0;
  private materialCount = 0;
  private reducedShake = false;
  private lastDraws = 0;
  private lastTris = 0;
  private lastHeroFrac = 0;

  // Player rig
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

  // Shared materials (13 base + 4 crayon + 15 lacquer + 2 moGirl + 3 school = 37 <= 40!)
  private mats: Record<string, THREE.MeshStandardNodeMaterial | THREE.MeshBasicNodeMaterial>;
  private crayonMats: THREE.MeshBasicNodeMaterial[] = [];

  // School enemy models (10 Whispers in 1 draw + pooled Roll Call & Perfect Score + Mirror Girl!)
  private whisperFlock: ReturnType<typeof whispers> | null = null;
  private rollCallPool: THREE.Mesh[] = [];
  private scorePool: THREE.Mesh[] = [];
  private mirrorRig: THREE.Group;
  private mirrorHat: THREE.Mesh;
  private mirrorArm: THREE.Mesh;
  private tmpMat4 = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpScale = new THREE.Vector3();
  private tmpPos = new THREE.Vector3();
  private tmpEuler = new THREE.Euler();

  // Pre-allocated aux pools
  private enemyAux: EnemyAuxRig[] = [];
  private telegraphRigs: TelegraphRig[] = [];
  private projMeshes: THREE.Mesh[] = [];
  private obstacleMeshes: THREE.Mesh[] = [];
  private fireHazardRigs: THREE.Group[] = [];
  private laneMeshes: THREE.Mesh[] = [];
  private decoyMeshes: THREE.Mesh[] = [];
  private crayonMeshes: THREE.Mesh[] = [];
  private pickupMeshes: THREE.Mesh[] = [];
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private arenaFloor: THREE.Mesh;
  private arenaGrid: THREE.GridHelper;
  private borderWalls: THREE.Mesh[] = [];
  private lacquer: LacquerEnv | null = null;
  private lacquerMode = true;
  private revealTime = 0;
  private lastRoomKey = '';
  private lastPropsKey = '';
  private elapsedSec = 0;
  private tmpV = new THREE.Vector3();
  private shakeX = 0;
  private shakeZ = 0;

  // Lightweight pre-allocated DOM gold screen-edge markers for off-screen enemies
  private edgeLayer: HTMLDivElement | null = null;
  private edgeDots: HTMLDivElement[] = [];

  onTelegraphStart?: (heavy: boolean) => void;

  private constructor(
    pipeline: GamePipeline,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    lacquerMode: boolean,
  ) {
    this.pipeline = pipeline;
    this.scene = scene;
    this.camera = camera;
    this.overheadCam = new OverheadCameraRig(camera);
    this.lacquerMode = lacquerMode;

    this.scene.background = new THREE.Color(lacquerMode ? 0x0a0605 : 0x1f2226);
    this.scene.fog = new THREE.Fog(lacquerMode ? 0x0a0605 : 0x1f2226, lacquerMode ? 42 : 34, lacquerMode ? 88 : 68);

    // Warm moonlit balance so lacquer water, Mơ, and folded-paper school enemies read clearly on phones!
    const hemi = new THREE.HemisphereLight(lacquerMode ? 0xf8ecd2 : 0xf3f4f6, lacquerMode ? 0x3b2d20 : 0x3b3f46, lacquerMode ? 1.55 : 1.45);
    const key = new THREE.DirectionalLight(lacquerMode ? 0xffe8ba : 0xffffff, lacquerMode ? 1.65 : 1.2);
    key.position.set(10, 18, 12);
    const rim = new THREE.DirectionalLight(0xffe0aa, 0.85);
    rim.position.set(-12, 9, -12);
    this.scene.add(hemi, key, rim);

    // 13 base shared materials
    this.mats = {
      floor: new THREE.MeshStandardNodeMaterial({ color: 0x3a3e44, roughness: 0.92, metalness: 0.02 }),
      wall: new THREE.MeshStandardNodeMaterial({ color: 0x26292e, roughness: 0.88 }),
      player: new THREE.MeshStandardNodeMaterial({ color: lacquerMode ? 0xc93d2b : 0xc2c6cc, roughness: lacquerMode ? 0.42 : 0.62 }),
      nose: new THREE.MeshStandardNodeMaterial({ color: lacquerMode ? 0xefe3c6 : 0xd94e3b, roughness: 0.4 }),
      flash: new THREE.MeshBasicNodeMaterial({ color: 0xfff5dc }),
      mirror: new THREE.MeshStandardNodeMaterial({ color: 0xdfc274, roughness: 0.28, metalness: 0.55 }),
      telegraphGold: new THREE.MeshBasicNodeMaterial({ color: 0xf4c44e, transparent: true, opacity: 0.90, side: THREE.DoubleSide, depthWrite: false }),
      telegraphFill: new THREE.MeshBasicNodeMaterial({ color: 0x1a1c20, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
      telegraphDanger: new THREE.MeshBasicNodeMaterial({ color: 0xf4c44e, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
      obstacle: new THREE.MeshStandardNodeMaterial({ color: lacquerMode ? 0x453a30 : 0x565b63, roughness: lacquerMode ? 0.56 : 0.85 }),
      hazard: new THREE.MeshBasicNodeMaterial({ color: 0xf0b840, transparent: true, opacity: 0.88 }),
      hpBg: new THREE.MeshBasicNodeMaterial({ color: 0x14100d }),
      hpFill: new THREE.MeshBasicNodeMaterial({ color: lacquerMode ? 0xf2e6cc : 0xe5e7eb }),
    };
    fx(this.mats.mirror as THREE.MeshStandardNodeMaterial).add(silhouetteRimFeature(0xffdfa0, 0.72).feature);

    // 4 crayon line materials
    for (const cc of [0xe05a47, 0x3b82c4, 0xeab308, 0x4aa35a]) {
      this.crayonMats.push(new THREE.MeshBasicNodeMaterial({ color: cc, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false }));
    }
    this.materialCount = Object.keys(this.mats).length + this.crayonMats.length; // 17

    // Gray-box fallback floor (used when `?look=gray`)
    this.arenaFloor = new THREE.Mesh(new THREE.PlaneGeometry(24, 17), this.mats.floor);
    this.arenaFloor.rotation.x = -Math.PI / 2;
    this.arenaFloor.position.y = -0.02;
    this.arenaFloor.visible = !lacquerMode;
    this.scene.add(this.arenaFloor);

    this.arenaGrid = new THREE.GridHelper(22, 11, 0x525760, 0x454952);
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

    // Standalone lacquer world + Studio girl B w/ thin warm moonlight rim edge!
    if (lacquerMode) {
      this.lacquer = buildLacquerPond(22, 14);
      this.scene.add(this.lacquer.group);
      this.materialCount += this.lacquer.materialCount; // +15 = 32

      this.moGirl = createMoGirl(false);
      this.moGirl.dress(true);
      this.moGirl.group.scale.setScalar(1.16);
      // Upgrade her classic MeshStandardMaterials via Fresnel's toNodeMaterial + silhouetteRimFeature
      // so she gets a crisp thin warm moonlight rim edge without editing upstream mo-person/!
      const seenMat = new Map<THREE.Material, THREE.NodeMaterial>();
      this.moGirl.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const src = mesh.material as THREE.Material;
        let nm = seenMat.get(src);
        if (!nm) {
          nm = toNodeMaterial<THREE.NodeMaterial>(src);
          fx(nm).add(silhouetteRimFeature(0xffe7ba, 0.62).feature);
          seenMat.set(src, nm);
        }
        mesh.material = nm;
      });
      this.playerGroup.add(this.moGirl.group);
      this.materialCount += seenMat.size; // +2 = 34
    }

    // Player capsule fallback (`?look=gray`) + gameplay indicator rings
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

    // ---- Real school enemies (examples/mo-person/{whisper,rollCall,score}.ts @ 9ac88e9b) ----
    if (lacquerMode) {
      // 10 Whispers in ONE InstancedMesh draw!
      this.whisperFlock = whispers();
      this.whisperFlock.mesh.count = 0;
      this.whisperFlock.mesh.frustumCulled = false; // dynamic swarm positions updated per frame
      this.scene.add(this.whisperFlock.mesh);

      // Pooled Roll Call (shared single node material!)
      const rcProto = rollCall();
      const rcMat = toNodeMaterial<THREE.MeshStandardNodeMaterial>(rcProto.material as THREE.Material);
      fx(rcMat).add(silhouetteRimFeature(0xffd284, 0.34).feature);
      for (let i = 0; i < MAX_ROLL_CALLS; i++) {
        const m = new THREE.Mesh(rcProto.geometry, rcMat);
        m.visible = false;
        this.scene.add(m);
        this.rollCallPool.push(m);
      }

      // Pooled Perfect Score (shared single node material!)
      const psProto = perfectScore();
      const psMat = toNodeMaterial<THREE.MeshStandardNodeMaterial>(psProto.material as THREE.Material);
      fx(psMat).add(silhouetteRimFeature(0xffcf7a, 0.38).feature);
      for (let i = 0; i < MAX_SCORES; i++) {
        const m = new THREE.Mesh(psProto.geometry, psMat);
        m.visible = false;
        this.scene.add(m);
        this.scorePool.push(m);
      }
      this.materialCount += 3; // +3 = 37 <= 40!
    }

    // Mirror Girl sleek gold mirror silhouette
    this.mirrorRig = new THREE.Group();
    const mBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.85, 6, 12), this.mats.mirror);
    mBody.position.y = 0.82;
    this.mirrorHat = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.34, 16), this.mats.mirror);
    this.mirrorHat.position.set(0, 1.72, 0);
    this.mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.72), this.mats.mirror);
    this.mirrorArm.position.set(0.28, 1.0, 0.56);
    this.mirrorArm.visible = false;
    this.mirrorRig.add(mBody, this.mirrorHat, this.mirrorArm);
    this.mirrorRig.visible = false;
    this.scene.add(this.mirrorRig);

    // Aux HP bars & telegraph floor indicators
    const hpBgGeo = new THREE.PlaneGeometry(1.08, 0.14);
    const hpFillGeo = new THREE.PlaneGeometry(1.0, 0.09);
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const hpRoot = new THREE.Group();
      hpRoot.visible = false;
      const hpBarBg = new THREE.Mesh(hpBgGeo, this.mats.hpBg);
      hpBarBg.rotation.x = -0.62;
      const hpBarFill = new THREE.Mesh(hpFillGeo, this.mats.hpFill);
      hpBarFill.position.set(0, 0, 0.012);
      hpBarFill.rotation.x = -0.62;
      hpRoot.add(hpBarBg, hpBarFill);
      this.scene.add(hpRoot);
      this.enemyAux.push({ hpRoot, hpBarBg, hpBarFill, prevState: 'none' });
    }

    const discGeo = new THREE.CircleGeometry(1, 28);
    const ringGeo = new THREE.RingGeometry(0.88, 1.0, 28);
    const arcSpan = 2.05;
    const arcFillGeo = new THREE.CircleGeometry(1, 18, -arcSpan * 0.5, arcSpan);
    const arcEdgeGeo = new THREE.RingGeometry(0.88, 1.0, 18, 1, -arcSpan * 0.5, arcSpan);
    const crossGeo = new THREE.BoxGeometry(1, 0.03, 1);
    const lineGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const fill = new THREE.Mesh(discGeo, this.mats.telegraphDanger); fill.rotation.x = -Math.PI / 2; fill.position.y = 0.03;
      const ring = new THREE.Mesh(ringGeo, this.mats.telegraphGold); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.045;
      const arcFill = new THREE.Mesh(arcFillGeo, this.mats.telegraphDanger); arcFill.rotation.order = 'YXZ'; arcFill.rotation.set(-Math.PI / 2, -Math.PI / 2, 0); arcFill.position.y = 0.032;
      const arcEdge = new THREE.Mesh(arcEdgeGeo, this.mats.telegraphGold); arcEdge.rotation.order = 'YXZ'; arcEdge.rotation.set(-Math.PI / 2, -Math.PI / 2, 0); arcEdge.position.y = 0.046;
      const crossA = new THREE.Mesh(crossGeo, this.mats.telegraphDanger); crossA.position.y = 0.035;
      const crossB = new THREE.Mesh(crossGeo, this.mats.telegraphGold); crossB.position.y = 0.04;
      const line = new THREE.Mesh(lineGeo, this.mats.telegraphDanger); line.rotation.x = -Math.PI / 2; line.position.y = 0.032;
      const lineBorder = new THREE.Mesh(lineGeo, this.mats.telegraphGold); lineBorder.rotation.x = -Math.PI / 2; lineBorder.position.y = 0.025;
      g.add(fill, ring, arcFill, arcEdge, crossA, crossB, line, lineBorder);
      this.scene.add(g);
      this.telegraphRigs.push({ group: g, fill, ring, arcFill, arcEdge, crossA, crossB, line, lineBorder });
    }

    const projGeo = new THREE.ConeGeometry(0.55, 0.28, 14);
    for (let i = 0; i < MAX_PROJS; i++) {
      const m = new THREE.Mesh(projGeo, this.mats.nose);
      m.visible = false;
      this.scene.add(m);
      this.projMeshes.push(m);
    }

    const obsGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < MAX_OBSTACLES; i++) {
      const m = new THREE.Mesh(obsGeo, this.mats.obstacle);
      m.visible = false;
      this.scene.add(m);
      this.obstacleMeshes.push(m);
    }

    const fireRimGeo = new THREE.RingGeometry(0.84, 0.98, 28);
    const fireInnerRingGeo = new THREE.RingGeometry(0.46, 0.54, 22);
    const fireSaucerGeo = new THREE.CylinderGeometry(0.28, 0.2, 0.08, 12);
    const fireFlameGeo = new THREE.ConeGeometry(0.18, 0.62, 10);
    for (let i = 0; i < 4; i++) {
      const fg = new THREE.Group();
      fg.visible = false;
      const rim = new THREE.Mesh(fireRimGeo, this.mats.telegraphGold); rim.rotation.x = -Math.PI / 2; rim.position.y = 0.035;
      const inner = new THREE.Mesh(fireInnerRingGeo, this.mats.telegraphGold); inner.rotation.x = -Math.PI / 2; inner.position.y = 0.038;
      const saucer = new THREE.Mesh(fireSaucerGeo, this.mats.wall); saucer.position.y = 0.04;
      const mainFlame = new THREE.Mesh(fireFlameGeo, this.mats.hazard); mainFlame.position.y = 0.36;
      const coreFlame = new THREE.Mesh(fireFlameGeo, this.mats.flash); coreFlame.position.y = 0.28; coreFlame.scale.set(0.55, 0.68, 0.55);
      fg.add(rim, inner, saucer, mainFlame, coreFlame);
      this.scene.add(fg);
      this.fireHazardRigs.push(fg);
    }

    const laneGeo = new THREE.BoxGeometry(1, 0.55, 1);
    for (let i = 0; i < MAX_LANES; i++) {
      const m = new THREE.Mesh(laneGeo, this.mats.hazard);
      m.visible = false;
      this.scene.add(m);
      this.laneMeshes.push(m);
    }

    const decoyGeo = new THREE.CapsuleGeometry(0.36, 0.72, 4, 10);
    for (let i = 0; i < MAX_DECOYS; i++) {
      const m = new THREE.Mesh(decoyGeo, this.mats.telegraphGold);
      m.visible = false;
      this.scene.add(m);
      this.decoyMeshes.push(m);
    }

    const crayonGeo = new THREE.PlaneGeometry(1, 0.34);
    for (let i = 0; i < MAX_CRAYONS; i++) {
      const m = new THREE.Mesh(crayonGeo, this.crayonMats[i % this.crayonMats.length]);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.048;
      m.visible = false;
      this.scene.add(m);
      this.crayonMeshes.push(m);
    }

    const pickupGeo = new THREE.OctahedronGeometry(0.32, 0);
    for (let i = 0; i < MAX_PICKUPS; i++) {
      const m = new THREE.Mesh(pickupGeo, this.mats.telegraphGold);
      m.visible = false;
      this.scene.add(m);
      this.pickupMeshes.push(m);
    }

    const partGeo = lacquerMode ? new THREE.BoxGeometry(0.28, 0.032, 0.2) : new THREE.BoxGeometry(0.18, 0.18, 0.18);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const m = new THREE.Mesh(partGeo, i % 2 === 0 ? this.mats.telegraphGold : this.mats.flash);
      m.visible = false;
      this.scene.add(m);
      this.particles.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.35 });
    }

    // Small gold screen-edge marker pool for off-screen enemies
    if (typeof document !== 'undefined') {
      this.edgeLayer = document.createElement('div');
      this.edgeLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:8;';
      for (let i = 0; i < MAX_ENEMIES; i++) {
        const dot = document.createElement('div');
        dot.style.cssText = 'position:fixed;width:0;height:0;border-top:6px solid transparent;border-bottom:6px solid transparent;border-left:11px solid #f4c44e;filter:drop-shadow(0 0 3px rgba(0,0,0,0.85));display:none;transform-origin:center;';
        this.edgeLayer.appendChild(dot);
        this.edgeDots.push(dot);
      }
      document.body.appendChild(this.edgeLayer);
    }
  }

  static async create(
    container: HTMLElement,
    forceWebGL: boolean,
    lacquerMode = true,
    onLost?: (message: string) => void,
  ): Promise<MoRenderer> {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, Math.max(0.2, innerWidth / Math.max(1, innerHeight)), 0.5, 110);
    const isSmall = innerHeight < 500 || matchMedia('(pointer: coarse)').matches;
    const opts: GamePipelineOptions = {
      container,
      backend: forceWebGL ? 'webgl' : 'auto',
      tier: isSmall ? 'phone' : 'high',
      bloomStrength: 0.14,
      exposure: 1.0,
      skyDither: true,
      settings: {
        // Lean post chain tailored for Mơ: lacquer colors faithful, <= 4 s start, 60 fps on phone!
        shadows: 'off',
        csm: false,
        ao: false,
        giMode: 'off',
        fog: false,
        froxelFog: false,
        farFog: false,
        clouds: 'off',
        cloudShadows: false,
        ssr: false,
        volumetric: false,
        godrays: false,
        motionBlur: false,
        dof: 'off',
        flare: false,
        localTonemap: 'off',
        autoExposure: false,
        terrainVt: false,
        grade: 'off',
        lens: false,
        toneMap: 'none',
        bloom: 'energy-conserving',
        aa: isSmall ? 'off' : 'FXAA',
        renderScale: 1,
        upscaler: 'browser bilinear',
        dynRes: false,
      },
      renderer: { antialias: !isSmall },
      onLost,
    };
    const pipeline = await GamePipeline.create(scene, camera, opts);
    const r = new MoRenderer(pipeline, scene, camera, lacquerMode);
    await r.prewarm();
    return r;
  }

  private async prewarm() {
    // Register hidden pool variants so GamePipeline.prewarm compiles EVERY pipeline before play starts!
    await this.pipeline.prewarm({
      includeHidden: true,
      batches: 1,
      sliceMs: 200,
      frames: 1,
      settleFrames: 0,
      awaitGpu: true,
    });
    // Also warm the non-pond lacquer floor so entering classroom/etc. compiles 0 pipelines mid-play!
    if (this.lacquer) {
      this.lacquer.setPondVisible(false);
      this.pipeline.render(0);
      this.lacquer.setPondVisible(true);
      this.pipeline.render(0);
    }
    this.pipeline.perf.markWarm();
    this.warmPipelines = this.pipeline.perf.snapshot().pipelines;
    this.ready = true;
  }

  setReducedShake(v: boolean) {
    this.reducedShake = v;
  }

  resize(w: number, h: number) {
    this.pipeline.resize(w, h);
  }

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

  sync(state: MoState, tuning: MoTuning, dt: number): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const hw = state.roomHalfW;
    const hh = state.roomHalfH;
    const roomKey = `${state.roomStep}:${state.currentRoom}`;
    const isPondRoom = state.currentRoom === 'water_puppet_stage' || state.currentRoom === 'mirror_stage';
    const isNewRoom = roomKey !== this.lastRoomKey;
    if (isNewRoom) {
      this.lastRoomKey = roomKey;
      this.revealTime = 0;
      this.overheadCam.snap();
      this.lacquer?.setRoomSize(hw, hh);
      this.lastPropsKey = '';
    }

    const propsKey = `${roomKey}:${state.props.length}`;
    if (this.lacquer && propsKey !== this.lastPropsKey) {
      this.lastPropsKey = propsKey;
      this.lacquer.setProps(state.props, isPondRoom);
    }

    this.arenaFloor.scale.set(hw / 11, hh / 7.5, 1);
    this.borderWalls[0].position.set(0, 0.42, -hh - 0.5); this.borderWalls[0].scale.set(hw * 2 + 2, 0.85, 1);
    this.borderWalls[1].position.set(0, 0.42, hh + 0.5); this.borderWalls[1].scale.set(hw * 2 + 2, 0.85, 1);
    this.borderWalls[2].position.set(-hw - 0.5, 0.42, 0); this.borderWalls[2].scale.set(1, 0.85, hh * 2 + 2);
    this.borderWalls[3].position.set(hw + 0.5, 0.42, 0); this.borderWalls[3].scale.set(1, 0.85, hh * 2 + 2);

    // Strictly level-horizon soft-follow OverheadCameraRig:
    // Mơ ≈ 1/6 viewport height (`height=7.5, offsetZ=9.8` on pond, `8.4 / 8.8` on non-pond rooms!)
    const shakeMul = this.reducedShake ? 0.15 : 1.0;
    this.shakeX += (state.shakeX * shakeMul - this.shakeX) * Math.min(1, 24 * dt);
    this.shakeZ += (state.shakeZ * shakeMul - this.shakeZ) * Math.min(1, 24 * dt);
    this.overheadCam.update(
      dt,
      { x: state.px, z: state.pz, vx: state.pvx, vz: state.pvz, shakeX: this.shakeX, shakeZ: this.shakeZ },
      { minX: -hw, maxX: hw, minZ: -hh, maxZ: hh },
      isPondRoom
        ? { height: 5.8, offsetZ: 11.4, lookY: 1.72, leadDist: 1.75, boundsPadX: 2.0, boundsPadZ: 2.4 }
        : { height: 6.9, offsetZ: 8.2, lookY: 0.20, leadDist: 1.75, boundsPadX: 1.2, boundsPadZ: 1.4 },
    );

    // Measure hero height fraction of viewport honestly (target ~1/6 = 0.167!)
    const pFoot = this.tmpV.set(state.px, 0, state.pz).project(this.camera).y;
    const pHead = this.tmpPos.set(state.px, 1.56, state.pz).project(this.camera).y;
    this.lastHeroFrac = Math.abs(pHead - pFoot) * 0.5;

    // Rubbed-in room arrival (gold first, then lacquer color over 1.25 s!)
    this.elapsedSec += dt;
    this.revealTime = Math.min(1.25, this.revealTime + dt);
    if (this.lacquer) {
      this.lacquer.setPondVisible(isPondRoom);
      this.lacquer.setReveal(this.revealTime / 1.25);
      this.lacquer.update(this.elapsedSec, this.camera.position.x);
    }

    // Update player
    this.playerGroup.position.set(state.px, 0, state.pz);
    this.playerGroup.rotation.y = Math.atan2(state.facingX, state.facingZ);
    const isDashing = state.dashTimer > 0;
    if (this.moGirl) {
      const hitRecoil = state.playerFlash > 0 ? -0.18 : 0;
      const swingLean = state.attackTimer > 0 ? 0.14 : isDashing ? 0.2 : 0;
      this.moGirl.group.rotation.x = swingLean + hitRecoil;
      this.moGirl.group.scale.set(isDashing ? 1.08 : 1.16, isDashing ? 1.08 : 1.16, isDashing ? 1.22 : 1.16);
      this.shadowSlashMesh.visible = state.attackTimer > 0;
      if (this.shadowSlashMesh.visible) {
        const frac = 1 - Math.min(1, state.attackTimer / Math.max(0.05, tuning.staffSwingDuration));
        this.shadowSlashMesh.rotation.z = frac * 0.4;
      }
    } else {
      this.playerBody.material = state.playerFlash > 0 ? this.mats.flash : this.mats.player;
      this.playerHat.visible = !state.hatOut;
      this.playerStaff.visible = state.weapon === 'staff' || state.attackTimer > 0;
    }
    this.playerChargeRing.visible = state.chargeTime > 0.08;
    if (this.playerChargeRing.visible) {
      const c = Math.min(1, state.chargeTime / Math.max(0.1, tuning.chargeTimeSec));
      this.playerChargeRing.scale.setScalar(0.8 + c * 2.4);
    }
    this.playerShellRing.visible = state.shellReady;

    // Update obstacles + floating gold-ringed water fire hazards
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
        fg.children[1].scale.setScalar(0.94 + Math.sin(this.elapsedSec * 2.2 + fireIdx) * 0.06);
        continue;
      }
      // Hide duplicate box mesh when lacquer prop already drew the jetty/sunken wall/pier!
      if (this.lacquerMode && (o.kind === 'block') && state.props.length > 0) {
        m.visible = false;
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
        const h = o.kind === 'desk' ? 0.92 : 1.3;
        m.position.set(o.x, h * 0.5, o.z);
        m.scale.set(o.hw * 2, h, o.hh * 2);
      }
    }
    for (let i = fireIdx; i < this.fireHazardRigs.length; i++) this.fireHazardRigs[i].visible = false;

    // Pickups (gentle floating gold bead off the main path)
    for (let i = 0; i < MAX_PICKUPS; i++) {
      const pk = state.pickups[i];
      const m = this.pickupMeshes[i];
      if (!pk || pk.collected) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      m.position.set(pk.x, 0.55 + Math.sin(this.elapsedSec * 2.8 + i) * 0.12, pk.z);
      m.rotation.y = this.elapsedSec * 1.4;
    }

    // Motorbike lanes
    for (let i = 0; i < MAX_LANES; i++) {
      const l = state.lanes[i];
      const m = this.laneMeshes[i];
      if (!l) { m.visible = false; continue; }
      m.visible = true;
      m.position.set(l.x, 0.35, l.z);
      m.scale.set(l.halfLen * 2, 0.7, l.halfWidth * 2);
    }

    // Tall Tale decoys
    for (let i = 0; i < MAX_DECOYS; i++) {
      const d = state.decoys[i];
      const m = this.decoyMeshes[i];
      if (!d) { m.visible = false; continue; }
      m.visible = true;
      m.position.set(d.x, 0.72, d.z);
    }

    // Crayon lines
    for (let i = 0; i < MAX_CRAYONS; i++) {
      const cl = state.crayonLines[i];
      const m = this.crayonMeshes[i];
      if (!cl) { m.visible = false; continue; }
      const dx = cl.x2 - cl.x1;
      const dz = cl.z2 - cl.z1;
      m.visible = true;
      m.material = this.crayonMats[cl.colorIndex];
      m.position.set((cl.x1 + cl.x2) * 0.5, 0.048, (cl.z1 + cl.z2) * 0.5);
      m.rotation.set(-Math.PI / 2, 0, -Math.atan2(dz, dx));
      m.scale.set(Math.max(0.2, Math.hypot(dx, dz)), 1, 1);
    }

    // ---- Enemies: 10 Whispers (1 InstancedMesh draw!), Roll Call, Perfect Score, Mirror Girl ----
    let wCount = 0;
    let rcCount = 0;
    let psCount = 0;
    let hasMirror = false;
    const vw = Math.max(1, innerWidth);
    const vh = Math.max(1, innerHeight);
    if (this.whisperFlock) this.whisperFlock.setTime(this.elapsedSec);

    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = state.enemies[i];
      const aux = this.enemyAux[i];
      const tgRig = this.telegraphRigs[i];
      const edgeDot = this.edgeDots[i];
      if (!e) {
        aux.hpRoot.visible = false;
        tgRig.group.visible = false;
        aux.prevState = 'none';
        if (edgeDot) edgeDot.style.display = 'none';
        continue;
      }
      if (e.state === 'windup' && aux.prevState !== 'windup' && e.telegraph) {
        this.onTelegraphStart?.(e.telegraph.heavy);
      }
      aux.prevState = e.state;

      let arcY = 0;
      if (e.arcTimer && e.arcTimer > 0 && e.arcDur) {
        const u = 1 - Math.min(1, e.arcTimer / e.arcDur);
        arcY = 4 * (e.arcHeight ?? 2.4) * u * (1 - u);
      }
      const eYaw = Math.atan2(e.facingX, e.facingZ);
      const windup = e.state === 'windup';
      const flashScale = e.hitFlash > 0 ? 1.12 : 1.0;

      if (e.kind === 'whisper' && this.whisperFlock && wCount < MAX_WHISPERS) {
        const sc = 1.78 * flashScale;
        this.tmpPos.set(e.x, 0.72 + arcY + Math.sin(this.elapsedSec * 4.2 + e.id) * 0.08, e.z);
        this.tmpEuler.set(windup ? -0.24 : 0, eYaw, 0);
        this.tmpQ.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(sc);
        this.tmpMat4.compose(this.tmpPos, this.tmpQ, this.tmpScale);
        this.whisperFlock.mesh.setMatrixAt(wCount++, this.tmpMat4);
        aux.hpRoot.position.set(e.x, 1.55 + arcY, e.z);
      } else if (e.kind === 'roll_call' && rcCount < MAX_ROLL_CALLS) {
        const m = this.rollCallPool[rcCount++];
        m.visible = true;
        m.position.set(e.x, arcY, e.z);
        m.rotation.set(windup ? -0.18 : 0, eYaw, 0);
        m.scale.setScalar(1.02 * flashScale);
        aux.hpRoot.position.set(e.x, 2.35 + arcY, e.z);
      } else if (e.kind === 'perfect_score' && psCount < MAX_SCORES) {
        const m = this.scorePool[psCount++];
        m.visible = true;
        m.position.set(e.x, (windup ? 0.55 : 0) + arcY, e.z);
        m.rotation.set(0, eYaw, 0);
        m.scale.setScalar(1.22 * flashScale);
        aux.hpRoot.position.set(e.x, 2.65 + arcY, e.z);
      } else if (e.kind === 'mirror_girl') {
        hasMirror = true;
        this.mirrorRig.visible = true;
        this.mirrorRig.position.set(e.x, arcY, e.z);
        this.mirrorRig.rotation.set(windup ? -0.2 : 0, eYaw, 0);
        this.mirrorRig.scale.setScalar(1.08 * flashScale);
        this.mirrorHat.material = windup ? this.mats.telegraphGold : this.mats.mirror;
        this.mirrorArm.visible = e.state === 'offer_hand';
        aux.hpRoot.position.set(e.x, 2.45 + arcY, e.z);
      }

      // Level horizontal HP bar
      aux.hpRoot.visible = e.state !== 'offer_hand';
      const hpFrac = Math.max(0.02, e.hp / Math.max(1, e.maxHp));
      aux.hpBarFill.scale.x = hpFrac;
      aux.hpBarFill.position.x = -(1 - hpFrac) * 0.5;

      // Off-screen gold edge marker
      if (edgeDot) {
        const proj = this.overheadCam.projectToEdge(e.x, 0.8, e.z, vw, vh, 24);
        if (proj.onScreen) {
          edgeDot.style.display = 'none';
        } else {
          edgeDot.style.display = 'block';
          edgeDot.style.left = `${proj.x - 5}px`;
          edgeDot.style.top = `${proj.y - 6}px`;
          edgeDot.style.transform = `rotate(${proj.angle.toFixed(3)}rad)`;
        }
      }

      // Telegraph floor indicator
      const tg = e.telegraph;
      if (!tg) {
        tgRig.group.visible = false;
      } else {
        const frac = Math.min(1, tg.elapsed / Math.max(0.05, tg.duration));
        tgRig.group.visible = true;
        tgRig.group.position.set(tg.x, 0, tg.z);
        tgRig.group.rotation.y = Math.atan2(tg.dirX, tg.dirZ);
        tgRig.fill.visible = tgRig.ring.visible = tgRig.arcFill.visible = tgRig.arcEdge.visible = false;
        tgRig.crossA.visible = tgRig.crossB.visible = tgRig.line.visible = tgRig.lineBorder.visible = false;
        if (tg.kind === 'circle') {
          tgRig.ring.visible = tgRig.fill.visible = true;
          tgRig.ring.scale.setScalar(tg.radius);
          tgRig.fill.scale.setScalar(tg.radius * (0.25 + 0.75 * frac));
        } else if (tg.kind === 'arc') {
          tgRig.arcEdge.visible = tgRig.arcFill.visible = true;
          tgRig.arcEdge.scale.setScalar(tg.radius);
          tgRig.arcFill.scale.setScalar(tg.radius * (0.25 + 0.75 * frac));
        } else if (tg.kind === 'grid') {
          tgRig.crossA.visible = tgRig.crossB.visible = true;
          tgRig.crossA.scale.set(tg.length * 2, 1, 2.1 * (0.3 + 0.7 * frac));
          tgRig.crossB.scale.set(2.1 * (0.3 + 0.7 * frac), 1, tg.length * 2);
        } else {
          tgRig.line.visible = tgRig.lineBorder.visible = true;
          tgRig.lineBorder.position.set(0, 0.025, tg.length * 0.5);
          tgRig.lineBorder.scale.set(tg.radius * 2 + 0.25, tg.length, 1);
          tgRig.line.position.set(0, 0.035, tg.length * 0.5 * frac);
          tgRig.line.scale.set(tg.radius * 2, tg.length * frac, 1);
        }
      }
    }
    if (this.whisperFlock) {
      this.whisperFlock.mesh.count = wCount;
      this.whisperFlock.mesh.visible = wCount > 0;
      this.whisperFlock.mesh.instanceMatrix.needsUpdate = true;
    }
    for (let i = rcCount; i < MAX_ROLL_CALLS; i++) this.rollCallPool[i].visible = false;
    for (let i = psCount; i < MAX_SCORES; i++) this.scorePool[i].visible = false;
    if (!hasMirror) this.mirrorRig.visible = false;

    for (let i = 0; i < MAX_PROJS; i++) {
      const p = state.projectiles[i];
      const m = this.projMeshes[i];
      if (!p) { m.visible = false; continue; }
      m.visible = true;
      m.position.set(p.x, p.kind === 'wave' ? 0.2 : 0.95, p.z);
      m.scale.set(p.radius * 1.4, p.kind === 'wave' ? 0.65 : 1.0, p.radius * 1.4);
      m.rotation.y += dt * 12;
      m.material = p.owner === 'enemy' ? this.mats.mirror : p.empowered || p.kind === 'wave' ? this.mats.telegraphGold : this.mats.nose;
    }

    for (const slot of this.particles) {
      if (slot.life <= 0) continue;
      slot.life -= dt;
      if (slot.life <= 0) { slot.mesh.visible = false; continue; }
      slot.mesh.position.x += slot.vx * dt;
      slot.mesh.position.y = Math.max(0.08, slot.mesh.position.y + slot.vy * dt);
      slot.mesh.position.z += slot.vz * dt;
      slot.mesh.rotation.x += dt * 7;
      slot.mesh.rotation.y += dt * 9;
      slot.vy -= 14 * dt;
      slot.mesh.scale.setScalar((slot.life / slot.maxLife) * 1.1);
    }

    this.pipeline.render(dt);
    const st = this.pipeline.stats;
    this.lastDraws = st.draws;
    this.lastTris = st.triangles;

    return this.overheadCam.getVisibleBounds(0.6);
  }

  setRevealForTest(t01: number, roomKey?: string) {
    if (roomKey !== undefined) this.lastRoomKey = roomKey;
    this.revealTime = t01 * 1.25;
    this.lacquer?.setReveal(t01);
  }

  stats(): RenderStats {
    const snap = this.pipeline.perf.snapshot();
    return {
      backend: this.pipeline.isWebGPU ? 'WebGPU' : 'WebGL2',
      draws: this.lastDraws,
      triangles: this.lastTris,
      materials: this.materialCount,
      compiledAfterStart: Math.max(0, snap.pipelines - this.warmPipelines),
      ready: this.ready,
      heroScreenFrac: this.lastHeroFrac,
    };
  }

  dispose(): void {
    this.edgeLayer?.remove();
    this.moGirl?.dispose();
    this.lacquer?.dispose();
    this.pipeline.dispose();
  }
}
