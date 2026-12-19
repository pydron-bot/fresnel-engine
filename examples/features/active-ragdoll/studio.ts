/**
 * DMS Studio (`examples/features/active-ragdoll/studio.ts`): focused modes for developing DMS behaviors, next to
 * the lab's sandbox. Each mode clears the arena and puts the DMS character on an empty stage, close up:
 *
 *  - **Character view** — just the character. Trigger a preset (auto-repeat, slow motion), watch joint markers
 *    coloured by torque load or target error, and tune the settings of whichever behaviors are running right there
 *    (the list follows what's active).
 *  - **Pose studio** — pose the held character joint by joint (pitch / yaw / roll, mirror, rest), or snapshot a
 *    moment from Character view, and keep named poses in a library (saved in the browser, JSON export).
 *  - **Recipe builder** — build a reaction as data: a timeline of poses with tone, blend, "until grounded /
 *    settled …" and an optional push, played live on the balancing character (`dms.send('playRecipe', …)`), saved
 *    and exported as JSON or code. No supervisor code to write for a new flinch or stagger.
 *  - **A/B compare** — two characters side by side run the same preset at the same time: A with pinned settings,
 *    B with the current ones (the Tuner edits B). Everything else is identical and deterministic, so any difference
 *    is the settings.
 */
import * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  applyDmsPreset,
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  ArticulatedHumanoid,
  bakeWalkReferenceCycle,
  BUILTIN_DMS_POSES,
  BUILTIN_DMS_RECIPES,
  captureDmsPose,
  createDefaultWalkPolicy,
  DEFAULT_WALK_REF,
  DMS_JOINT_NAMES,
  DMS_PRESETS,
  DMS_RECIPE_REGION_MASK,
  DmsSupervisor,
  DmsWalkPolicyController,
  driveDmsPose,
  FixedStepClock,
  formatDmsEvent,
  mirrorDmsPose,
  motorError,
  validateDmsRecipe,
  type ArticulatedEnvironment,
  type ArticulatedJointSpec,
  type DmsBodyName,
  type DmsJointName,
  type DmsPhaseUntil,
  type DmsPose,
  type DmsPresetId,
  type DmsRecipe,
  type DmsRecipePhase,
  type DmsRecipeRegion,
} from '../../../src/kits/characters/index';
import type { HumanoidRig } from '../../../src/assets/humanoid/rig';
import { parseBvhClip, type BvhClip, type BvhJointError } from '../../../src/physics/bvhRetarget';
import { claimBottomSheet, isCompactLab, onBottomSheetClaimed, type Lab } from '../shell';

export type StudioMode = 'sandbox' | 'character' | 'pose' | 'recipe' | 'compare';

const MODE_LABELS: Record<StudioMode, string> = {
  sandbox: 'Sandbox',
  character: 'Character view',
  pose: 'Pose studio',
  recipe: 'Recipe builder',
  compare: 'A/B compare',
};

interface Visual {
  readonly root: THREE.Object3D;
  readonly rig: HumanoidRig;
}

export interface StudioOptions {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly lab: Lab;
  readonly labBar: HTMLElement | null;
  /** The lab's DMS character (B in A/B compare; the one the Tuner edits). */
  readonly rig: ArticulatedHumanoid;
  readonly dms: DmsSupervisor;
  readonly visual: Visual;
  /** A second visual (A in A/B compare), created before prewarm. */
  readonly visualA: Visual;
  /** Scene objects that stay visible on the stage (ground, grid …); lights always stay. */
  readonly keep: readonly THREE.Object3D[];
  /** Called when a studio mode starts (the sandbox should stop driving the DMS character). */
  onEnter(): void;
  /** Called when going back to the sandbox. */
  onExit(): void;
}

const FLAT: ArticulatedEnvironment = { heightAt: () => 0 };
const STORE_KEY = 'fresnel.dms.library.v1';
const B = ARTICULATED_BODY;
const JOINTS = DMS_JOINT_NAMES;

import athleticStandUrl from '../../../docs/dms/references/athletic-stand.bvh?url';
import cmu02WalkUrl from '../../../docs/dms/references/cmu/cmu-02_01-walk.bvh?url';
import cmu02Walk2Url from '../../../docs/dms/references/cmu/cmu-02_02-walk.bvh?url';
import cmu02RunUrl from '../../../docs/dms/references/cmu/cmu-02_03-run.bvh?url';
import cmu02JumpBalanceUrl from '../../../docs/dms/references/cmu/cmu-02_04-jump-balance.bvh?url';
import cmu07WalkUrl from '../../../docs/dms/references/cmu/cmu-07_01-walk.bvh?url';
import cmu08WalkUrl from '../../../docs/dms/references/cmu/cmu-08_01-walk.bvh?url';
import cmu09RunUrl from '../../../docs/dms/references/cmu/cmu-09_01-run.bvh?url';
import cmu11KickUrl from '../../../docs/dms/references/cmu/cmu-11_01-kick.bvh?url';
import cmu16JumpUrl from '../../../docs/dms/references/cmu/cmu-16_01-jump.bvh?url';
import cmu16WalkUrl from '../../../docs/dms/references/cmu/cmu-16_15-walk.bvh?url';
import cmu35WalkUrl from '../../../docs/dms/references/cmu/cmu-35_01-walk.bvh?url';
import cmu49BalanceUrl from '../../../docs/dms/references/cmu/cmu-49_04-balance.bvh?url';
import cmu76PunchUrl from '../../../docs/dms/references/cmu/cmu-76_01-punch.bvh?url';
import cmu127RunUrl from '../../../docs/dms/references/cmu/cmu-127_03-run.bvh?url';

/** Bundled reference BVH clips (one-tap load on desktop & iPhone without manual file download). */
const BUNDLED_BVH_CLIPS: readonly { id: string; label: string; url: string }[] = [
  { id: 'cmu-02_01-walk.bvh', label: 'CMU 02_01 — Walk', url: cmu02WalkUrl },
  { id: 'cmu-02_02-walk.bvh', label: 'CMU 02_02 — Walk (alt)', url: cmu02Walk2Url },
  { id: 'cmu-07_01-walk.bvh', label: 'CMU 07_01 — Walk (steady)', url: cmu07WalkUrl },
  { id: 'cmu-08_01-walk.bvh', label: 'CMU 08_01 — Walk (subject 08)', url: cmu08WalkUrl },
  { id: 'cmu-16_15-walk.bvh', label: 'CMU 16_15 — Walk (long)', url: cmu16WalkUrl },
  { id: 'cmu-35_01-walk.bvh', label: 'CMU 35_01 — Walk (subject 35)', url: cmu35WalkUrl },
  { id: 'cmu-02_03-run.bvh', label: 'CMU 02_03 — Run', url: cmu02RunUrl },
  { id: 'cmu-09_01-run.bvh', label: 'CMU 09_01 — Run (fast)', url: cmu09RunUrl },
  { id: 'cmu-127_03-run.bvh', label: 'CMU 127_03 — Run (subject 127)', url: cmu127RunUrl },
  { id: 'cmu-02_04-jump-balance.bvh', label: 'CMU 02_04 — Jump / balance', url: cmu02JumpBalanceUrl },
  { id: 'cmu-16_01-jump.bvh', label: 'CMU 16_01 — Jump', url: cmu16JumpUrl },
  { id: 'cmu-49_04-balance.bvh', label: 'CMU 49_04 — Balance', url: cmu49BalanceUrl },
  { id: 'cmu-11_01-kick.bvh', label: 'CMU 11_01 — Soccer kick', url: cmu11KickUrl },
  { id: 'cmu-76_01-punch.bvh', label: 'CMU 76_01 — Walk back & punch', url: cmu76PunchUrl },
  { id: 'athletic-stand.bvh', label: 'Synthetic — Athletic stand', url: athleticStandUrl },
];

/** Which tunable groups belong to a running behavior (for the live settings list). */
function groupsFor(behavior: string): string[] {
  const map: Record<string, string[]> = {
    balance: ['balance', 'sense'],
    shot: ['shot', 'bullets'],
    catchFall: ['catchFall'],
    smartFall: ['smartFall', 'catchFall'],
    bodyRollUp: ['rollUp'],
    bodyRelax: ['relax'],
    getUp: ['getUp', 'supervisor'],
    electrocute: ['electrocute'],
    onFire: ['onFire'],
    writhe: ['writhe'],
    teeter: ['teeter'],
    balancerCollisionsReaction: ['collision'],
    armsWindmillAdaptive: ['windmill'],
    pointArm: ['arms'],
    pointGun: ['arms', 'pointGun'],
    headLook: ['headLook'],
    lean: ['lean'],
    hipsLean: ['lean'],
    forceLean: ['lean'],
    grab: ['grab'],
    carried: ['carried'],
    fallOverWall: ['fallOverWall', 'fallOverWallConfig'],
    underwater: ['underwater'],
    anticipate: ['anticipation'],
  };
  return map[behavior] ?? [];
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function injectStyles(): void {
  if (document.getElementById('dms-studio-css')) return;
  const st = document.createElement('style');
  st.id = 'dms-studio-css';
  st.textContent = `
    .studio-panel .st-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 14px 6px; }
    .studio-panel .st-head h1 { font-size: 15px; color: #7fd8ff; }
    .studio-panel .st-head button { background: none; border: none; color: #93a6bd; font-size: 15px; cursor: pointer; padding: 2px 6px; }
    .studio-panel.mini .lab-body { display: none; }
    .studio-panel.mini { height: auto !important; bottom: auto !important; }
    @media (max-width: 720px) { .studio-panel.mini { top: auto !important; bottom: max(6px, env(safe-area-inset-bottom, 6px)) !important; } }
    .st-live { font: 11px/1.45 ui-monospace, monospace; color: #a5c4e4; background: rgba(0,0,0,0.35); border-radius: 7px;
      padding: 6px 8px; margin: 6px 0; white-space: pre-wrap; }
    .st-row { display: flex; gap: 6px; align-items: center; margin: 6px 0; flex-wrap: wrap; }
    .st-row > select, .st-row > input[type=text] { flex: 1; min-width: 0; background: #14202f; color: #eef4fc;
      border: 1px solid rgba(255,255,255,0.18); border-radius: 8px; padding: 5px 8px; font: inherit; font-size: 12.5px; }
    .st-row label { display: flex; align-items: center; gap: 5px; color: #d4e0ee; }
    .st-phase { border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 6px 8px; margin: 6px 0; }
    .st-phase.now { border-color: #79beff; background: rgba(38,116,216,0.15); }
    .st-phase .st-row { margin: 3px 0; }
    .st-phase input[type=number] { width: 58px; background: #14202f; color: #eef4fc; border: 1px solid rgba(255,255,255,0.18);
      border-radius: 6px; padding: 3px 5px; font: inherit; font-size: 12px; }
    .st-phase select { background: #14202f; color: #eef4fc; border: 1px solid rgba(255,255,255,0.18); border-radius: 6px;
      padding: 3px 5px; font: inherit; font-size: 12px; }
    .st-row button, .st-row .st-btn { background: #1b2a3e; color: #eef4fc; border: 1px solid rgba(255,255,255,0.18); border-radius: 8px;
      padding: 5px 10px; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
    .st-row button.on, .st-row .st-btn.on { background: #2674d8; border-color: #79beff; }
    .st-row input[type=number] { width: 70px; background: #14202f; color: #eef4fc; border: 1px solid rgba(255,255,255,0.18);
      border-radius: 6px; padding: 4px 6px; font: inherit; font-size: 12px; }
    .st-row input[type=range] { flex: 1; accent-color: #2674d8; }
    .st-small { font-size: 11px; color: #93a6bd; }
    .st-warn { font-size: 11.5px; color: #fca5a5; }
    .st-diff { font: 11px/1.5 ui-monospace, monospace; color: #cfe0f4; }
    .st-tag { position: fixed; z-index: 12; transform: translate(-50%, -100%); pointer-events: none; font: 700 13px system-ui, sans-serif;
      padding: 2px 9px; border-radius: 999px; background: rgba(10,15,24,0.85); border: 1px solid rgba(255,255,255,0.2); color: #eef4fc; }
    .st-tag.a { border-color: #f6c478; color: #f6c478; } .st-tag.b { border-color: #79beff; color: #9bd7ff; }
  `;
  document.head.appendChild(st);
}

interface Library {
  poses: DmsPose[];
  recipes: DmsRecipe[];
}

function loadLibrary(): Library {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Partial<Library>;
    return { poses: Array.isArray(raw.poses) ? raw.poses : [], recipes: Array.isArray(raw.recipes) ? raw.recipes : [] };
  } catch {
    return { poses: [], recipes: [] };
  }
}

export class DmsStudio {
  mode: StudioMode = 'sandbox';
  private readonly o: StudioOptions;
  private readonly modeSelect: HTMLSelectElement;
  private readonly panel: HTMLElement;
  private readonly title: HTMLHeadingElement;
  private readonly body: HTMLDivElement;
  private readonly hidden: THREE.Object3D[] = [];
  private readonly markers: THREE.InstancedMesh;
  private readonly markerColor = new THREE.Color();
  private readonly m4 = new THREE.Matrix4();
  private readonly v1 = new THREE.Vector3();
  private readonly target = new THREE.Vector3(0, 1, 0);
  private readonly prevTarget = new THREE.Vector3();
  private readonly poseClock = new FixedStepClock();
  private library: Library = loadLibrary();
  private live: HTMLDivElement | null = null;
  private tick = 0;

  // character view
  private preset: DmsPresetId = 'shot';
  private autoRepeat = false;
  private slow = 1;
  private markerMode: 'off' | 'load' | 'error' = 'load';
  private runTime = 0;
  private standingFor = 0;
  private pushFrames = 0;
  private readonly pushImpulse = new THREE.Vector3();
  private liveGroups = '';
  private readonly lastActive = new Map<string, number>();
  private liveSettings: HTMLDivElement | null = null;
  private liveBindings: { inp: HTMLInputElement; nameSpan: HTMLSpanElement; valSpan: HTMLSpanElement; key: string; show: () => void }[] = [];
  private draggingSlider = false;

  // pose studio
  private editPose: Record<DmsJointName, [number, number, number]> = this.restPose();
  private smoothPose: Record<DmsJointName, [number, number, number]> = this.restPose();
  private selJoint: DmsJointName = 'SHOULDER_L';
  private poseTone = 1;
  private poseName = 'my pose';

  // recipe builder
  private recipe: DmsRecipe = JSON.parse(JSON.stringify(BUILTIN_DMS_RECIPES[0])) as DmsRecipe;
  private loopRecipe = false;
  private recipeIdle = 0;
  private recipePhaseShown = -1;
  private phaseBoxes: HTMLElement[] = [];

  // A/B compare
  private readonly rigA = new ArticulatedHumanoid();
  private readonly dmsA = new DmsSupervisor(this.rigA);
  private pinned: Record<string, number> = {};
  private loopCompare = false;
  private collidePair = false;
  private readonly score = { a: { fell: false, stood: -1, maxIcp: 0 }, b: { fell: false, stood: -1, maxIcp: 0 } };
  private pushA = 0;
  private readonly pushImpulseA = new THREE.Vector3();
  private readonly tagA = el('div', 'st-tag a', 'A · pinned');
  private readonly tagB = el('div', 'st-tag b', 'B · current');

  // Reference clip (BVH): drawn as A when `showRef`, compared with B every step.
  private refClip: BvhClip | null = null;
  private refText = '';
  private refName = '';
  private refYawDeg = 0;
  private showRef = true;
  private refLoop = true;
  private refErr: BvhJointError | null = null;
  private readonly refQuats: THREE.Quaternion[] = [];
  private readonly refOrigin = new THREE.Vector3(-0.8, 0, 0);
  private refInfo: HTMLElement | null = null;

  // Neural walk experiment (zero-assist residual MLP vs CMU 02_01 BVH stride cycle).
  private walkActive = false;
  private walkCtrl: DmsWalkPolicyController | null = null;
  private walkClock = new FixedStepClock(1 / 60);
  private walkStartZ = 0;
  private walkStrideDx = 0;
  private walkStrideDz = 0;
  private walkFell = false;
  private walkFellAt = 0;
  private walkMaxDist = 0;
  private walkRefBase = new THREE.Vector3(-0.8, 0, 0);
  private readonly walkRefOrigin = new THREE.Vector3(-0.8, 0, 0);
  private readonly walkUpTmp = new THREE.Vector3();

  constructor(opts: StudioOptions) {
    this.o = opts;
    injectStyles();

    // Mode pill
    this.modeSelect = el('select', 'pill lab-mode-select');
    this.modeSelect.title = 'Lab mode';
    for (const m of Object.keys(MODE_LABELS) as StudioMode[]) {
      const op = el('option', undefined, MODE_LABELS[m]);
      op.value = m;
      this.modeSelect.append(op);
    }
    this.modeSelect.onchange = () => this.setMode(this.modeSelect.value as StudioMode);
    const bar = opts.labBar;
    if (bar) bar.insertBefore(this.modeSelect, bar.querySelector('.lab-stats'));

    // Panel (styled like the lab panel, so phones / landscape get the same sheet / drawer)
    this.panel = el('aside', 'lab-panel studio-panel collapsed');
    const head = el('div', 'st-head');
    this.title = el('h1', undefined, '');
    const mini = el('button', undefined, '▾');
    mini.title = 'Minimise';
    mini.onclick = () => {
      this.panel.classList.toggle('mini');
      mini.textContent = this.panel.classList.contains('mini') ? '▴' : '▾';
    };
    head.append(this.title, mini);
    this.body = el('div', 'lab-body');
    this.panel.append(head, this.body);
    document.body.append(this.panel, this.tagA, this.tagB);
    this.tagA.style.display = this.tagB.style.display = 'none';
    opts.lab.addOverlay(this.panel);
    onBottomSheetClaimed('studio', () => {
      if (this.active && isCompactLab()) {
        this.panel.classList.add('mini');
        mini.textContent = '▴';
      }
    });

    // Joint markers (built now so prewarm compiles them; hidden until a mode shows them)
    this.markers = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.045, 12, 8),
      new THREE.MeshBasicNodeMaterial({ depthTest: false, transparent: true, opacity: 0.9 }),
      JOINTS.length,
    );
    for (let i = 0; i < JOINTS.length; i++) {
      this.markers.setMatrixAt(i, this.m4.identity());
      this.markers.setColorAt(i, this.markerColor.set(0xffffff));
    }
    this.markers.renderOrder = 998;
    this.markers.frustumCulled = false;
    this.markers.visible = false;
    opts.scene.add(this.markers);
    opts.visualA.root.visible = false;
  }

  get active(): boolean {
    return this.mode !== 'sandbox';
  }

  /** The studio drawer (for the lab's screen insets). */
  get element(): HTMLElement {
    return this.panel;
  }

  setMode(mode: StudioMode): void {
    if (mode === this.mode) return;
    const wasActive = this.active;
    this.leaveMode();
    this.mode = mode;
    this.modeSelect.value = mode;
    const q = new URLSearchParams(location.search);
    if (mode === 'sandbox') q.delete('mode');
    else q.set('mode', mode);
    history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}`);
    if (mode === 'sandbox') {
      this.showArena(true);
      this.panel.classList.add('collapsed');
      this.markers.visible = false;
      this.o.visualA.root.visible = false;
      this.o.onExit();
      return;
    }
    if (!wasActive) {
      this.o.onEnter();
      this.showArena(false);
    }
    this.panel.classList.remove('collapsed', 'mini');
    claimBottomSheet('studio');
    this.title.textContent = MODE_LABELS[mode];
    this.o.visual.root.visible = true;
    this.startStage();
    this.buildPanel();
    // Camera: close, a little above and in front
    const d = mode === 'compare' ? 5.2 : 3.4;
    this.target.set(0, 1, 0);
    this.o.controls.target.set(0, 1, 0);
    this.o.camera.position.set(d * 0.45, 1.75, d);
  }

  private leaveMode(): void {
    this.o.rig.bodies[B.PELVIS].kinematic = false;
    this.o.dms.send('stopRecipe');
    this.tagA.style.display = this.tagB.style.display = 'none';
    this.o.visualA.root.visible = false;
    this.pushFrames = 0;
    this.pushA = 0;
  }

  private showArena(show: boolean): void {
    if (show) {
      for (const obj of this.hidden) obj.visible = true;
      this.hidden.length = 0;
      return;
    }
    const keep = new Set<THREE.Object3D>([...this.o.keep, this.markers, this.o.visual.root, this.o.visualA.root]);
    for (const obj of this.o.scene.children) {
      if (keep.has(obj) || (obj as THREE.Light).isLight || !obj.visible) continue;
      obj.visible = false;
      this.hidden.push(obj);
    }
  }

  /** Character(s) standing on the empty stage. */
  private startStage(): void {
    const { rig, dms } = this.o;
    rig.clearAllPins();
    const x = this.mode === 'compare' ? 0.8 : 0;
    rig.resetStanding(x, 0, 0, 0);
    dms.resetCharacterState();
    dms.reset(0);
    this.runTime = 0;
    this.standingFor = 0;
    this.markers.visible = this.mode !== 'compare' && (this.mode === 'pose' || this.markerMode !== 'off');
    if (this.mode === 'compare') {
      this.walkActive = false;
      this.rigA.clearAllPins();
      this.rigA.resetStanding(-0.8, 0, 0, 0);
      this.dmsA.resetCharacterState();
      this.dmsA.reset(0);
      this.o.visualA.root.visible = true;
      this.tagA.textContent = this.refClip && this.showRef ? 'A · reference clip' : 'A · pinned';
      this.tagB.textContent = 'B · current';
      this.tagA.style.display = this.tagB.style.display = '';
    }
    if (this.mode === 'pose') {
      rig.resetStanding(0, 0, 0, 0);
      rig.bodies[B.PELVIS].kinematic = true;
      this.syncSmoothPose();
      this.poseClock.reset();
    }
  }

  // ---------------------------------------------------------------------------------------------- per frame

  fixedUpdate(dt: number): void {
    if (!this.active) return;
    const { rig, dms } = this.o;
    if (this.mode === 'pose') {
      this.poseClock.advance(dt, (h) => {
        rig.bodies[B.PELVIS].kinematic = true;
        // Smooth slider / preset jumps (~60 ms time constant) and use higher damping (0.7) so rapid
        // scrubbing never whips limbs or excites multi-body resonance on the held mannequin.
        const a = 1 - Math.exp(-16 * h);
        for (const jn of JOINTS) {
          const dst = this.editPose[jn];
          const cur = this.smoothPose[jn];
          cur[0] += (dst[0] - cur[0]) * a;
          cur[1] += (dst[1] - cur[1]) * a;
          cur[2] += (dst[2] - cur[2]) * a;
        }
        driveDmsPose(rig, { name: 'edit', joints: this.smoothPose }, this.poseTone, undefined, 0.7);
        rig.step(h, FLAT);
      });
      return;
    }
    const sdt = dt * (this.mode === 'character' ? this.slow : 1);
    if (this.mode === 'compare' && this.walkActive && this.walkCtrl) {
      this.walkClock.advance(sdt, (h) => {
        if (!this.walkCtrl) return;
        if (!this.walkFell) {
          this.walkCtrl.update(rig, h, 0, FLAT.heightAt);
          this.runTime += h;
        }
        rig.step(h, FLAT);
        const pel = rig.bodies[B.PELVIS];
        const ch = rig.bodies[B.CHEST];
        const dist = pel.pos.z - this.walkStartZ;
        if (!this.walkFell) {
          if (dist > this.walkMaxDist) this.walkMaxDist = dist;
          const pelUp = this.walkUpTmp.set(0, 1, 0).applyQuaternion(pel.quat).y;
          const chUp = this.walkUpTmp.set(0, 1, 0).applyQuaternion(ch.quat).y;
          const s = rig.computeSensors();
          if (!Number.isFinite(pel.pos.y) || s.pelvisHeight < 0.58 || pelUp < 0.45 || chUp < 0.35) {
            this.walkFell = true;
            this.walkFellAt = this.runTime;
            for (const m of rig.motors) {
              m.strength = 0.05;
              m.damping = 0.35;
            }
          }
          if (this.refClip) {
            const clipT = DEFAULT_WALK_REF.startSec + (this.runTime % DEFAULT_WALK_REF.duration);
            this.refClip.sampleJointQuats(clipT, this.refQuats, false);
            this.refErr = this.refClip.compare(rig, this.refQuats, this.refErr ?? undefined);
          }
        }
      });
      return;
    }
    if (this.pushFrames > 0) {
      rig.applyImpulseAtBody(B.CHEST, this.pushImpulse);
      this.pushFrames--;
    }
    dms.step(sdt, FLAT);
    this.runTime += sdt;
    const standing = dms.isActive('balance') && dms.balance.state === 'standing';
    this.standingFor = standing ? this.standingFor + sdt : 0;

    if (this.mode === 'character' && this.autoRepeat && ((this.runTime > 2 && this.standingFor > 1.2) || this.runTime > 12)) {
      this.triggerPreset();
    }
    if (this.mode === 'recipe') {
      this.recipeIdle = dms.isActive('recipe') ? 0 : this.recipeIdle + sdt;
      if (this.loopRecipe && this.recipeIdle > 1.2 && this.runTime > 1) this.playRecipe();
    }
    if (this.mode === 'compare') {
      if (this.pushA > 0) {
        this.rigA.applyImpulseAtBody(B.CHEST, this.pushImpulseA);
        this.pushA--;
      }
      this.dmsA.step(sdt, FLAT);
      if (this.refClip) {
        this.refClip.sampleJointQuats(this.runTime, this.refQuats, this.refLoop);
        this.refErr = this.refClip.compare(rig, this.refQuats, this.refErr ?? undefined);
      }
      if (this.collidePair && !(this.refClip && this.showRef)) {
        ArticulatedHumanoid.solvePairCollisions(this.rigA, rig, 0.6);
      }
      this.scoreStep('a', this.dmsA);
      this.scoreStep('b', dms);
      const bothUp = this.dmsA.isActive('balance') && this.dmsA.balance.state === 'standing' && standing;
      if (this.loopCompare && ((this.runTime > 2 && bothUp && this.standingFor > 1.2) || this.runTime > 14)) this.runCompare();
    }
  }

  private scoreStep(side: 'a' | 'b', d: DmsSupervisor): void {
    const s = this.score[side];
    if (d.isActive('catchFall') || d.isActive('smartFall') || d.isActive('bodyRollUp') || d.isActive('bodyRelax')) s.fell = true;
    if (s.fell && s.stood < 0 && d.isActive('balance') && d.balance.state === 'standing') s.stood = this.runTime;
    if (d.isActive('balance')) s.maxIcp = Math.max(s.maxIcp, d.balance.icpOffset);
  }

  /** Pose the visuals, markers, labels and camera target. Call every rendered frame. */
  render(dt: number, follow = true): void {
    if (!this.active) return;
    const { rig, dms, visual, controls, camera } = this.o;
    const alpha = this.mode === 'pose'
      ? this.poseClock.alpha
      : this.mode === 'compare' && this.walkActive
        ? this.walkClock.alpha
        : dms.interpolationAlpha;
    rig.poseHumanoidRig(visual.rig.bones, alpha);
    if (this.mode === 'compare') {
      if (this.walkActive && this.refClip) {
        const dur = DEFAULT_WALK_REF.duration;
        const loopIdx = Math.floor(this.runTime / dur);
        const clipT = DEFAULT_WALK_REF.startSec + (this.runTime - loopIdx * dur);
        this.walkRefOrigin.set(
          this.walkRefBase.x + loopIdx * this.walkStrideDx,
          this.walkRefBase.y,
          this.walkRefBase.z + loopIdx * this.walkStrideDz,
        );
        this.refClip.poseBones(this.o.visualA.rig.bones, clipT, this.walkRefOrigin, false);
      } else if (this.refClip && this.showRef) {
        this.refClip.poseBones(this.o.visualA.rig.bones, this.runTime, this.refOrigin, this.refLoop);
      } else {
        this.rigA.poseHumanoidRig(this.o.visualA.rig.bones, this.dmsA.interpolationAlpha);
      }
    }

    // Camera follows the pelvis (or the pair), smoothly.
    const p = rig.bodies[B.PELVIS].pos;
    if (this.mode === 'compare') {
      if (this.walkActive) {
        this.v1.set(p.x - 0.8, p.y, p.z);
      } else {
        this.v1.copy(p).add(this.rigA.bodies[B.PELVIS].pos).multiplyScalar(0.5);
      }
    } else this.v1.copy(p);
    this.v1.y = Math.max(0.6, this.v1.y + 0.1);
    if (follow) {
      const prev = this.prevTarget.copy(this.target);
      this.target.lerp(this.v1, Math.min(1, dt * 6));
      camera.position.add(prev.subVectors(this.target, prev));
      controls.target.copy(this.target);
    } else {
      this.target.copy(controls.target);
    }

    if (this.markers.visible) this.updateMarkers();
    if (this.mode === 'compare') {
      this.placeTag(this.tagA, this.rigA);
      this.placeTag(this.tagB, rig);
    }
    if (++this.tick % 6 === 0) this.updateLive();
    if (this.mode === 'recipe') this.highlightPhase();
  }

  private placeTag(tag: HTMLElement, rig: ArticulatedHumanoid): void {
    const v = this.v1.copy(rig.bodies[B.HEAD].pos);
    v.y += 0.3;
    v.project(this.o.camera);
    if (v.z > 1) {
      tag.style.display = 'none';
      return;
    }
    tag.style.display = '';
    tag.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    tag.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
  }

  private updateMarkers(): void {
    const rig = this.o.rig;
    for (let i = 0; i < JOINTS.length; i++) {
      const j = rig.joints[i];
      const a = rig.bodies[j.parent];
      this.v1.copy(j.localAnchorA).applyQuaternion(a.quat).add(a.pos);
      let scale = 1;
      if (this.mode === 'pose') {
        const sel = JOINTS[i] === this.selJoint;
        this.markerColor.set(sel ? 0xfacc15 : 0x9bd7ff);
        scale = sel ? 1.6 : 0.8;
      } else if (this.markerMode === 'load') {
        const l = rig.motorLoad[i];
        // green (relaxed) → yellow → red (at or over the torque cap)
        if (l >= 1) this.markerColor.set(0xef4444);
        else this.markerColor.setHSL(0.33 - 0.2 * l, 0.85, 0.55);
        scale = 0.8 + Math.min(1, l) * 0.6;
      } else {
        const e = Math.min(1, motorError(rig, i) / 0.6);
        this.markerColor.setHSL(0.55, 0.9, 0.35 + 0.4 * e);
        scale = 0.8 + e * 0.7;
      }
      this.m4.makeScale(scale, scale, scale).setPosition(this.v1);
      this.markers.setMatrixAt(i, this.m4);
      this.markers.setColorAt(i, this.markerColor);
    }
    this.markers.instanceMatrix.needsUpdate = true;
    if (this.markers.instanceColor) this.markers.instanceColor.needsUpdate = true;
  }

  private updateLive(): void {
    if (!this.live) return;
    const d = this.o.dms;
    const line = (dd: DmsSupervisor) =>
      `${dd.behaviorNames.filter((_, i) => (dd.activeMask & (1 << i)) !== 0).join(' + ')} · balance ${dd.balance.state} · ICP ${dd.balance.icpOffset.toFixed(2)} m`;
    if (this.mode === 'compare') {
      if (this.walkActive && this.walkCtrl) {
        const dist = this.o.rig.bodies[B.PELVIS].pos.z - this.walkStartZ;
        const speed = this.runTime > 0.05 ? dist / this.runTime : 0;
        const status = this.walkFell
          ? `fell at ${this.walkFellAt.toFixed(2)} s (max ${this.walkMaxDist.toFixed(2)} m)`
          : 'walking (0 assist)';
        const rmsDeg = this.refErr ? deg(this.refErr.rms) : deg(this.walkCtrl.lastPoseRms);
        this.live.textContent =
          `A: CMU 02_01 BVH · t ${(this.runTime % DEFAULT_WALK_REF.duration).toFixed(2)} / ${DEFAULT_WALK_REF.duration.toFixed(2)} s (${DEFAULT_WALK_REF.targetSpeed.toFixed(2)} m/s)\n` +
          `B: Neural walk (6 KB MLP) · ${status}\n` +
          `   dist ${dist.toFixed(2)} m · speed ${speed.toFixed(2)} m/s · pose RMS ${rmsDeg}° · assist ${this.o.rig.assistStats.work.toFixed(2)} J`;
        this.updateRefInfo();
        return;
      }
      const s = this.score;
      const res = (x: typeof s.a) => `${x.fell ? `fell${x.stood >= 0 ? `, stood ${x.stood.toFixed(1)}s` : ''}` : 'stayed up'} · max ICP ${x.maxIcp.toFixed(2)}`;
      const aLine = this.refClip && this.showRef
        ? `A: reference clip (${this.refName}, t=${(this.runTime % Math.max(1e-3, this.refClip.duration)).toFixed(2)}s)`
        : `A: ${line(this.dmsA)}\n   ${res(s.a)}`;
      this.live.textContent = `${aLine}\nB: ${line(d)}\n   ${res(s.b)}`;
      this.updateRefInfo();
      return;
    }
    if (this.mode === 'pose') {
      const v = this.editPose[this.selJoint];
      this.live.textContent = `${this.selJoint}: pitch ${deg(v[0])}° yaw ${deg(v[1])}° roll ${deg(v[2])}°`;
      return;
    }
    const rp = d.recipeProgress;
    const events = d.events.last(3).map(formatDmsEvent).join('\n');
    this.live.textContent = `${line(d)}${rp ? `\nrecipe ${rp.name}: phase ${rp.phase + 1}` : ''}\n${events}`;
    if (this.mode === 'character') this.refreshLiveSettings();
  }

  // ---------------------------------------------------------------------------------------------- panel

  private buildPanel(): void {
    const prevScroll = this.body.scrollTop;
    this.body.replaceChildren();
    this.live = el('div', 'st-live');
    this.liveSettings = null;
    this.liveBindings = [];
    this.liveGroups = '';
    if (this.mode === 'character') this.buildCharacter();
    else if (this.mode === 'pose') this.buildPose();
    else if (this.mode === 'recipe') this.buildRecipe();
    else if (this.mode === 'compare') this.buildCompare();
    this.body.scrollTop = prevScroll;
  }

  private presetSelect(onChange: (id: DmsPresetId) => void): HTMLSelectElement {
    const s = el('select');
    for (const p of DMS_PRESETS) {
      if (p.engine !== 'dms') continue;
      const op = el('option', undefined, p.label);
      op.value = p.id;
      s.append(op);
    }
    s.value = this.preset;
    s.onchange = () => {
      this.preset = s.value as DmsPresetId;
      onChange(this.preset);
    };
    return s;
  }

  private button(label: string, fn: () => void, title?: string, primary = false): HTMLButtonElement {
    const b = el('button', primary ? 'on' : undefined, label);
    if (title) b.title = title;
    b.onclick = fn;
    return b;
  }

  private checkbox(label: string, value: boolean, fn: (v: boolean) => void): HTMLLabelElement {
    const l = el('label');
    const c = el('input');
    c.type = 'checkbox';
    c.checked = value;
    c.onchange = () => fn(c.checked);
    l.append(c, label);
    return l;
  }

  private row(...children: (HTMLElement | string)[]): HTMLDivElement {
    const r = el('div', 'st-row');
    r.append(...children);
    return r;
  }

  private section(label: string): HTMLDivElement {
    return el('div', 'ctl-sec', label);
  }

  // -- character view

  private buildCharacter(): void {
    const b = this.body;
    b.append(el('p', 'st-small', 'The DMS character alone, close up. Trigger a preset and change the settings of what is running below — they apply on the next step.'));
    b.append(this.row(this.presetSelect(() => undefined)));
    const btns = el('div', 'btns');
    btns.append(
      this.button('▶ Trigger', () => this.triggerPreset(), 'Run the preset', true),
      this.button('Stand', () => this.startStage(), 'Back to quiet standing'),
      this.button('Snapshot pose', () => this.snapshotPose(), 'Copy the current body pose into the Pose studio'),
    );
    b.append(btns);
    b.append(this.row(this.checkbox('Auto-repeat', this.autoRepeat, (v) => (this.autoRepeat = v))));
    const markerSel = el('select');
    for (const [v, l] of [['load', 'Markers: torque load'], ['error', 'Markers: target error'], ['off', 'Markers: off']]) {
      const op = el('option', undefined, l);
      op.value = v;
      markerSel.append(op);
    }
    markerSel.value = this.markerMode;
    markerSel.onchange = () => {
      this.markerMode = markerSel.value as typeof this.markerMode;
      this.markers.visible = this.markerMode !== 'off';
    };
    b.append(this.row(markerSel));
    const slow = el('input');
    slow.type = 'range';
    slow.min = '0.1';
    slow.max = '1';
    slow.step = '0.05';
    slow.value = String(this.slow);
    const slowVal = el('span', 'st-small', `${this.slow.toFixed(2)}×`);
    slow.oninput = () => {
      this.slow = Number(slow.value);
      slowVal.textContent = `${this.slow.toFixed(2)}×`;
    };
    b.append(this.row('Speed', slow, slowVal));
    b.append(el('div', 'st-small', 'Green → red: how much of its torque each joint needs (red = maxed out).'));
    b.append(this.live!);
    b.append(this.section('Settings of what is running'));
    this.liveSettings = el('div');
    b.append(this.liveSettings);
    this.refreshLiveSettings();
  }

  private triggerPreset(): void {
    const { rig, dms } = this.o;
    rig.clearAllPins();
    const res = applyDmsPreset(this.preset, {
      rig,
      dms,
      env: FLAT,
      origin: new THREE.Vector3(0, 0, 0),
      yaw: 0,
      grabEdge: new THREE.Vector3(1.5, 2.0, 0),
      vaultAnchor: new THREE.Vector3(0, 0.92, 0.8),
    });
    this.pushFrames = res.pushFrames;
    this.pushImpulse.copy(res.pushImpulse);
    this.runTime = 0;
    this.standingFor = 0;
  }

  /** Sliders for the tunable groups of behaviors active in the last few seconds. */
  private refreshLiveSettings(): void {
    const host = this.liveSettings;
    if (!host || this.draggingSlider) return;
    const d = this.o.dms;
    const now = d.simTime;
    d.behaviorNames.forEach((n, i) => {
      if (d.activeMask & (1 << i)) this.lastActive.set(n, now);
    });
    const groups = new Set<string>();
    for (const [n, t] of this.lastActive) {
      if (now - t < 4 || now < t) for (const g of groupsFor(n)) groups.add(g);
    }
    const key = [...groups].sort().join(',');
    if (key === this.liveGroups) {
      for (const bind of this.liveBindings) {
        const v = d.tunables.get(bind.key);
        if (Number(bind.inp.value) !== v) bind.inp.value = String(v);
        bind.show();
      }
      return;
    }
    this.liveGroups = key;
    this.liveBindings = [];
    host.replaceChildren();
    const t = d.tunables;
    for (const g of [...groups].sort()) {
      host.append(el('div', 'st-small', g));
      for (const k of t.keys(g)) {
        const sp = t.spec(k);
        const wrap = el('div', 'ctl');
        const lab = el('label');
        lab.title = `${k}\n${sp.description}\n(double-click to reset)`;
        const nameSpan = el('span', undefined, `${sp.label}${t.get(k) !== t.defaultValue(k) ? ' •' : ''}`);
        const val = el('span', 'val');
        const show = () => {
          const cur = t.get(k);
          nameSpan.textContent = `${sp.label}${cur !== t.defaultValue(k) ? ' •' : ''}`;
          val.textContent = `${cur.toFixed(sp.step && sp.step >= 1 ? 0 : 3)}${sp.unit ? ` ${sp.unit}` : ''}`;
        };
        lab.append(nameSpan, val);
        const inp = el('input');
        inp.type = 'range';
        inp.min = String(sp.min);
        inp.max = String(sp.max);
        inp.step = String(sp.step ?? (sp.max - sp.min) / 100);
        inp.value = String(t.get(k));
        inp.dataset.key = k;
        const release = () => (this.draggingSlider = false);
        inp.onpointerdown = () => (this.draggingSlider = true);
        inp.onpointerup = inp.onpointercancel = inp.onblur = inp.onchange = release;
        inp.oninput = () => {
          t.set(k, Number(inp.value));
          show();
        };
        lab.ondblclick = () => {
          t.reset(k);
          inp.value = String(t.get(k));
          show();
        };
        show();
        this.liveBindings.push({ inp, nameSpan, valSpan: val, key: k, show });
        wrap.append(lab, inp);
        host.append(wrap);
      }
    }
    if (!groups.size) host.append(el('div', 'st-small', 'Trigger a preset: the settings of the behaviors it runs show up here.'));
  }

  private snapshotPose(): void {
    const p = captureDmsPose(this.o.rig, `snapshot ${new Date().toLocaleTimeString()}`);
    for (const jn of JOINTS) this.editPose[jn] = [...(p.joints[jn] ?? [0, 0, 0])] as [number, number, number];
    this.poseName = p.name;
    this.setMode('pose');
  }

  // -- pose studio

  private restPose(): Record<DmsJointName, [number, number, number]> {
    return Object.fromEntries(JOINTS.map((j) => [j, [0, 0, 0]])) as unknown as Record<DmsJointName, [number, number, number]>;
  }

  private syncSmoothPose(): void {
    for (const j of JOINTS) {
      const src = this.editPose[j];
      const dst = this.smoothPose[j];
      dst[0] = src[0];
      dst[1] = src[1];
      dst[2] = src[2];
    }
  }

  /** Per-axis `[minRad, maxRad, locked]` for Pitch (0), Yaw (1), Roll (2) from the joint's anatomical limits. */
  private jointAxisBounds(j: ArticulatedJointSpec): readonly [readonly [number, number, boolean], readonly [number, number, boolean], readonly [number, number, boolean]] {
    if (j.kind === 'hinge') {
      return [
        [j.minAngle, j.maxAngle, false],
        [0, 0, true],
        [0, 0, true],
      ];
    }
    const sl = j.swingLimits;
    const minX = sl ? -sl.negX : -j.swingMax;
    const maxX = sl ? sl.posX : j.swingMax;
    const minOther = sl ? -sl.negOther : -j.swingMax;
    const maxOther = sl ? sl.posOther : j.swingMax;
    if (Math.abs(j.axis.z) > 0.5) {
      return [
        [minX, maxX, false],
        [minOther, maxOther, false],
        [j.minAngle, j.maxAngle, false],
      ];
    }
    if (Math.abs(j.axis.x) > 0.5) {
      return [
        [j.minAngle, j.maxAngle, false],
        [-j.swingMax, j.swingMax, false],
        [minOther, maxOther, false],
      ];
    }
    return [
      [minX, maxX, false],
      [j.minAngle, j.maxAngle, false],
      [minOther, maxOther, false],
    ];
  }

  private allPoses(): DmsPose[] {
    return [...BUILTIN_DMS_POSES, ...this.library.poses];
  }

  private saveLibrary(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.library));
    } catch {
      /* private mode: keep in memory */
    }
  }

  private buildPose(): void {
    const b = this.body;
    b.append(el('p', 'st-small', 'The character is held up by the hips; each joint goes to the angles below. Save poses to use them in recipes.'));
    const jointSel = el('select');
    for (const j of JOINTS) {
      const op = el('option', undefined, j.toLowerCase().replace('_l', ' (left)').replace('_r', ' (right)'));
      op.value = j;
      jointSel.append(op);
    }
    jointSel.value = this.selJoint;
    b.append(this.row(jointSel));
    const sliders = el('div');
    const buildSliders = () => {
      sliders.replaceChildren();
      const v = this.editPose[this.selJoint];
      const spec = this.o.rig.joints[ARTICULATED_JOINT[this.selJoint]];
      const bounds = this.jointAxisBounds(spec);
      ['Pitch', 'Yaw', 'Roll'].forEach((name, axis) => {
        const [minRad, maxRad, locked] = bounds[axis];
        const wrap = el('div', 'ctl');
        const lab = el('label');
        const curDeg = locked ? 0 : deg(v[axis]);
        const minDeg = Math.min(curDeg, Math.round((minRad * 180) / Math.PI));
        const maxDeg = Math.max(curDeg, Math.round((maxRad * 180) / Math.PI));
        const val = el('span', 'val', locked ? '0° (hinge)' : `${curDeg}°`);
        lab.title = locked ? `${name} is locked on this 1-DOF hinge` : `Anatomical range: ${Math.round((minRad * 180) / Math.PI)}° .. ${Math.round((maxRad * 180) / Math.PI)}°`;
        lab.append(el('span', undefined, name), val);
        const inp = el('input');
        inp.type = 'range';
        inp.min = String(minDeg);
        inp.max = String(maxDeg);
        inp.step = '1';
        inp.value = String(curDeg);
        inp.disabled = locked;
        if (locked) {
          v[axis] = 0;
          wrap.style.opacity = '0.45';
        }
        inp.oninput = () => {
          v[axis] = (Number(inp.value) * Math.PI) / 180;
          val.textContent = `${inp.value}°`;
        };
        wrap.append(lab, inp);
        sliders.append(wrap);
      });
    };
    jointSel.onchange = () => {
      this.selJoint = jointSel.value as DmsJointName;
      buildSliders();
    };
    buildSliders();
    b.append(sliders);
    const tone = el('input');
    tone.type = 'range';
    tone.min = '0.1';
    tone.max = '1';
    tone.step = '0.05';
    tone.value = String(this.poseTone);
    tone.oninput = () => (this.poseTone = Number(tone.value));
    b.append(this.row('Tone', tone));
    const btns = el('div', 'btns');
    btns.append(
      this.button('Zero joint', () => {
        const bounds = this.jointAxisBounds(this.o.rig.joints[ARTICULATED_JOINT[this.selJoint]]);
        this.editPose[this.selJoint] = [
          THREE.MathUtils.clamp(0, bounds[0][0], bounds[0][1]),
          THREE.MathUtils.clamp(0, bounds[1][0], bounds[1][1]),
          THREE.MathUtils.clamp(0, bounds[2][0], bounds[2][1]),
        ];
        buildSliders();
      }),
      this.button('Mirror L↔R', () => {
        const m = mirrorDmsPose({ name: 'm', joints: this.editPose });
        for (const j of JOINTS) this.editPose[j] = [...(m.joints[j] ?? [0, 0, 0])] as [number, number, number];
        buildSliders();
      }, 'Swap left and right'),
      this.button('Rest', () => {
        this.editPose = this.restPose();
        buildSliders();
      }),
    );
    b.append(btns);
    b.append(this.live!);

    b.append(this.section('Library'));
    const name = el('input');
    name.type = 'text';
    name.value = this.poseName;
    name.oninput = () => (this.poseName = name.value.trim() || 'my pose');
    const lib = el('select');
    const fillLib = () => {
      lib.replaceChildren();
      for (const p of this.allPoses()) {
        const op = el('option', undefined, `${p.name}${BUILTIN_DMS_POSES.includes(p) ? ' (built-in)' : ''}`);
        op.value = p.name;
        lib.append(op);
      }
    };
    fillLib();
    b.append(this.row(name, this.button('Save', () => {
      const pose: DmsPose = { name: this.poseName, joints: JSON.parse(JSON.stringify(this.editPose)) as DmsPose['joints'] };
      this.library.poses = this.library.poses.filter((p) => p.name !== pose.name).concat(pose);
      this.saveLibrary();
      fillLib();
      lib.value = pose.name;
    }, 'Save this pose to the library', true)));
    b.append(this.row(lib));
    const lb = el('div', 'btns');
    lb.append(
      this.button('Load', () => {
        const p = this.allPoses().find((x) => x.name === lib.value);
        if (!p) return;
        // Built-in poses can be partial: joints they leave out go to rest.
        this.editPose = this.restPose();
        for (const j of JOINTS) if (p.joints[j]) this.editPose[j] = [...p.joints[j]!] as [number, number, number];
        this.poseName = p.name;
        name.value = p.name;
        buildSliders();
      }),
      this.button('Delete', () => {
        this.library.poses = this.library.poses.filter((p) => p.name !== lib.value);
        this.saveLibrary();
        fillLib();
      }, 'Delete from the library (built-ins stay)'),
      this.button('Export', () => this.exportLibrary(), 'Download the library (poses + recipes) as JSON'),
      this.button('Import', () => this.importLibrary(() => fillLib()), 'Load poses and recipes from JSON'),
    );
    b.append(lb);
  }

  // -- recipe builder

  private buildRecipe(): void {
    const b = this.body;
    b.append(el('p', 'st-small', 'A reaction as data: phases of poses with tone, blend and timing, played on the balancing character.'));
    const recSel = el('select');
    const allRecipes = () => [...BUILTIN_DMS_RECIPES, ...this.library.recipes];
    for (const r of allRecipes()) {
      const op = el('option', undefined, `${r.name}${BUILTIN_DMS_RECIPES.includes(r) ? ' (built-in)' : ''}`);
      op.value = r.name;
      recSel.append(op);
    }
    recSel.value = this.recipe.name;
    recSel.onchange = () => {
      const r = allRecipes().find((x) => x.name === recSel.value);
      if (r) {
        this.recipe = JSON.parse(JSON.stringify(r)) as DmsRecipe;
        this.buildPanel();
      }
    };
    b.append(this.row(recSel));
    const name = el('input');
    name.type = 'text';
    name.value = this.recipe.name;
    name.oninput = () => (this.mutable().name = name.value.trim() || 'my recipe');
    const region = el('select');
    for (const r of Object.keys(DMS_RECIPE_REGION_MASK) as DmsRecipeRegion[]) {
      const op = el('option', undefined, r);
      op.value = r;
      region.append(op);
    }
    region.value = this.recipe.region;
    region.onchange = () => (this.mutable().region = region.value as DmsRecipeRegion);
    b.append(this.row(name, region));

    const play = el('div', 'btns');
    play.append(
      this.button('▶ Play', () => this.playRecipe(), 'Play on the character', true),
      this.button('Stop', () => this.o.dms.send('stopRecipe')),
      this.button('Save', () => {
        this.library.recipes = this.library.recipes.filter((r) => r.name !== this.recipe.name).concat(JSON.parse(JSON.stringify(this.recipe)) as DmsRecipe);
        this.saveLibrary();
        this.buildPanel();
      }, 'Save to the library'),
      this.button('Copy code', () => void this.copyRecipeCode(), 'Copy a dms.send(\'playRecipe\', …) line'),
      this.button('Delete', () => {
        this.library.recipes = this.library.recipes.filter((r) => r.name !== this.recipe.name);
        this.saveLibrary();
        this.recipe = JSON.parse(JSON.stringify(BUILTIN_DMS_RECIPES[0])) as DmsRecipe;
        this.buildPanel();
      }, 'Delete this saved recipe from the library'),
      this.button('Export', () => this.exportLibrary()),
    );
    b.append(play, this.row(this.checkbox('Loop', this.loopRecipe, (v) => (this.loopRecipe = v))));
    const problems = validateDmsRecipe(this.recipe, this.library.poses);
    if (problems.length) b.append(el('div', 'st-warn', problems.join(' · ')));
    b.append(this.live!);

    // Start push
    b.append(this.section('Start push (optional)'));
    const imp = this.recipe.impulse;
    const body = el('select');
    for (const v of ['none', 'CHEST', 'PELVIS', 'HEAD', 'UPPER_ARM_L', 'UPPER_ARM_R']) {
      const op = el('option', undefined, v === 'none' ? 'no push' : v.toLowerCase());
      op.value = v;
      body.append(op);
    }
    body.value = imp?.body ?? 'none';
    const dir = el('select');
    const DIRS: Record<string, [number, number, number]> = {
      'from front (push back)': [0, 0.1, -1],
      'from behind (push forward)': [0, 0.1, 1],
      'from the right (push left)': [1, 0.1, 0],
      'from the left (push right)': [-1, 0.1, 0],
    };
    for (const k of Object.keys(DIRS)) {
      const op = el('option', undefined, k);
      op.value = k;
      dir.append(op);
    }
    dir.value = Object.keys(DIRS).find((k) => imp && DIRS[k].every((x, i) => Math.abs(x - imp.dir[i]) < 1e-6)) ?? 'from front (push back)';
    const amt = el('input');
    amt.type = 'number';
    amt.min = '0';
    amt.max = '120';
    amt.step = '1';
    amt.value = String(imp?.amount ?? 20);
    const syncImp = () => {
      const m = this.mutable();
      if (body.value === 'none') delete m.impulse;
      else m.impulse = { body: body.value as DmsBodyName, dir: DIRS[dir.value], amount: Number(amt.value) || 0 };
    };
    body.onchange = dir.onchange = amt.oninput = syncImp;
    b.append(this.row(body, dir), this.row('N·s', amt));

    // Phases
    b.append(this.section('Phases'));
    this.phaseBoxes = [];
    const poseNames = this.allPoses().map((p) => p.name);
    this.recipe.phases.forEach((ph, i) => {
      const box = el('div', 'st-phase');
      const pose = el('select');
      for (const n of poseNames) {
        const op = el('option', undefined, n);
        op.value = n;
        pose.append(op);
      }
      pose.value = ph.pose;
      pose.onchange = () => this.setPhase(i, { pose: pose.value });
      const num = (v: number, step: string, fn: (x: number) => void, title: string) => {
        const inp = el('input');
        inp.type = 'number';
        inp.step = step;
        inp.min = '0';
        inp.value = String(v);
        inp.title = title;
        inp.oninput = () => fn(Number(inp.value));
        return inp;
      };
      const until = el('select');
      for (const u of ['time', 'grounded', 'airborne', 'settled'] as DmsPhaseUntil[]) {
        const op = el('option', undefined, u === 'time' ? 'for the time' : `until ${u}`);
        op.value = u;
        until.append(op);
      }
      until.value = ph.until ?? 'time';
      until.onchange = () => this.setPhase(i, { until: until.value as DmsPhaseUntil });
      const del = this.button('✕', () => {
        this.mutable().phases = this.recipe.phases.filter((_, k) => k !== i);
        this.buildPanel();
      }, 'Remove phase');
      const up = this.button('↑', () => {
        if (i === 0) return;
        const ps = [...this.recipe.phases];
        [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]];
        this.mutable().phases = ps;
        this.buildPanel();
      }, 'Move up');
      box.append(
        this.row(`${i + 1}.`, pose, up, del),
        this.row(
          's', num(ph.duration, '0.05', (x) => this.setPhase(i, { duration: Math.max(0.05, x) }), 'Seconds (the timeout for "until")'),
          'tone', num(ph.tone ?? 0.8, '0.05', (x) => this.setPhase(i, { tone: Math.min(1, Math.max(0, x)) }), 'Muscle tone 0..1'),
          'blend', num(ph.blend ?? 0.2, '0.02', (x) => this.setPhase(i, { blend: Math.max(0.01, x) }), 'Seconds to blend in'),
        ),
        this.row(until),
      );
      this.phaseBoxes.push(box);
      b.append(box);
    });
    b.append(this.row(this.button('+ Add phase', () => {
      this.mutable().phases = [...this.recipe.phases, { pose: 'rest', duration: 0.5, tone: 0.7, blend: 0.25 }];
      this.buildPanel();
    })));
    this.recipePhaseShown = -1;
  }

  /** The recipe as a mutable object (the stored type is readonly). */
  private mutable(): { -readonly [K in keyof DmsRecipe]: DmsRecipe[K] } {
    return this.recipe as { -readonly [K in keyof DmsRecipe]: DmsRecipe[K] };
  }

  private setPhase(i: number, patch: Partial<DmsRecipePhase>): void {
    const ps = [...this.recipe.phases];
    ps[i] = { ...ps[i], ...patch };
    this.mutable().phases = ps;
  }

  private usedPoses(): DmsPose[] {
    const used = new Set(this.recipe.phases.map((p) => p.pose));
    return this.library.poses.filter((p) => used.has(p.name));
  }

  private playRecipe(): void {
    const { rig, dms } = this.o;
    rig.clearAllPins();
    rig.resetStanding(0, 0, 0, 0);
    dms.resetCharacterState();
    dms.reset(0);
    this.runTime = 0;
    this.recipeIdle = 0;
    if (!dms.send('playRecipe', { recipe: this.recipe, poses: this.usedPoses() }) && this.live) {
      this.live.textContent = `Can't play: ${dms.lastRecipeProblems.join(' · ')}`;
    }
  }

  private highlightPhase(): void {
    const rp = this.o.dms.recipeProgress;
    const idx = rp ? rp.phase : -1;
    if (idx === this.recipePhaseShown) return;
    this.recipePhaseShown = idx;
    this.phaseBoxes.forEach((bx, i) => bx.classList.toggle('now', i === idx));
  }

  private async copyRecipeCode(): Promise<void> {
    const code = `dms.send('playRecipe', ${JSON.stringify({ recipe: this.recipe, poses: this.usedPoses() }, null, 2)});`;
    try {
      await navigator.clipboard.writeText(code);
      if (this.live) this.live.textContent = 'Code copied.';
    } catch {
      if (this.live) this.live.textContent = code;
    }
  }

  private exportLibrary(): void {
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ kind: 'fresnel-dms-library', version: 1, ...this.library }, null, 2)], { type: 'application/json' }));
    a.download = 'dms-library.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  private importLibrary(after: () => void): void {
    // Attach the <input type="file"> to the panel DOM so iOS WebKit doesn't GC it before `onchange`.
    const inp = el('input');
    inp.type = 'file';
    inp.accept = 'application/json,.json';
    inp.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none';
    const cleanup = () => inp.remove();
    inp.onchange = async () => {
      const f = inp.files?.[0];
      cleanup();
      if (!f) return;
      try {
        const raw = JSON.parse(await f.text()) as Partial<Library>;
        const merge = <T extends { name: string }>(cur: T[], add: T[] | undefined) =>
          cur.filter((c) => !(add ?? []).some((a) => a.name === c.name)).concat(add ?? []);
        this.library = { poses: merge(this.library.poses, raw.poses), recipes: merge(this.library.recipes, raw.recipes) };
        this.saveLibrary();
        after();
      } catch (err) {
        if (this.live) this.live.textContent = `Import failed: ${(err as Error).message}`;
      }
    };
    this.panel.append(inp);
    inp.click();
  }

  // -- A/B compare

  private buildCompare(): void {
    const b = this.body;
    b.append(el('p', 'st-small', 'Both run the same preset at the same moment. A keeps the pinned settings; B uses the current ones (change them in the Tuner or Character view). Any difference is the settings.'));
    b.append(this.row(this.presetSelect(() => undefined)));
    const btns = el('div', 'btns');
    btns.append(
      this.button('▶ Run both', () => this.runCompare(), undefined, true),
      this.button('▶ Neural walk', () => void this.startNeuralWalk(), 'Watch the zero-assist residual neural walk policy beside CMU 02_01 BVH'),
      this.button('Pin current as A', () => {
        this.pinned = this.o.dms.tunables.toJSON();
        this.buildPanel();
      }, 'A takes the current settings'),
      this.button('A = defaults', () => {
        this.pinned = {};
        this.buildPanel();
      }),
    );
    b.append(btns, this.row(
      this.checkbox('Loop', this.loopCompare, (v) => (this.loopCompare = v)),
      this.checkbox('Collide A & B', this.collidePair, (v) => (this.collidePair = v)),
    ));
    b.append(this.live!);
    this.buildReference(b);
    b.append(this.section('Differences (A → B)'));
    const diff = el('div', 'st-diff');
    const keys = new Set([...Object.keys(this.pinned), ...this.o.dms.tunables.changed()]);
    const t = this.o.dms.tunables;
    const lines: string[] = [];
    for (const k of [...keys].sort()) {
      const a = this.pinned[k] ?? t.defaultValue(k);
      const bv = t.get(k);
      if (a !== bv) lines.push(`${k}: ${+a.toFixed(4)} → ${+bv.toFixed(4)}`);
    }
    diff.textContent = lines.length ? lines.join('\n') : 'None yet: change settings in the Tuner (B) and run again.';
    diff.style.whiteSpace = 'pre-wrap';
    b.append(diff);
  }

  // -- Reference clip (BVH, R0.4)

  private buildReference(b: HTMLElement): void {
    b.append(this.section('Reference clip (BVH)'));
    const zone = el('div', 'st-drop', this.refClip ? `${this.refName} · ${this.refClip.duration.toFixed(2)} s · ${this.refClip.frames} frames` : 'Drop a .bvh here, or pick a file');
    zone.style.cssText = 'border:1px dashed #5a7aa0;border-radius:7px;padding:8px;font:11px ui-monospace,monospace;color:#a5c4e4;text-align:center';
    zone.ondragover = (e) => {
      e.preventDefault();
      zone.style.borderColor = '#9fd0ff';
    };
    zone.ondragleave = () => (zone.style.borderColor = '#5a7aa0');
    zone.ondrop = (e) => {
      e.preventDefault();
      zone.style.borderColor = '#5a7aa0';
      const f = e.dataTransfer?.files?.[0];
      if (f) void this.loadReferenceFile(f);
    };
    // Use a real DOM-attached <input type="file"> inside a <label> button: on iOS WebKit, a detached
    // `<input>` created inside an onclick handler can be garbage-collected while the Files sheet is
    // open, causing `onchange` to never fire. Also omit `accept` because iOS has no UTI for `.bvh`.
    const fileInp = el('input');
    fileInp.type = 'file';
    fileInp.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none';
    fileInp.onchange = () => {
      const f = fileInp.files?.[0];
      fileInp.value = '';
      if (f) void this.loadReferenceFile(f);
    };
    const pick = el('label', 'st-btn', 'Open .bvh…');
    pick.title = 'Load a BVH motion-capture clip (CMU, Mixamo, Biovision or OpenSim bone names)';
    pick.style.cssText = 'position:relative;display:inline-flex;align-items:center;justify-content:center;cursor:pointer';
    pick.append(fileInp);
    const yaw = el('select');
    for (const d of [0, 90, 180, 270]) {
      const op = el('option', undefined, `facing +${d}°`);
      op.value = String(d);
      yaw.append(op);
    }
    yaw.value = String(this.refYawDeg);
    yaw.title = 'Turn the clip about the vertical axis if it faces the wrong way';
    yaw.onchange = () => {
      this.refYawDeg = +yaw.value;
      if (this.refText) this.setReference(this.refText, this.refName);
    };
    const clear = this.button('Clear', () => {
      this.walkActive = false;
      this.refClip = null;
      this.refText = '';
      this.refErr = null;
      this.tagA.textContent = 'A · pinned';
      this.tagB.textContent = 'B · current';
      this.buildPanel();
    });
    const bundled = el('select');
    const placeholder = el('option', undefined, 'Load bundled clip…');
    placeholder.value = '';
    bundled.append(placeholder);
    for (const c of BUNDLED_BVH_CLIPS) {
      const op = el('option', undefined, c.label);
      op.value = c.id;
      bundled.append(op);
    }
    bundled.value = BUNDLED_BVH_CLIPS.some((c) => c.id === this.refName) ? this.refName : '';
    bundled.title = 'Load one of the bundled CMU / reference BVH clips in one tap';
    bundled.onchange = () => {
      const picked = BUNDLED_BVH_CLIPS.find((c) => c.id === bundled.value);
      if (!picked) return;
      void this.loadReferenceUrl(picked.url, picked.id);
    };
    b.append(zone, this.row(bundled), this.row(pick, yaw, clear));
    b.append(this.row(
      this.checkbox('Show clip as A', this.showRef, (v) => {
        this.showRef = v;
        this.tagA.textContent = this.refClip && v ? 'A · reference clip' : 'A · pinned';
        this.updateLive();
      }),
      this.checkbox('Loop clip', this.refLoop, (v) => (this.refLoop = v)),
    ));
    this.refInfo = el('div', 'st-live');
    this.refInfo.style.whiteSpace = 'pre';
    b.append(this.refInfo);
    this.updateRefInfo();
  }

  private async loadReferenceUrl(url: string, name: string): Promise<void> {
    if (this.refInfo) this.refInfo.textContent = `Loading ${name}…`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.setReference(await res.text(), name);
    } catch (err) {
      if (this.refInfo) this.refInfo.textContent = `Could not load ${name}: ${(err as Error).message}`;
    }
  }

  private async loadReferenceFile(f: File): Promise<void> {
    if (this.refInfo) this.refInfo.textContent = `Loading ${f.name}…`;
    try {
      const text = typeof f.text === 'function'
        ? await f.text()
        : await new Promise<string>((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(String(r.result ?? ''));
            r.onerror = () => rej(r.error ?? new Error('FileReader failed'));
            r.readAsText(f);
          });
      this.setReference(text, f.name);
    } catch (err) {
      if (this.refInfo) this.refInfo.textContent = `Could not load ${f.name}: ${(err as Error).message}`;
    }
  }

  private setReference(text: string, name: string): void {
    const dims = this.o.rig.dims;
    const clip = parseBvhClip(text, {
      facingYaw: (this.refYawDeg * Math.PI) / 180,
      restHipsY: dims.hipY,
    });
    this.refClip = clip;
    this.refText = text;
    this.refName = name;
    this.refErr = null;

    // Ground the clip's lowest shoe sole onto y = 0 (preserving jumps!) and align its start (x, z)
    // right beside character B at x = -0.8 so mocap-room offsets don't walk off-stage or float.
    const bonesA = this.o.visualA.rig.bones;
    const q0 = new THREE.Quaternion();
    const p0 = new THREE.Vector3();
    clip.samplePelvis(0, q0, p0, false);
    this.refOrigin.set(-0.8 - p0.x, 0, -p0.z);
    let minSoleY = Infinity;
    const footPos = new THREE.Vector3();
    const samples = Math.min(24, Math.max(1, clip.frames));
    for (let i = 0; i < samples; i++) {
      const t = samples > 1 ? (i / (samples - 1)) * clip.duration : 0;
      clip.poseBones(bonesA, t, this.refOrigin, false);
      if (bonesA.footL) {
        bonesA.footL.getWorldPosition(footPos);
        if (footPos.y - dims.ankle < minSoleY) minSoleY = footPos.y - dims.ankle;
      }
      if (bonesA.footR) {
        bonesA.footR.getWorldPosition(footPos);
        if (footPos.y - dims.ankle < minSoleY) minSoleY = footPos.y - dims.ankle;
      }
    }
    if (Number.isFinite(minSoleY)) this.refOrigin.y = -minSoleY;

    if (this.showRef) this.tagA.textContent = 'A · reference clip';
    this.runCompare();
  }

  /** Per-joint RMS panel: B (simulated) against the clip at the current run time. */
  private updateRefInfo(): void {
    const info = this.refInfo;
    if (!info) return;
    const c = this.refClip;
    if (!c) {
      info.textContent = 'No clip loaded. B is compared against it joint by joint (geodesic angle).';
      return;
    }
    const e = this.refErr;
    const lines = [`clip ${c.duration.toFixed(2)} s · t ${(c.duration > 0 && this.refLoop ? this.runTime % c.duration : Math.min(this.runTime, c.duration)).toFixed(2)} s`];
    if (c.missing.length) lines.push(`no bone for: ${c.missing.join(', ')}`);
    if (e) {
      lines.push(`B vs clip RMS ${deg(e.rms)}° · worst ${JOINTS[e.worstJoint]} ${deg(e.worst)}°`);
      lines.push(JOINTS.map((n, i) => `${n.toLowerCase().padEnd(11)}${String(deg(e.perJoint[i])).padStart(4)}°`).join('\n'));
    }
    info.textContent = lines.join('\n');
  }

  private async startNeuralWalk(): Promise<void> {
    const { rig } = this.o;
    const dims = rig.dims;
    if (this.refInfo) this.refInfo.textContent = 'Loading CMU 02_01 walk…';
    try {
      let clip = this.refName === 'cmu-02_01-walk.bvh' && this.refYawDeg === 0 ? this.refClip : null;
      if (!clip) {
        const res = await fetch(cmu02WalkUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        this.refText = text;
        this.refName = 'cmu-02_01-walk.bvh';
        this.refYawDeg = 0;
        clip = parseBvhClip(text, { facingYaw: 0, restHipsY: dims.hipY });
        this.refClip = clip;
      }
      const p0 = new THREE.Vector3();
      const p1 = new THREE.Vector3();
      const q0 = new THREE.Quaternion();
      clip.samplePelvis(DEFAULT_WALK_REF.startSec, q0, p0, false);
      clip.samplePelvis(DEFAULT_WALK_REF.endSec, q0, p1, false);
      this.walkStrideDx = p1.x - p0.x;
      this.walkStrideDz = p1.z - p0.z;
      this.walkRefBase.set(-0.8 - p0.x, 0, -p0.z);

      // Ground lowest shoe sole across the stride cycle onto y = 0.
      const bonesA = this.o.visualA.rig.bones;
      let minSoleY = Infinity;
      const footPos = new THREE.Vector3();
      for (let i = 0; i < 16; i++) {
        const t = DEFAULT_WALK_REF.startSec + (i / 15) * DEFAULT_WALK_REF.duration;
        clip.poseBones(bonesA, t, this.walkRefBase, false);
        if (bonesA.footL) {
          bonesA.footL.getWorldPosition(footPos);
          if (footPos.y - dims.ankle < minSoleY) minSoleY = footPos.y - dims.ankle;
        }
        if (bonesA.footR) {
          bonesA.footR.getWorldPosition(footPos);
          if (footPos.y - dims.ankle < minSoleY) minSoleY = footPos.y - dims.ankle;
        }
      }
      if (Number.isFinite(minSoleY)) this.walkRefBase.y = -minSoleY;

      const cycle = bakeWalkReferenceCycle(clip, DEFAULT_WALK_REF.startSec, DEFAULT_WALK_REF.endSec);
      this.walkCtrl = new DmsWalkPolicyController(cycle, createDefaultWalkPolicy());
      rig.clearAllPins();
      this.walkCtrl.resetRigToStart(rig, 0.8, 0, 0, 0, 0);
      rig.resetAssistStats();
      this.walkStartZ = rig.bodies[B.PELVIS].pos.z;
      this.walkFell = false;
      this.walkFellAt = 0;
      this.walkMaxDist = 0;
      this.walkClock.reset();
      this.refErr = null;
      this.showRef = true;
      this.refLoop = true;
      this.runTime = 0;
      this.walkActive = true;
      this.tagA.textContent = 'A · CMU 02_01 BVH';
      this.tagB.textContent = 'B · Neural walk (0 assist)';
      this.buildPanel();
    } catch (err) {
      if (this.refInfo) this.refInfo.textContent = `Could not start neural walk: ${(err as Error).message}`;
    }
  }

  private runCompare(): void {
    const { rig, dms } = this.o;
    this.walkActive = false;
    this.tagB.textContent = 'B · current';
    this.dmsA.tunables.load(this.pinned, true);
    for (const [r, d, x] of [[this.rigA, this.dmsA, -0.8], [rig, dms, 0.8]] as const) {
      r.clearAllPins();
      const res = applyDmsPreset(this.preset, {
        rig: r,
        dms: d,
        env: FLAT,
        origin: new THREE.Vector3(x, 0, 0),
        yaw: 0,
        grabEdge: new THREE.Vector3(x + 1.5, 2.0, 0),
        vaultAnchor: new THREE.Vector3(x, 0.92, 0.8),
      });
      if (r === rig) {
        this.pushFrames = res.pushFrames;
        this.pushImpulse.copy(res.pushImpulse);
      } else {
        this.pushA = res.pushFrames;
        this.pushImpulseA.copy(res.pushImpulse);
      }
    }
    this.runTime = 0;
    this.standingFor = 0;
    this.score.a = { fell: false, stood: -1, maxIcp: 0 };
    this.score.b = { fell: false, stood: -1, maxIcp: 0 };
    // Refresh the differences list (B may have changed since the panel was built).
    this.buildPanel();
  }
}

const deg = (r: number) => Math.round((r * 180) / Math.PI);
