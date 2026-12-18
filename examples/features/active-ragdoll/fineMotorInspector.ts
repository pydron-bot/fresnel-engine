/**
 * Fine Motor Inspector & Limb Puppeteer (`examples/features/active-ragdoll/fineMotorInspector.ts`):
 *
 * Right-hand inspector drawer + 3D limb selection/drag/rotate tools for the Active Ragdolls & DMS lab.
 *  - Select any ragdoll (the XPBD 15-body articulated dummy or any Verlet hero/crowd actor) from the
 *    dropdown, or in 3D: Select tool / Alt+Click picks the limb nearest the camera under the pointer.
 *  - Tune every constant, with values that refresh live while the simulation changes them:
 *      * XPBD: per-joint target Pitch/Yaw/Roll, motor strength / max torque / damping / compliance,
 *        min/max + swing-cone limits, limit compliance, child body mass, kinematic lock; global
 *        gravity / friction / substeps / motor & damping scale.
 *      * Verlet: per-joint muscle weight, hinge (knee/elbow) and cone (spine/chest/neck) limits,
 *        joint integrity; whole-actor muscle/limit/recovery constants and mode / behaviour switches.
 *  - Rig ownership: DMS / hybrid / learned controllers rewrite the XPBD motors every step, so any
 *    motor edit first **takes over the rig** (pauses the controller, keeps the current pose). The
 *    panel says who owns the rig; triggering a preset hands it back.
 *  - Inspector edits are sticky: the main panel's sliders and Reset-to-defaults no longer overwrite
 *    per-actor overrides (main.ts calls {@link FineMotorInspector.reapplyOverrides}); the lab Reset
 *    calls {@link FineMotorInspector.resetAll}, a new scenario calls {@link FineMotorInspector.onScenarioStart}.
 *  - Puppeteering: Drag tool / Shift+Drag grabs the clicked point of a limb (XPBD force-limited pin,
 *    Verlet positional joint pin), optional sticky pin, hold-pose-on-release, pelvis suspend, Zero-G,
 *    and a rotate gizmo for the selected XPBD joint.
 *  - Save / load tuning JSON, per-joint reset.
 */
import * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { claimBottomSheet, isCompactLab, onBottomSheetClaimed } from '../shell';
import {
  ARTICULATED_BODY,
  RAGDOLL_JOINTS,
  type ActiveRagdollConfig,
  type ArticulatedHumanoid,
  type CharacterActor,
  type RagdollMode,
} from '../../../src/kits/characters/index';

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;

const VERLET_JOINT_NAMES: readonly string[] = [
  'PELVIS', 'SPINE', 'CHEST', 'NECK', 'HEAD',
  'L_SH', 'L_EL', 'L_HN', 'R_SH', 'R_EL', 'R_HN',
  'L_HP', 'L_KN', 'L_FT', 'R_HP', 'R_KN', 'R_FT',
];

const RJ = RAGDOLL_JOINTS;
/** Verlet bones as pick capsules: [jointA, jointB, radius]. */
const VERLET_BONES: readonly (readonly [number, number, number])[] = [
  [RJ.PELVIS, RJ.SPINE, 0.15], [RJ.SPINE, RJ.CHEST, 0.15], [RJ.CHEST, RJ.NECK, 0.1], [RJ.NECK, RJ.HEAD, 0.12],
  [RJ.CHEST, RJ.L_SH, 0.1], [RJ.L_SH, RJ.L_EL, 0.075], [RJ.L_EL, RJ.L_HN, 0.07],
  [RJ.CHEST, RJ.R_SH, 0.1], [RJ.R_SH, RJ.R_EL, 0.075], [RJ.R_EL, RJ.R_HN, 0.07],
  [RJ.PELVIS, RJ.L_HP, 0.1], [RJ.L_HP, RJ.L_KN, 0.09], [RJ.L_KN, RJ.L_FT, 0.08],
  [RJ.PELVIS, RJ.R_HP, 0.1], [RJ.R_HP, RJ.R_KN, 0.09], [RJ.R_KN, RJ.R_FT, 0.08],
];
/** Hinge-limit index for a Verlet mid joint (order of `ActiveRagdollController.hingeLimits`). */
const VERLET_HINGE_OF: Readonly<Record<number, number>> = { [RJ.L_KN]: 0, [RJ.R_KN]: 1, [RJ.L_EL]: 2, [RJ.R_EL]: 3 };
/** Cone-limit index for a Verlet pivot joint (order of `ActiveRagdollController.coneLimits`). */
const VERLET_CONE_OF: Readonly<Record<number, number>> = { [RJ.SPINE]: 0, [RJ.CHEST]: 1, [RJ.NECK]: 2 };

/** XPBD pin slot the inspector's limb drag / sticky pin uses (the other slots belong to DMS behaviors). */
export const INSPECTOR_PIN_SLOT = 3;

/**
 * Release every XPBD pin a controller left behind (grab hands, carried pelvis/chest, handcuff /
 * ankle restraints…) except the inspector's own drag slot, so a puppet taken over from a pinned DMS
 * behavior isn't frozen to the old pin targets.
 */
export function releaseControllerPins(sim: ArticulatedHumanoid, keepSlot = INSPECTOR_PIN_SLOT): void {
  for (let i = 0; i < sim.pins.length; i++) {
    if (i !== keepSlot) sim.clearPin(i);
  }
}

/**
 * Commanded world orientation of the child of XPBD joint `ji`: the target itself for a world-space
 * motor (`worldSpace === true`), else `parent.quat × target`.
 */
export function motorTargetWorldQuat(sim: ArticulatedHumanoid, ji: number, out: THREE.Quaternion): THREE.Quaternion {
  const m = sim.motors[ji];
  if (m.worldSpace) return out.copy(m.targetQuat);
  return out.multiplyQuaternions(sim.bodies[sim.joints[ji].parent].quat, m.targetQuat);
}

/**
 * Commanded orientation of joint `ji` relative to its parent body, the frame the inspector's
 * Pitch/Yaw/Roll sliders write (`setTargetDeg` stores parent-relative targets): a world-space target
 * is converted with `parent⁻¹ × target`.
 */
export function motorTargetLocalQuat(sim: ArticulatedHumanoid, ji: number, out: THREE.Quaternion): THREE.Quaternion {
  const m = sim.motors[ji];
  if (!m.worldSpace) return out.copy(m.targetQuat);
  return out.copy(sim.bodies[sim.joints[ji].parent].quat).invert().multiply(m.targetQuat).normalize();
}

/** Minimal views of `TransformControls` / `OrbitControls` used by {@link applyGizmoVisibility}. */
export interface GizmoLike {
  enabled: boolean;
  getHelper(): { visible: boolean };
}

/**
 * Show or hide/disable the rotate gizmo. Hiding it mid-drag never delivers the gizmo's own
 * `dragging-changed: false`, so hand the camera back here. Returns the new dragging state.
 */
export function applyGizmoVisibility(gizmo: GizmoLike, controls: { enabled: boolean }, show: boolean, dragging: boolean): boolean {
  gizmo.enabled = show;
  gizmo.getHelper().visible = show;
  if (!show && dragging) {
    controls.enabled = true;
    return false;
  }
  return dragging;
}

/** Who currently drives the XPBD dummy's motors (reported by the host page). */
export type XpbdRigOwner = 'off' | 'free' | 'dms' | 'hybrid' | 'learned';

export interface InspectorActorEntry {
  /** Stable id (must not change when the crowd count changes). */
  readonly id: string;
  readonly label: string;
  readonly actor: CharacterActor;
}

export interface FineMotorInspectorOptions {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly domElement: HTMLElement;
  readonly controls: OrbitControls;
  readonly xpbdSim: ArticulatedHumanoid;
  /** Currently visible Verlet actors. */
  readonly getActors: () => readonly InspectorActorEntry[];
  readonly rigOwner: () => XpbdRigOwner;
  /**
   * Make the XPBD dummy a free puppet (controllers off). `keepPose` keeps the running body where it
   * is (taking over from a preset); otherwise it is respawned standing, or suspended when `suspendPelvis`.
   */
  readonly takeOverXpbd: (opts: { keepPose: boolean; suspendPelvis: boolean }) => void;
  /** Ensure a Verlet actor is ragdolled (and has a budget slot) before it is dragged or nudged. */
  readonly ensureVerletRagdoll: (actor: CharacterActor) => void;
  /** Give back the budget slot of a Verlet actor the inspector stood up (pair of {@link ensureVerletRagdoll}). */
  readonly releaseVerletRagdoll?: (actor: CharacterActor) => void;
  /** Re-apply the main panel's ragdoll settings (used after clearing an actor's overrides). */
  readonly reapplyMainConfig: () => void;
  /** The lab's top bar: the toggle pill goes in it (so it never covers the stats pill). */
  readonly labBar?: HTMLElement | null;
  /** The lab's side panel: collapsed while the inspector is open on phones (they share the bottom sheet). */
  readonly labPanel?: HTMLElement | null;
}

type Tool = 'orbit' | 'select' | 'drag';
type VerletOverride = Partial<Omit<ActiveRagdollConfig, 'mode'>>;

interface JointBackup {
  minAngle: number;
  maxAngle: number;
  swingMax: number;
  limitCompliance: number;
  motorCompliance: number;
  defaultMaxTorque: number;
}

interface SliderBinding {
  readonly inp: HTMLInputElement;
  readonly valSpan: HTMLSpanElement;
  readonly dec: number;
  readonly unit: string;
  readonly get: () => number;
  busy: boolean;
  lastInput: number;
}

interface PickHit {
  target: string;
  /** XPBD body index, or Verlet joint index. */
  index: number;
  point: THREE.Vector3;
  t: number;
}

function injectStyles(): void {
  if (document.getElementById('fm-inspector-css')) return;
  const st = document.createElement('style');
  st.id = 'fm-inspector-css';
  st.textContent = `
    .fm-toggle-btn.on { background: #2674d8; border-color: #79beff; }
    .fm-toggle-btn.floating { position: fixed; z-index: 22; top: max(10px, env(safe-area-inset-top, 10px)); right: 10px; }
    .fm-panel {
      position: fixed; z-index: 21; top: 54px; right: 10px; bottom: 12px; width: 326px;
      display: none; flex-direction: column;
      background: rgba(10, 15, 26, 0.90); backdrop-filter: blur(14px);
      border: 1px solid rgba(127, 216, 255, 0.22); border-radius: 14px; overflow: hidden;
      color: #e8eef8; font: 12px/1.45 system-ui, -apple-system, sans-serif;
    }
    .fm-panel.open { display: flex; }
    .fm-head {
      padding: 10px 14px 8px; border-bottom: 1px solid rgba(255,255,255,0.1);
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .fm-head h2 { margin: 0; font-size: 14px; color: #7fd8ff; }
    .fm-hint { font-size: 11px; color: #93a6bd; padding: 6px 14px; background: rgba(255,255,255,0.03); border-bottom: 1px solid rgba(255,255,255,0.07); }
    .fm-body { flex: 1; overflow-y: auto; padding: 10px 14px 14px; overscroll-behavior: contain; touch-action: pan-y; }
    .fm-sec { margin: 12px 0 4px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.7px; color: #7fd8ff; }
    .fm-sec:first-child { margin-top: 0; }
    .fm-row { margin: 7px 0; }
    .fm-row label { display: flex; justify-content: space-between; gap: 8px; color: #d4e0ee; margin-bottom: 2px; }
    .fm-row .val { color: #7fd8ff; font-variant-numeric: tabular-nums; font-family: ui-monospace, monospace; font-size: 11px; }
    .fm-row.ovr label > span:first-child::after { content: ' •'; color: #facc15; }
    .fm-row input[type=range] { width: 100%; accent-color: #2674d8; }
    .fm-row select {
      width: 100%; background: #14202f; color: #eef4fc;
      border: 1px solid rgba(255,255,255,0.18); border-radius: 7px; padding: 5px 8px; font: inherit;
    }
    .fm-chk { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 7px 0; }
    .fm-chk input { width: 16px; height: 16px; accent-color: #2674d8; }
    .fm-btns { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
    .fm-btns button {
      background: #1b2a3e; color: #eef4fc; border: 1px solid rgba(255,255,255,0.18);
      border-radius: 7px; padding: 5px 9px; font: 600 11.5px system-ui, sans-serif; cursor: pointer;
    }
    .fm-btns button:hover { filter: brightness(1.18); }
    .fm-btns button.on { background: #2674d8; border-color: #79beff; }
    .fm-seg { display: flex; gap: 0; margin: 6px 0; }
    .fm-seg button { flex: 1; background: #14202f; color: #cfe0f4; border: 1px solid rgba(255,255,255,0.18);
      padding: 6px 4px; font: 600 11.5px system-ui, sans-serif; cursor: pointer; }
    .fm-seg button:first-child { border-radius: 7px 0 0 7px; }
    .fm-seg button:last-child { border-radius: 0 7px 7px 0; }
    .fm-seg button.on { background: #2674d8; border-color: #79beff; color: #fff; }
    .fm-owner { border-radius: 7px; padding: 6px 8px; margin: 6px 0; font-size: 11.5px; line-height: 1.4; }
    .fm-owner.held { background: rgba(38, 116, 216, 0.22); border: 1px solid rgba(121, 190, 255, 0.45); }
    .fm-owner.ctl { background: rgba(250, 204, 21, 0.12); border: 1px solid rgba(250, 204, 21, 0.4); }
    .fm-owner.off { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); }
    .fm-live {
      font: 11px/1.45 ui-monospace, monospace; color: #a5c4e4;
      background: rgba(0,0,0,0.35); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 7px; padding: 6px 8px; margin: 6px 0; white-space: pre-wrap;
    }
    .fm-note { font-size: 11px; color: #93a6bd; margin: 4px 0; }
    @media (max-height: 500px) and (min-width: 721px) {
      .fm-panel { top: 44px; bottom: 6px; right: max(6px, env(safe-area-inset-right, 6px)); width: 300px; }
      .fm-hint { display: none; }
    }
    @media (max-width: 720px) {
      .fm-panel { top: auto; left: 8px; right: 8px; width: auto; bottom: max(8px, env(safe-area-inset-bottom, 8px)); height: 46vh; }
      body.fm-open .fe-touch-root { display: none !important; }
      .fm-btns button, .fm-seg button { padding: 8px 10px; font-size: 12.5px; }
    }
  `;
  document.head.appendChild(st);
}

export class FineMotorInspector {
  private readonly opts: FineMotorInspectorOptions;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly panel: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly liveEl: HTMLDivElement;
  private readonly fileInput: HTMLInputElement;
  private sliders: SliderBinding[] = [];
  private ownerEl: HTMLDivElement | null = null;
  private lastOwnerKey = '';

  private isOpen = false;
  private selectedTarget = 'xpbd'; // 'xpbd' or a Verlet actor id
  /** Selected XPBD element: `0..13` = joint index, `-1` = pelvis root body. */
  private selectedXpbdJoint = 4; // shoulderL by default
  /** Selected Verlet joint index `0..16`. */
  private selectedVerletJoint: number = RAGDOLL_JOINTS.L_HN;
  private missingNote = '';

  private tool: Tool = 'orbit';
  private stickyPin = false;
  private holdPoseOnRelease = false;
  private gizmoOn = false;
  private pelvisPinned = false;
  private zeroG = false;
  /** True once the user took the XPBD rig over from a controller (or spawned a puppet); cleared by presets/reset. */
  private held = false;

  private dragging = false;
  private dragBodyIdx = -1;
  private dragVerletActor: CharacterActor | null = null;
  private dragVerletJoint = -1;
  private readonly dragOffset = new THREE.Vector3();
  private readonly dragPlane = new THREE.Plane();
  private readonly dragTarget = new THREE.Vector3();
  private readonly dragLocalAnchor = new THREE.Vector3();
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly camDir = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly vTmp = new THREE.Vector3();
  private readonly vTmp2 = new THREE.Vector3();
  private readonly qTmp = new THREE.Quaternion();
  private readonly localRay = new THREE.Ray();
  private readonly box = new THREE.Box3();

  /** Last target Euler (deg) the user set per XPBD joint, so sliders never jump to an equivalent Euler set. */
  private readonly targetCache = new Map<number, { deg: [number, number, number]; q: THREE.Quaternion }>();
  /** Sticky per-actor Verlet overrides (re-applied after the main panel rewrites actor config). */
  private readonly verletOverrides = new Map<CharacterActor, VerletOverride>();
  /** Sticky XPBD global overrides of values the main panel also writes. */
  private xpbdMotorScaleOverride: number | null = null;

  // Defaults for reset
  private readonly defaultMasses: number[];
  private readonly defaultJoints: JointBackup[];
  private readonly defaultConfig: { gravity: number; friction: number; substeps: number; dampingScale: number };
  private savedGravity = -9.81;

  // 3D gizmos (built before prewarm so they never compile mid-session)
  private readonly markerMesh: THREE.Mesh;
  private readonly tetherLine: THREE.Line;
  private readonly tetherPositions = new Float32Array(6);
  private readonly rotateGizmo: TransformControls;
  private readonly gizmoProxy = new THREE.Object3D();
  private gizmoDragging = false;
  private frameNo = 0;

  constructor(opts: FineMotorInspectorOptions) {
    this.opts = opts;
    injectStyles();
    const sim = opts.xpbdSim;

    this.defaultMasses = sim.bodies.map((b) => b.mass);
    this.defaultJoints = sim.joints.map((j) => ({
      minAngle: j.minAngle,
      maxAngle: j.maxAngle,
      swingMax: j.swingMax,
      limitCompliance: j.limitCompliance,
      motorCompliance: j.motorCompliance,
      defaultMaxTorque: j.defaultMaxTorque,
    }));
    this.defaultConfig = {
      gravity: sim.config.gravity,
      friction: sim.config.friction,
      substeps: sim.config.substeps,
      dampingScale: sim.config.dampingScale,
    };
    this.savedGravity = sim.config.gravity;

    // 3D selection marker + drag tether
    this.markerMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 14, 12),
      new THREE.MeshBasicNodeMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, depthTest: false }),
    );
    this.markerMesh.renderOrder = 999;
    this.markerMesh.visible = false;
    opts.scene.add(this.markerMesh);

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.tetherPositions, 3));
    this.tetherLine = new THREE.Line(lineGeo, new THREE.LineBasicNodeMaterial({ color: 0xfacc15, depthTest: false }));
    this.tetherLine.frustumCulled = false;
    this.tetherLine.renderOrder = 999;
    this.tetherLine.visible = false;
    opts.scene.add(this.tetherLine);

    // Rotate gizmo for the selected XPBD joint. Attached now (so `prewarm` compiles its materials) and
    // hidden + disabled by `finishPrewarm()`.
    opts.scene.add(this.gizmoProxy);
    this.rotateGizmo = new TransformControls(opts.camera, opts.domElement);
    this.rotateGizmo.setMode('rotate');
    this.rotateGizmo.setSpace('local');
    this.rotateGizmo.setSize(0.75);
    this.rotateGizmo.attach(this.gizmoProxy);
    // Show the drag-only handles too (the AXIS line appears only while dragging an axis).
    this.rotateGizmo.axis = 'X';
    this.rotateGizmo.dragging = true;
    opts.scene.add(this.rotateGizmo.getHelper());
    this.rotateGizmo.addEventListener('dragging-changed', (e) => {
      this.gizmoDragging = Boolean((e as unknown as { value: boolean }).value);
      opts.controls.enabled = !this.gizmoDragging;
    });
    this.rotateGizmo.addEventListener('objectChange', () => this.onGizmoRotate());

    // Toggle pill (in the lab bar, before the stats pill, so it never covers the stats)
    this.toggleBtn = document.createElement('button');
    this.toggleBtn.className = 'pill fm-toggle-btn';
    this.toggleBtn.textContent = 'Inspector';
    this.toggleBtn.title = 'Fine Motor & Limb Inspector';
    this.toggleBtn.addEventListener('click', () => this.setOpen(!this.isOpen));
    const bar = opts.labBar;
    if (bar) {
      const stats = bar.querySelector('.lab-stats');
      bar.insertBefore(this.toggleBtn, stats);
    } else {
      this.toggleBtn.classList.add('floating');
      document.body.appendChild(this.toggleBtn);
    }

    // Inspector panel
    this.panel = document.createElement('div');
    this.panel.className = 'fm-panel';
    const head = document.createElement('div');
    head.className = 'fm-head';
    head.innerHTML = '<h2>Fine Motor & Limb Inspector</h2>';
    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', 'Close inspector');
    closeBtn.style.cssText = 'background:none;border:none;color:#93a6bd;font-size:16px;cursor:pointer;padding:4px 6px;';
    closeBtn.addEventListener('click', () => this.setOpen(false));
    head.appendChild(closeBtn);

    const hint = document.createElement('div');
    hint.className = 'fm-hint';
    hint.textContent = 'Tools: Select taps a limb, Drag pulls it. Desktop shortcuts: Alt+Click selects, Shift+Drag pulls. • = overrides the main panel.';

    this.liveEl = document.createElement('div');
    this.liveEl.className = 'fm-live';
    this.liveEl.textContent = 'Ready';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'fm-body';

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = 'application/json,.json';
    this.fileInput.style.display = 'none';
    this.fileInput.addEventListener('change', () => void this.loadTuningFile());

    this.panel.append(head, hint, this.bodyEl, this.fileInput);
    document.body.appendChild(this.panel);

    // Phones: the inspector and the lab panel share the bottom sheet, so opening one closes the other.
    if (opts.labPanel) {
      new MutationObserver(() => {
        if (this.isOpen && this.isNarrow() && !opts.labPanel!.classList.contains('collapsed')) this.setOpen(false);
      }).observe(opts.labPanel, { attributes: true, attributeFilter: ['class'] });
    }

    // Phones: one bottom sheet at a time (the lab panel, this, the DMS Tuner).
    onBottomSheetClaimed('inspector', () => {
      if (this.isOpen && isCompactLab()) this.setOpen(false);
    });

    this.rebuildBody();
    this.bindPointerEvents();
  }

  /** The inspector drawer (for the lab's screen insets). */
  get element(): HTMLElement {
    return this.panel;
  }

  /** Call once after `pipeline.prewarm()`: hides the rotate gizmo that was attached for shader compilation. */
  finishPrewarm(): void {
    this.rotateGizmo.dragging = false;
    this.rotateGizmo.axis = null;
    this.syncGizmo();
  }

  /** True while the inspector holds the XPBD rig (controllers paused); the host should not despawn it. */
  get holdsRig(): boolean {
    return this.held && this.opts.rigOwner() === 'free';
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.panel.classList.toggle('open', open);
    this.toggleBtn.classList.toggle('on', open);
    document.body.classList.toggle('fm-open', open);
    this.markerMesh.visible = open;
    if (open && this.isNarrow()) this.opts.labPanel?.classList.add('collapsed');
    if (open) claimBottomSheet('inspector');
    if (!open) this.endDrag();
    if (open) this.rebuildBody();
    this.syncGizmo();
  }

  // ---------------------------------------------------------------------------------------------
  // Host hooks

  /** A preset / scenario is starting: drop puppet-only state (locks, pins, Zero-G) but keep tuned constants. */
  onScenarioStart(): void {
    this.clearPuppetState();
    if (this.isOpen) this.rebuildBody();
  }

  /** Lab Reset: drop every inspector edit (constants, overrides, locks, pins). Call before the host re-applies its config. */
  resetAll(): void {
    this.clearPuppetState();
    this.resetXpbdConstants();
    this.xpbdMotorScaleOverride = null;
    for (const entry of this.opts.getActors()) entry.actor.activeRagdoll.resetTuning();
    this.verletOverrides.clear();
    this.targetCache.clear();
    if (this.isOpen) this.rebuildBody();
  }

  /** Re-apply sticky inspector overrides after the host rewrote actor/rig config from its own panel. */
  reapplyOverrides(): void {
    if (this.xpbdMotorScaleOverride !== null) this.opts.xpbdSim.config.motorScale = this.xpbdMotorScaleOverride;
    for (const [actor, ov] of this.verletOverrides) actor.configureRagdoll(ov);
  }

  /** Call once per fixed physics step, before the XPBD step. */
  stepFixed(): void {
    if (this.pelvisPinned && this.opts.rigOwner() !== 'off') {
      const pelvis = this.opts.xpbdSim.bodies[ARTICULATED_BODY.PELVIS];
      pelvis.kinematic = true;
      pelvis.vel.set(0, 0, 0);
      pelvis.angVel.set(0, 0, 0);
    }
    // A Verlet actor that stood up / was reset mid-drag drops the pin: re-ragdoll it while still held.
    if (this.dragging && this.dragVerletActor && !this.dragVerletActor.ragdoll) {
      this.opts.ensureVerletRagdoll(this.dragVerletActor);
      this.dragVerletActor.setJointPin(this.dragVerletJoint, this.dragTarget.clone().add(this.dragOffset));
    }
  }

  /** Call every render frame: marker, tether, gizmo, live readout and live slider values. */
  updateVisuals(): void {
    this.frameNo++;
    if (!this.isOpen) {
      this.markerMesh.visible = false;
      this.tetherLine.visible = false;
      return;
    }
    const xpbdOn = this.opts.rigOwner() !== 'off';

    if (this.selectedTarget === 'xpbd') {
      const sim = this.opts.xpbdSim;
      const bodyIdx = this.selectedBodyIndex();
      const b = sim.bodies[bodyIdx];
      this.markerMesh.visible = xpbdOn;
      this.markerMesh.position.copy(b.pos);

      const pin = sim.pins[3];
      if (pin.active && xpbdOn) {
        const pb = sim.bodies[pin.bodyIndex];
        this.vTmp.copy(pin.localAnchor).applyQuaternion(pb.quat).add(pb.pos);
        this.setTether(this.vTmp, pin.worldTarget);
      } else {
        this.tetherLine.visible = false;
      }
      this.updateGizmoPose();

      if (this.selectedXpbdJoint >= 0) {
        const j = sim.joints[this.selectedXpbdJoint];
        const a = sim.bodies[j.parent];
        const c = sim.bodies[j.child];
        this.qTmp.copy(a.quat).invert().multiply(c.quat);
        this.euler.setFromQuaternion(this.qTmp, 'YXZ');
        this.liveEl.textContent =
          `Joint: ${j.name} (${j.kind}) · Child: ${c.bone} (${c.mass.toFixed(1)} kg)\n` +
          `Actual: P ${(this.euler.x * RAD2DEG).toFixed(1)}°  Y ${(this.euler.y * RAD2DEG).toFixed(1)}°  R ${(this.euler.z * RAD2DEG).toFixed(1)}°\n` +
          `Vel: ${c.frameVel.length().toFixed(2)} m/s · AngVel: ${c.frameAngVel.length().toFixed(2)} rad/s` +
          (pin.active ? ` · Pin: ${Math.round(pin.lastForce)} N` : '');
      } else {
        this.liveEl.textContent =
          `Root: pelvis (${b.mass.toFixed(1)} kg, total ${sim.totalMass.toFixed(1)} kg)\n` +
          `Pos: (${b.pos.x.toFixed(2)}, ${b.pos.y.toFixed(2)}, ${b.pos.z.toFixed(2)}) · Kin: ${b.kinematic}`;
      }
      if (!xpbdOn) this.liveEl.textContent = 'XPBD dummy is not spawned. Edit a motor value or press Spawn puppet.';
    } else {
      const entry = this.selectedEntry();
      if (entry) {
        entry.actor.getJointPosition(this.selectedVerletJoint, this.vTmp);
        this.markerMesh.visible = true;
        this.markerMesh.position.copy(this.vTmp);
        if (this.dragging && this.dragVerletActor === entry.actor) {
          entry.actor.getJointPosition(this.dragVerletJoint, this.vTmp2);
          this.setTether(this.vTmp2, this.vTmp.copy(this.dragTarget).add(this.dragOffset));
        } else {
          this.tetherLine.visible = false;
        }
        entry.actor.getJointPosition(this.selectedVerletJoint, this.vTmp);
        const tel = entry.actor.getRagdollTelemetry();
        this.liveEl.textContent =
          `${entry.label} · Joint: ${VERLET_JOINT_NAMES[this.selectedVerletJoint]}\n` +
          `Ragdoll: ${entry.actor.ragdoll} · Mode: ${tel.mode} · Tone: ${(tel.muscleTone * 100).toFixed(0)}%\n` +
          `Integrity: ${(entry.actor.activeRagdoll.jointIntegrity[this.selectedVerletJoint] * 100).toFixed(0)}% · ` +
          `Pos: (${this.vTmp.x.toFixed(2)}, ${this.vTmp.y.toFixed(2)}, ${this.vTmp.z.toFixed(2)})`;
      } else {
        // Selected actor disappeared (crowd count lowered): fall back to the XPBD dummy.
        this.missingNote = 'The selected crowd actor was hidden (crowd count lowered); switched to the XPBD dummy.';
        this.selectedTarget = 'xpbd';
        this.rebuildBody();
      }
    }

    // Owner banner + live slider values (a few times a second)
    if (this.frameNo % 6 === 0) {
      this.refreshOwner();
      const now = performance.now();
      for (const s of this.sliders) {
        if (s.busy || now - s.lastInput < 600) continue;
        const v = s.get();
        if (!Number.isFinite(v)) continue;
        s.inp.value = String(v);
        s.valSpan.textContent = `${v.toFixed(s.dec)}${s.unit}`;
      }
    }
  }

  /** Export the XPBD rig's constants and every visible Verlet actor's tuning as JSON (version 2). */
  exportTuningJson(): string {
    const sim = this.opts.xpbdSim;
    return JSON.stringify(
      {
        version: 2,
        config: sim.config,
        bodies: sim.bodies.map((b) => ({ bone: b.bone, mass: Number(b.mass.toFixed(2)), kinematic: b.kinematic })),
        joints: sim.joints.map((j, i) => {
          const m = sim.motors[i];
          const deg = this.targetDeg(i);
          return {
            name: j.name,
            kind: j.kind,
            minDeg: Number((j.minAngle * RAD2DEG).toFixed(1)),
            maxDeg: Number((j.maxAngle * RAD2DEG).toFixed(1)),
            swingMaxDeg: Number((j.swingMax * RAD2DEG).toFixed(1)),
            limitCompliance: j.limitCompliance,
            motorCompliance: j.motorCompliance,
            strength: Number(m.strength.toFixed(3)),
            damping: Number(m.damping.toFixed(3)),
            maxTorque: Number(m.maxTorque.toFixed(1)),
            targetDeg: deg.map((d) => Number(d.toFixed(1))),
          };
        }),
        verlet: this.opts.getActors().map((e) => {
          const ar = e.actor.activeRagdoll;
          return {
            id: e.id,
            config: { ...ar.config },
            muscleWeights: Array.from(ar.muscleWeights, (w) => Number(w.toFixed(3))),
            hinges: ar.hingeLimits.map((h) => ({
              minDeg: Number((h.minAngle * RAD2DEG).toFixed(1)),
              maxDeg: Number((h.maxAngle * RAD2DEG).toFixed(1)),
              softDeg: Number((h.softMargin * RAD2DEG).toFixed(1)),
            })),
            cones: ar.coneLimits.map((c) => ({
              maxDeg: Number((c.maxAngle * RAD2DEG).toFixed(1)),
              softDeg: Number((c.softMargin * RAD2DEG).toFixed(1)),
            })),
          };
        }),
      },
      null,
      2,
    );
  }

  /**
   * Apply a tuning JSON produced by {@link exportTuningJson} (version 1 = XPBD only, or 2).
   * Motor values take the XPBD rig over (controllers would overwrite them). Returns a short summary.
   */
  importTuningJson(json: string): string {
    const data = JSON.parse(json) as {
      config?: Partial<Record<'gravity' | 'friction' | 'substeps' | 'motorScale' | 'dampingScale', number>>;
      bodies?: { bone: string; mass?: number; kinematic?: boolean }[];
      joints?: {
        name: string; minDeg?: number; maxDeg?: number; swingMaxDeg?: number; limitCompliance?: number;
        motorCompliance?: number; strength?: number; damping?: number; maxTorque?: number; targetDeg?: number[];
      }[];
      verlet?: {
        id: string; config?: Partial<ActiveRagdollConfig>; muscleWeights?: number[];
        hinges?: { minDeg: number; maxDeg: number; softDeg: number }[]; cones?: { maxDeg: number; softDeg: number }[];
      }[];
    };
    const sim = this.opts.xpbdSim;
    let joints = 0;
    let actors = 0;
    if (data.joints?.length || data.bodies?.length) this.takeOver();
    const cfg = data.config;
    if (cfg) {
      if (Number.isFinite(cfg.gravity)) sim.config.gravity = cfg.gravity!;
      if (Number.isFinite(cfg.friction)) sim.config.friction = cfg.friction!;
      if (Number.isFinite(cfg.substeps)) sim.config.substeps = Math.max(1, Math.round(cfg.substeps!));
      if (Number.isFinite(cfg.dampingScale)) sim.config.dampingScale = cfg.dampingScale!;
      if (Number.isFinite(cfg.motorScale)) {
        this.xpbdMotorScaleOverride = cfg.motorScale!;
        sim.config.motorScale = cfg.motorScale!;
      }
    }
    for (const b of data.bodies ?? []) {
      const i = sim.bodies.findIndex((x) => x.bone === b.bone);
      if (i < 0) continue;
      if (Number.isFinite(b.mass)) sim.setBodyMass(i, b.mass!);
      if (typeof b.kinematic === 'boolean') sim.bodies[i].kinematic = b.kinematic;
    }
    for (const jd of data.joints ?? []) {
      const i = sim.joints.findIndex((x) => x.name === jd.name);
      if (i < 0) continue;
      joints++;
      const patch: Parameters<ArticulatedHumanoid['setJointConstants']>[1] = {};
      if (Number.isFinite(jd.minDeg)) patch.minAngle = jd.minDeg! * DEG2RAD;
      if (Number.isFinite(jd.maxDeg)) patch.maxAngle = jd.maxDeg! * DEG2RAD;
      if (Number.isFinite(jd.swingMaxDeg)) patch.swingMax = jd.swingMaxDeg! * DEG2RAD;
      if (Number.isFinite(jd.limitCompliance)) patch.limitCompliance = jd.limitCompliance;
      if (Number.isFinite(jd.motorCompliance)) patch.motorCompliance = jd.motorCompliance;
      if (Number.isFinite(jd.maxTorque)) patch.defaultMaxTorque = jd.maxTorque;
      sim.setJointConstants(i, patch);
      const m = sim.motors[i];
      if (Number.isFinite(jd.strength)) m.strength = THREE.MathUtils.clamp(jd.strength!, 0, 1);
      if (Number.isFinite(jd.damping)) m.damping = THREE.MathUtils.clamp(jd.damping!, 0, 1);
      if (jd.targetDeg?.length === 3) this.setTargetDeg(i, [jd.targetDeg[0], jd.targetDeg[1], jd.targetDeg[2]]);
    }
    const byId = new Map(this.opts.getActors().map((e) => [e.id, e.actor]));
    for (const vd of data.verlet ?? []) {
      const actor = byId.get(vd.id);
      if (!actor) continue;
      actors++;
      const ar = actor.activeRagdoll;
      if (vd.config) {
        const { mode, ...rest } = vd.config;
        if (mode) actor.setRagdollMode(mode);
        this.setVerlet(actor, rest);
      }
      vd.muscleWeights?.forEach((w, i) => ar.setMuscleWeight(i, w));
      vd.hinges?.forEach((h, i) => ar.setHingeLimit(i, { minAngle: h.minDeg * DEG2RAD, maxAngle: h.maxDeg * DEG2RAD, softMargin: h.softDeg * DEG2RAD }));
      vd.cones?.forEach((c, i) => ar.setConeLimit(i, { maxAngle: c.maxDeg * DEG2RAD, softMargin: c.softDeg * DEG2RAD }));
    }
    if (this.isOpen) this.rebuildBody();
    return `Loaded ${joints} XPBD joints, ${actors} Verlet actors`;
  }

  // ---------------------------------------------------------------------------------------------
  // State helpers

  private isNarrow(): boolean {
    return innerWidth <= 720;
  }

  private selectedEntry(): InspectorActorEntry | undefined {
    return this.opts.getActors().find((a) => a.id === this.selectedTarget);
  }

  private selectedBodyIndex(): number {
    return this.selectedXpbdJoint < 0 ? ARTICULATED_BODY.PELVIS : this.opts.xpbdSim.joints[this.selectedXpbdJoint].child;
  }

  /**
   * Make sure inspector edits to XPBD motors stick: spawn the puppet if the dummy is off, or pause the
   * running controller while keeping the body where it is (motors switched to hold the current pose).
   */
  private takeOver(): void {
    const owner = this.opts.rigOwner();
    if (owner === 'off') {
      this.opts.takeOverXpbd({ keepPose: false, suspendPelvis: this.pelvisPinned });
    } else if (owner !== 'free') {
      this.opts.takeOverXpbd({ keepPose: true, suspendPelvis: this.pelvisPinned });
      // Pins a controller left (grab, carried, handcuffed…) would freeze the puppet to old targets.
      releaseControllerPins(this.opts.xpbdSim);
      this.opts.xpbdSim.holdCurrentPose();
      this.targetCache.clear();
    }
    this.held = true;
    this.refreshOwner();
  }

  private clearPuppetState(): void {
    const sim = this.opts.xpbdSim;
    this.endDrag();
    this.pelvisPinned = false;
    for (const b of sim.bodies) b.kinematic = false;
    sim.clearPin(3);
    if (this.zeroG) {
      sim.config.gravity = this.savedGravity;
      this.zeroG = false;
    }
    for (const e of this.opts.getActors()) e.actor.setJointPin(0, null);
    this.held = false;
    this.gizmoOn = false;
    this.syncGizmo();
  }

  private resetJointDefaults(i: number): void {
    const sim = this.opts.xpbdSim;
    const def = this.defaultJoints[i];
    sim.setJointConstants(i, def);
    const m = sim.motors[i];
    m.strength = 0.45;
    m.damping = 0.25;
    m.targetQuat.identity();
    m.worldSpace = false;
    m.driveParentWorld = false;
    this.targetCache.delete(i);
    const child = sim.joints[i].child;
    sim.setBodyMass(child, this.defaultMasses[child]);
    sim.bodies[child].kinematic = false;
  }

  private resetXpbdConstants(): void {
    const sim = this.opts.xpbdSim;
    sim.setBodyMass(ARTICULATED_BODY.PELVIS, this.defaultMasses[ARTICULATED_BODY.PELVIS]);
    for (let i = 0; i < sim.bodies.length; i++) sim.bodies[i].kinematic = false;
    for (let i = 0; i < sim.joints.length; i++) this.resetJointDefaults(i);
    sim.config.gravity = this.defaultConfig.gravity;
    sim.config.friction = this.defaultConfig.friction;
    sim.config.substeps = this.defaultConfig.substeps;
    sim.config.dampingScale = this.defaultConfig.dampingScale;
    this.savedGravity = this.defaultConfig.gravity;
    this.zeroG = false;
    this.pelvisPinned = false;
    sim.clearAllPins();
  }

  private setVerlet(actor: CharacterActor, patch: VerletOverride): void {
    actor.configureRagdoll(patch);
    const ov = this.verletOverrides.get(actor) ?? {};
    Object.assign(ov, patch);
    this.verletOverrides.set(actor, ov);
  }

  private targetDeg(ji: number): [number, number, number] {
    const m = this.opts.xpbdSim.motors[ji];
    const c = this.targetCache.get(ji);
    if (c && !m.worldSpace && Math.abs(c.q.dot(m.targetQuat)) > 0.99999) return c.deg;
    // Parent-relative, the frame `setTargetDeg` writes, even when a controller left a world-space target.
    this.euler.setFromQuaternion(motorTargetLocalQuat(this.opts.xpbdSim, ji, this.qTmp), 'YXZ');
    return [this.euler.x * RAD2DEG, this.euler.y * RAD2DEG, this.euler.z * RAD2DEG];
  }

  private setTargetDeg(ji: number, deg: [number, number, number]): void {
    const m = this.opts.xpbdSim.motors[ji];
    m.worldSpace = false;
    m.driveParentWorld = false;
    m.targetQuat.setFromEuler(this.euler.set(deg[0] * DEG2RAD, deg[1] * DEG2RAD, deg[2] * DEG2RAD, 'YXZ'));
    this.targetCache.set(ji, { deg: [...deg] as [number, number, number], q: m.targetQuat.clone() });
  }

  private setTether(a: THREE.Vector3, b: THREE.Vector3): void {
    this.tetherPositions[0] = a.x;
    this.tetherPositions[1] = a.y;
    this.tetherPositions[2] = a.z;
    this.tetherPositions[3] = b.x;
    this.tetherPositions[4] = b.y;
    this.tetherPositions[5] = b.z;
    this.tetherLine.geometry.attributes.position.needsUpdate = true;
    this.tetherLine.visible = true;
  }

  private ownerText(): { key: string; cls: string; text: string } {
    const owner = this.opts.rigOwner();
    if (owner === 'off') return { key: 'off', cls: 'off', text: 'XPBD dummy not spawned. Editing a motor value spawns a puppet.' };
    if (owner === 'free') {
      return this.held
        ? { key: 'held', cls: 'held', text: 'Inspector holds the rig: presets are paused, every edit sticks. Trigger a preset to hand it back.' }
        : { key: 'free', cls: 'off', text: 'Free simulation (no controller): edits stick.' };
    }
    const name = owner === 'dms' ? 'DMS supervisor' : owner === 'hybrid' ? 'Hybrid tracker' : 'Learned policy';
    return {
      key: owner,
      cls: 'ctl',
      text: `${name} owns the rig and rewrites motor strength, torque, damping and targets every step. Editing any motor value takes the rig over (pauses it, keeps the pose). Limits and masses apply without taking over.`,
    };
  }

  private refreshOwner(): void {
    if (!this.ownerEl) return;
    const o = this.ownerText();
    if (o.key === this.lastOwnerKey) return;
    this.lastOwnerKey = o.key;
    this.ownerEl.className = `fm-owner ${o.cls}`;
    this.ownerEl.textContent = o.text;
  }

  // ---------------------------------------------------------------------------------------------
  // Gizmo

  private syncGizmo(): void {
    const show =
      this.isOpen && this.gizmoOn && this.selectedTarget === 'xpbd' && this.selectedXpbdJoint >= 0 && this.opts.rigOwner() !== 'off';
    this.gizmoDragging = applyGizmoVisibility(this.rotateGizmo, this.opts.controls, show, this.gizmoDragging);
    // A limb drag still owns the camera.
    if (this.dragging) this.opts.controls.enabled = false;
    if (show) this.updateGizmoPose(true);
  }

  private updateGizmoPose(force = false): void {
    if (!this.rotateGizmo.enabled) return;
    if (this.gizmoDragging && !force) {
      // Keep the user's rotation; just follow the joint's position.
      this.jointWorldAnchor(this.gizmoProxy.position);
      return;
    }
    const sim = this.opts.xpbdSim;
    this.jointWorldAnchor(this.gizmoProxy.position);
    // Show the commanded world orientation (parent × target, or the target itself for a world-space
    // motor), so the gizmo rotates the target directly.
    motorTargetWorldQuat(sim, this.selectedXpbdJoint, this.gizmoProxy.quaternion);
    this.gizmoProxy.updateMatrixWorld(true);
  }

  private jointWorldAnchor(out: THREE.Vector3): THREE.Vector3 {
    const sim = this.opts.xpbdSim;
    const j = sim.joints[this.selectedXpbdJoint];
    const a = sim.bodies[j.parent];
    return out.copy(j.localAnchorA).applyQuaternion(a.quat).add(a.pos);
  }

  private onGizmoRotate(): void {
    if (!this.gizmoDragging || this.selectedXpbdJoint < 0) return;
    this.takeOver();
    const sim = this.opts.xpbdSim;
    const ji = this.selectedXpbdJoint;
    const parent = sim.bodies[sim.joints[ji].parent];
    this.qTmp.copy(parent.quat).invert().multiply(this.gizmoProxy.quaternion).normalize();
    this.euler.setFromQuaternion(this.qTmp, 'YXZ');
    this.setTargetDeg(ji, [this.euler.x * RAD2DEG, this.euler.y * RAD2DEG, this.euler.z * RAD2DEG]);
  }

  // ---------------------------------------------------------------------------------------------
  // UI building

  private addSection(label: string): void {
    const d = document.createElement('div');
    d.className = 'fm-sec';
    d.textContent = label;
    this.bodyEl.appendChild(d);
  }

  private addNote(text: string): void {
    const d = document.createElement('div');
    d.className = 'fm-note';
    d.textContent = text;
    this.bodyEl.appendChild(d);
  }

  /**
   * A slider bound to a live getter: it refreshes while the sim changes the value (unless the user is
   * touching it). `set` may return the value actually applied (e.g. after clamping) to show instead.
   */
  private addSlider(spec: {
    label: string; min: number; max: number; step: number; unit?: string;
    get: () => number; set: (v: number) => number | void; overridden?: boolean;
  }): void {
    const unit = spec.unit ?? '';
    const row = document.createElement('div');
    row.className = spec.overridden ? 'fm-row ovr' : 'fm-row';
    const dec = spec.step >= 1 ? 0 : spec.step >= 0.1 ? 1 : spec.step >= 0.01 ? 2 : 4;
    const lbl = document.createElement('label');
    const nameSpan = document.createElement('span');
    nameSpan.textContent = spec.label;
    const valSpan = document.createElement('span');
    valSpan.className = 'val';
    const v0 = spec.get();
    valSpan.textContent = `${v0.toFixed(dec)}${unit}`;
    lbl.append(nameSpan, valSpan);

    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(spec.min);
    inp.max = String(spec.max);
    inp.step = String(spec.step);
    inp.value = String(v0);
    const binding: SliderBinding = { inp, valSpan, dec, unit, get: spec.get, busy: false, lastInput: 0 };
    inp.addEventListener('pointerdown', () => { binding.busy = true; });
    const release = () => { binding.busy = false; };
    inp.addEventListener('pointerup', release);
    inp.addEventListener('pointercancel', release);
    inp.addEventListener('blur', release);
    inp.addEventListener('input', () => {
      binding.lastInput = performance.now();
      const applied = spec.set(Number(inp.value));
      const v = typeof applied === 'number' ? applied : Number(inp.value);
      if (typeof applied === 'number') inp.value = String(applied);
      valSpan.textContent = `${v.toFixed(dec)}${unit}`;
      if (spec.overridden === false) row.classList.add('ovr');
    });
    this.sliders.push(binding);
    row.append(lbl, inp);
    this.bodyEl.appendChild(row);
  }

  private addCheckbox(label: string, checked: boolean, onChange: (v: boolean) => void): void {
    const row = document.createElement('label');
    row.className = 'fm-chk';
    const span = document.createElement('span');
    span.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = checked;
    inp.addEventListener('change', () => onChange(inp.checked));
    row.append(span, inp);
    this.bodyEl.appendChild(row);
  }

  private addSelect(label: string, value: string, options: { value: string; label: string }[], onChange: (v: string) => void): void {
    const row = document.createElement('div');
    row.className = 'fm-row';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    const sel = document.createElement('select');
    for (const o of options) {
      const opt = document.createElement('option');
      opt.value = o.value;
      opt.textContent = o.label;
      if (o.value === value) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => onChange(sel.value));
    row.append(lbl, sel);
    this.bodyEl.appendChild(row);
  }

  private addButtons(buttons: { label: string; onClick: () => void; on?: boolean }[]): void {
    const row = document.createElement('div');
    row.className = 'fm-btns';
    for (const spec of buttons) {
      const b = document.createElement('button');
      b.textContent = spec.label;
      if (spec.on) b.classList.add('on');
      b.addEventListener('click', spec.onClick);
      row.appendChild(b);
    }
    this.bodyEl.appendChild(row);
  }

  private rebuildBody(): void {
    const scrollTop = this.bodyEl.scrollTop;
    this.bodyEl.innerHTML = '';
    this.sliders = [];
    this.ownerEl = null;
    this.lastOwnerKey = '';

    this.addSection('Selected Ragdoll');
    const actorOpts = [
      { value: 'xpbd', label: 'XPBD Articulated Dummy (15-body / 14-joint)' },
      ...this.opts.getActors().map((a) => ({ value: a.id, label: `Verlet — ${a.label}` })),
    ];
    this.addSelect('Ragdoll target', this.selectedTarget, actorOpts, (v) => {
      this.endDrag();
      this.selectedTarget = v;
      this.missingNote = '';
      this.rebuildBody();
    });
    if (this.missingNote) this.addNote(this.missingNote);
    this.bodyEl.appendChild(this.liveEl);

    // Tool selector (touch has no Shift/Alt, so these are the primary way to pick and drag)
    const seg = document.createElement('div');
    seg.className = 'fm-seg';
    for (const [tool, label] of [['orbit', 'Orbit'], ['select', 'Select'], ['drag', 'Drag']] as const) {
      const b = document.createElement('button');
      b.textContent = label;
      b.classList.toggle('on', this.tool === tool);
      b.addEventListener('click', () => {
        this.tool = tool;
        this.rebuildBody();
      });
      seg.appendChild(b);
    }
    this.bodyEl.appendChild(seg);

    this.addCheckbox('Sticky pin (XPBD limb stays pinned after release)', this.stickyPin, (v) => {
      this.stickyPin = v;
      if (!v) this.opts.xpbdSim.clearPin(3);
    });
    this.addCheckbox('Hold pose after drag (XPBD motors keep the dragged pose)', this.holdPoseOnRelease, (v) => {
      this.holdPoseOnRelease = v;
    });

    if (this.selectedTarget === 'xpbd') this.buildXpbdControls();
    else this.buildVerletControls();

    this.bodyEl.scrollTop = scrollTop;
    this.syncGizmo();
  }

  private buildXpbdControls(): void {
    const sim = this.opts.xpbdSim;
    this.ownerEl = document.createElement('div');
    this.bodyEl.appendChild(this.ownerEl);
    this.refreshOwner();

    const owner = this.opts.rigOwner();
    this.addButtons([
      {
        label: owner === 'off' ? 'Spawn puppet' : this.held ? 'Holding rig' : 'Take over rig',
        on: this.held && owner === 'free',
        onClick: () => {
          this.takeOver();
          this.rebuildBody();
        },
      },
      {
        label: this.pelvisPinned ? 'Unpin pelvis' : 'Pin pelvis (air)',
        on: this.pelvisPinned,
        onClick: () => {
          this.pelvisPinned = !this.pelvisPinned;
          if (this.pelvisPinned) {
            const wasOff = this.opts.rigOwner() === 'off';
            this.takeOver();
            if (!wasOff) this.opts.takeOverXpbd({ keepPose: true, suspendPelvis: true });
          } else {
            sim.bodies[ARTICULATED_BODY.PELVIS].kinematic = false;
          }
          this.rebuildBody();
        },
      },
      { label: 'Release pins', onClick: () => sim.clearAllPins() },
      {
        label: 'Zero-G',
        on: this.zeroG,
        onClick: () => {
          if (this.zeroG) {
            sim.config.gravity = this.savedGravity;
          } else {
            this.savedGravity = sim.config.gravity;
            sim.config.gravity = 0;
          }
          this.zeroG = !this.zeroG;
          this.rebuildBody();
        },
      },
      {
        label: 'Hold current pose',
        onClick: () => {
          this.takeOver();
          sim.holdCurrentPose();
          this.targetCache.clear();
          this.rebuildBody();
        },
      },
      {
        label: 'Rotate gizmo',
        on: this.gizmoOn,
        onClick: () => {
          this.gizmoOn = !this.gizmoOn;
          if (this.gizmoOn && this.selectedXpbdJoint < 0) this.selectedXpbdJoint = 4;
          this.rebuildBody();
        },
      },
    ]);

    this.addSection('Element (Joint / Body)');
    const elemOpts = [
      { value: '-1', label: 'Root — pelvis (body)' },
      ...sim.joints.map((j, i) => ({ value: String(i), label: `Joint ${i}: ${j.name} (${j.kind}) → ${sim.bodies[j.child].bone}` })),
    ];
    this.addSelect('Inspect element', String(this.selectedXpbdJoint), elemOpts, (v) => {
      this.selectedXpbdJoint = Number(v);
      this.rebuildBody();
    });

    const bodyIdx = this.selectedBodyIndex();
    const body = sim.bodies[bodyIdx];

    if (this.selectedXpbdJoint >= 0) {
      const ji = this.selectedXpbdJoint;
      const j = sim.joints[ji];
      const m = sim.motors[ji];
      const axisSlider = (label: string, axis: 0 | 1 | 2) =>
        this.addSlider({
          label, min: -180, max: 180, step: 1, unit: '°',
          get: () => this.targetDeg(ji)[axis],
          set: (v) => {
            this.takeOver();
            const deg = this.targetDeg(ji);
            const next: [number, number, number] = [deg[0], deg[1], deg[2]];
            next[axis] = v;
            this.setTargetDeg(ji, next);
          },
        });

      this.addSection(`Manual Limb Target (${j.name})`);
      axisSlider('Target Pitch (X)', 0);
      axisSlider('Target Yaw (Y)', 1);
      axisSlider('Target Roll (Z)', 2);

      this.addSection(`Motor Constants (${j.name})`);
      this.addSlider({ label: 'Motor strength', min: 0, max: 1, step: 0.02, get: () => m.strength, set: (v) => { this.takeOver(); m.strength = v; } });
      this.addSlider({
        label: 'Max torque', min: 0, max: 450, step: 5, unit: ' N·m',
        get: () => m.maxTorque,
        set: (v) => { this.takeOver(); sim.setJointConstants(ji, { defaultMaxTorque: v }); },
      });
      this.addSlider({ label: 'Motor damping', min: 0, max: 1, step: 0.02, get: () => m.damping, set: (v) => { this.takeOver(); m.damping = v; } });
      this.addSlider({
        label: 'Motor compliance', min: 0.0002, max: 0.04, step: 0.0002,
        get: () => j.motorCompliance,
        set: (v) => { sim.setJointConstants(ji, { motorCompliance: v }); },
      });

      this.addSection(`Anatomical Limits (${j.kind})`);
      this.addSlider({
        label: j.kind === 'hinge' ? 'Min angle' : 'Min twist', min: -180, max: 180, step: 1, unit: '°',
        get: () => j.minAngle * RAD2DEG,
        set: (v) => { sim.setJointConstants(ji, { minAngle: v * DEG2RAD }); return j.minAngle * RAD2DEG; },
      });
      this.addSlider({
        label: j.kind === 'hinge' ? 'Max angle' : 'Max twist', min: -180, max: 180, step: 1, unit: '°',
        get: () => j.maxAngle * RAD2DEG,
        set: (v) => { sim.setJointConstants(ji, { maxAngle: v * DEG2RAD }); return j.maxAngle * RAD2DEG; },
      });
      this.addNote('Min and max stay ordered: dragging one past the other pushes the other along.');
      if (j.kind === 'swingTwist') {
        this.addSlider({
          label: 'Swing cone max', min: 0, max: 170, step: 1, unit: '°',
          get: () => j.swingMax * RAD2DEG,
          set: (v) => { sim.setJointConstants(ji, { swingMax: v * DEG2RAD }); },
        });
      }
      this.addSlider({
        label: 'Limit compliance', min: 0.0001, max: 0.02, step: 0.0001,
        get: () => j.limitCompliance,
        set: (v) => { sim.setJointConstants(ji, { limitCompliance: v }); },
      });
    }

    this.addSection(`Body Constants (${body.bone})`);
    this.addSlider({ label: 'Mass', min: 0.2, max: 40, step: 0.1, unit: ' kg', get: () => body.mass, set: (v) => { sim.setBodyMass(bodyIdx, v); } });
    this.addCheckbox(`Kinematic lock (${body.bone})`, body.kinematic, (v) => {
      if (v) this.takeOver();
      body.kinematic = v;
      if (bodyIdx === ARTICULATED_BODY.PELVIS) this.pelvisPinned = v;
    });

    this.addButtons([
      {
        label: `Nudge ${body.bone}`,
        onClick: () => {
          if (this.opts.rigOwner() === 'off') this.takeOver();
          sim.applyImpulseAtBody(bodyIdx, new THREE.Vector3(0, 8, 28));
        },
      },
      ...(this.selectedXpbdJoint >= 0
        ? [{
            label: 'Reset this joint',
            onClick: () => {
              this.resetJointDefaults(this.selectedXpbdJoint);
              this.rebuildBody();
            },
          }]
        : []),
      {
        label: 'Zero target pose',
        onClick: () => {
          this.takeOver();
          for (let i = 0; i < sim.motors.length; i++) this.setTargetDeg(i, [0, 0, 0]);
          this.rebuildBody();
        },
      },
      {
        label: 'Reset all constants',
        onClick: () => {
          this.resetXpbdConstants();
          this.xpbdMotorScaleOverride = null;
          this.targetCache.clear();
          this.opts.reapplyMainConfig();
          this.rebuildBody();
        },
      },
    ]);
    this.addTuningFileButtons();

    this.addSection('Global XPBD Solver Constants');
    this.addSlider({ label: 'Gravity', min: -20, max: 5, step: 0.2, unit: ' m/s²', get: () => sim.config.gravity, set: (v) => { sim.config.gravity = v; this.zeroG = false; this.savedGravity = v; } });
    this.addSlider({ label: 'Ground friction', min: 0, max: 1.5, step: 0.05, get: () => sim.config.friction, set: (v) => { sim.config.friction = v; } });
    this.addSlider({ label: 'Substeps / frame', min: 1, max: 10, step: 1, get: () => sim.config.substeps, set: (v) => { sim.config.substeps = Math.round(v); } });
    this.addSlider({
      label: 'Global motor scale', min: 0, max: 2, step: 0.05, unit: '×', overridden: this.xpbdMotorScaleOverride !== null,
      get: () => sim.config.motorScale,
      set: (v) => { this.xpbdMotorScaleOverride = v; sim.config.motorScale = v; },
    });
    this.addSlider({ label: 'Global damping scale', min: 0, max: 2, step: 0.05, unit: '×', get: () => sim.config.dampingScale, set: (v) => { sim.config.dampingScale = v; } });
  }

  private addTuningFileButtons(): void {
    this.addButtons([
      {
        label: 'Download tuning JSON',
        onClick: () => {
          const blob = new Blob([this.exportTuningJson()], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `fine-motor-tuning-${Date.now()}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
      },
      { label: 'Load tuning JSON', onClick: () => this.fileInput.click() },
    ]);
  }

  private async loadTuningFile(): Promise<void> {
    const file = this.fileInput.files?.[0];
    this.fileInput.value = '';
    if (!file) return;
    try {
      const msg = this.importTuningJson(await file.text());
      this.missingNote = msg;
    } catch (err) {
      this.missingNote = `Could not load tuning JSON: ${(err as Error).message}`;
    }
    this.rebuildBody();
  }

  private buildVerletControls(): void {
    const entry = this.selectedEntry();
    if (!entry) return;
    const actor = entry.actor;
    const ar = actor.activeRagdoll;
    const cfg = ar.config;
    const ov = this.verletOverrides.get(actor) ?? {};
    const ji = this.selectedVerletJoint;

    this.addSection('Verlet Joint');
    this.addSelect(
      'Joint (17 particles)',
      String(ji),
      VERLET_JOINT_NAMES.map((name, idx) => ({ value: String(idx), label: `${idx}: ${name}` })),
      (v) => {
        this.selectedVerletJoint = Number(v);
        this.rebuildBody();
      },
    );

    this.addButtons([
      {
        label: 'Nudge joint (+Z)',
        onClick: () => {
          this.opts.ensureVerletRagdoll(actor);
          actor.applyImpulseAtJoint(ji, new THREE.Vector3(0, 0.2, 1).normalize(), 8.5);
        },
      },
      {
        label: 'Nudge joint (+Y)',
        onClick: () => {
          this.opts.ensureVerletRagdoll(actor);
          actor.applyImpulseAtJoint(ji, new THREE.Vector3(0, 1, 0), 8.5);
        },
      },
      {
        label: 'Stand up',
        onClick: () => {
          this.endDrag();
          actor.standUp();
          this.opts.releaseVerletRagdoll?.(actor);
        },
      },
    ]);

    this.addSection(`Per-Joint Constants (${VERLET_JOINT_NAMES[ji]})`);
    this.addSlider({ label: 'Muscle weight', min: 0, max: 2, step: 0.05, get: () => ar.muscleWeights[ji], set: (v) => { ar.setMuscleWeight(ji, v); } });
    this.addSlider({
      label: 'Joint integrity', min: 0, max: 1, step: 0.02,
      get: () => ar.jointIntegrity[ji],
      set: (v) => { ar.setJointIntegrity(ji, v); },
    });
    const hi = VERLET_HINGE_OF[ji];
    if (hi !== undefined) {
      const h = () => ar.hingeLimits[hi];
      this.addSlider({ label: 'Hinge min bend', min: 0, max: 180, step: 1, unit: '°', get: () => h().minAngle * RAD2DEG, set: (v) => { ar.setHingeLimit(hi, { minAngle: v * DEG2RAD }); return h().minAngle * RAD2DEG; } });
      this.addSlider({ label: 'Hinge max bend', min: 0, max: 180, step: 1, unit: '°', get: () => h().maxAngle * RAD2DEG, set: (v) => { ar.setHingeLimit(hi, { maxAngle: v * DEG2RAD }); return h().maxAngle * RAD2DEG; } });
      this.addSlider({ label: 'Hinge soft margin', min: 0, max: 60, step: 1, unit: '°', get: () => h().softMargin * RAD2DEG, set: (v) => { ar.setHingeLimit(hi, { softMargin: v * DEG2RAD }); return h().softMargin * RAD2DEG; } });
    }
    const ci = VERLET_CONE_OF[ji];
    if (ci !== undefined) {
      const c = () => ar.coneLimits[ci];
      this.addSlider({ label: 'Cone half-angle', min: 3, max: 180, step: 1, unit: '°', get: () => c().maxAngle * RAD2DEG, set: (v) => { ar.setConeLimit(ci, { maxAngle: v * DEG2RAD }); return c().maxAngle * RAD2DEG; } });
      this.addSlider({ label: 'Cone soft margin', min: 0, max: 60, step: 1, unit: '°', get: () => c().softMargin * RAD2DEG, set: (v) => { ar.setConeLimit(ci, { softMargin: v * DEG2RAD }); return c().softMargin * RAD2DEG; } });
    }
    if (hi === undefined && ci === undefined) this.addNote('This joint has no hinge or cone limit; knees/elbows have hinges, spine/chest/neck have cones.');

    this.addSection(`Behaviour (${entry.label})`);
    this.addSelect(
      'Mode (the budget pool may switch crowd actors to simple)',
      cfg.mode,
      (['active', 'animated', 'bracing', 'limp', 'simple'] as RagdollMode[]).map((m) => ({ value: m, label: m })),
      (v) => actor.setRagdollMode(v as RagdollMode),
    );
    const toggle = (label: string, key: 'selfPreservation' | 'impactWeakening' | 'selfCollision' | 'softLimits' | 'neutralPosture' | 'rotationalImpacts') =>
      this.addCheckbox(`${label}${key in ov ? ' •' : ''}`, cfg[key], (v) => this.setVerlet(actor, { [key]: v }));
    toggle('Self-preservation (brace & tuck)', 'selfPreservation');
    toggle('Impact muscle weakening', 'impactWeakening');
    toggle('Self-collision separation', 'selfCollision');
    toggle('Soft joint limits', 'softLimits');
    toggle('Neutral posture (NBP)', 'neutralPosture');
    toggle('Rotational impacts', 'rotationalImpacts');

    this.addSection(`Whole-Actor Constants (${entry.label})`);
    const num = (label: string, key: keyof VerletOverride, min: number, max: number, step: number) =>
      this.addSlider({
        label, min, max, step, overridden: key in ov,
        get: () => cfg[key] as number,
        set: (v) => { this.setVerlet(actor, { [key]: v }); },
      });
    num('Muscle strength', 'muscleStrength', 0, 2.5, 0.05);
    num('Muscle damping', 'muscleDamping', 0, 1, 0.02);
    num('Neutral posture (NBP)', 'neutralPostureStrength', 0, 1, 0.02);
    num('Soft limit stiffness', 'softLimitStiffness', 0.05, 1, 0.05);
    num('Soft limit damping', 'softLimitDamping', 0, 0.85, 0.05);
    num('Animation blend', 'animationBlend', 0, 1, 0.05);
    num('Muscle recovery /s', 'muscleRecoveryRate', 0, 2, 0.05);
    num('Joint recovery /s', 'jointRecoveryRate', 0, 2, 0.05);

    this.addButtons([
      {
        label: 'Reset this actor',
        onClick: () => {
          ar.resetTuning();
          this.verletOverrides.delete(actor);
          this.opts.reapplyMainConfig();
          this.rebuildBody();
        },
      },
    ]);
    this.addTuningFileButtons();
  }

  // ---------------------------------------------------------------------------------------------
  // Picking & dragging

  private updateRayFromEvent(e: PointerEvent): void {
    const rect = this.opts.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.opts.camera);
  }

  /** Pick the limb the ray actually hits first (nearest the camera), and the point on it that was clicked. */
  private pickElement(): PickHit | null {
    const ray = this.raycaster.ray;
    let best: PickHit | null = null;

    if (this.opts.rigOwner() !== 'off') {
      const sim = this.opts.xpbdSim;
      for (let i = 0; i < sim.bodies.length; i++) {
        const b = sim.bodies[i];
        // Ray into the body's local frame, then ray vs its box (slightly padded for thin limbs)
        this.qTmp.copy(b.quat).invert();
        this.localRay.origin.copy(ray.origin).sub(b.pos).applyQuaternion(this.qTmp);
        this.localRay.direction.copy(ray.direction).applyQuaternion(this.qTmp);
        const pad = 0.015;
        this.box.min.set(-b.halfSize.x - pad, -b.halfSize.y - pad, -b.halfSize.z - pad);
        this.box.max.set(b.halfSize.x + pad, b.halfSize.y + pad, b.halfSize.z + pad);
        if (!this.localRay.intersectBox(this.box, this.vTmp)) continue;
        const t = this.vTmp.distanceTo(this.localRay.origin);
        if (best && t >= best.t) continue;
        best = { target: 'xpbd', index: i, point: this.vTmp.clone().applyQuaternion(b.quat).add(b.pos), t };
      }
    }

    const pa = new THREE.Vector3();
    const pb = new THREE.Vector3();
    const onRay = new THREE.Vector3();
    const onSeg = new THREE.Vector3();
    for (const entry of this.opts.getActors()) {
      if (!entry.actor.group.visible) continue;
      for (const [ja, jb, r] of VERLET_BONES) {
        entry.actor.getJointPosition(ja, pa);
        entry.actor.getJointPosition(jb, pb);
        const d2 = ray.distanceSqToSegment(pa, pb, onRay, onSeg);
        if (d2 > r * r) continue;
        const t = onRay.distanceTo(ray.origin);
        if (best && t >= best.t) continue;
        const segLen2 = pa.distanceToSquared(pb);
        const u = segLen2 > 1e-8 ? onSeg.distanceToSquared(pa) / segLen2 : 0;
        best = { target: entry.id, index: u < 0.25 ? ja : jb, point: onSeg.clone(), t };
      }
    }
    return best;
  }

  private bindPointerEvents(): void {
    const el = this.opts.domElement;

    el.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0 || this.rotateGizmo.dragging || this.gizmoDragging) return;
      // Gizmo handle under the pointer takes priority (TransformControls sets `axis` on hover/press).
      if (this.rotateGizmo.enabled && this.rotateGizmo.axis) return;
      const wantDrag = this.tool === 'drag' || e.shiftKey;
      const wantSelect = this.tool === 'select' || e.altKey || wantDrag;
      if (!wantSelect) return;

      this.updateRayFromEvent(e);
      const hit = this.pickElement();
      if (!hit) return;

      this.selectedTarget = hit.target;
      this.missingNote = '';
      if (hit.target === 'xpbd') {
        if (hit.index === ARTICULATED_BODY.PELVIS) this.selectedXpbdJoint = -1;
        else {
          const ji = this.opts.xpbdSim.joints.findIndex((j) => j.child === hit.index);
          if (ji >= 0) this.selectedXpbdJoint = ji;
        }
      } else {
        this.selectedVerletJoint = hit.index;
      }
      if (!this.isOpen) this.setOpen(true);
      else this.rebuildBody();

      if (!wantDrag) {
        e.preventDefault();
        return;
      }

      // Drag along a camera-facing plane through the clicked point
      this.opts.camera.getWorldDirection(this.camDir);
      this.dragPlane.setFromNormalAndCoplanarPoint(this.camDir.negate(), hit.point);
      this.dragTarget.copy(hit.point);
      this.dragging = true;
      this.opts.controls.enabled = false;

      if (hit.target === 'xpbd') {
        const sim = this.opts.xpbdSim;
        this.takeOver();
        const b = sim.bodies[hit.index];
        this.dragBodyIdx = hit.index;
        this.dragVerletActor = null;
        this.dragLocalAnchor.copy(hit.point).sub(b.pos).applyQuaternion(this.qTmp.copy(b.quat).invert());
        sim.setPin(3, this.dragBodyIdx, this.dragLocalAnchor, this.dragTarget, 1400, 0.0005, false);
      } else {
        const entry = this.opts.getActors().find((a) => a.id === hit.target);
        if (entry) {
          this.opts.ensureVerletRagdoll(entry.actor);
          this.dragVerletActor = entry.actor;
          this.dragVerletJoint = hit.index;
          this.dragBodyIdx = -1;
          // Keep the grab offset so the joint does not jump to the cursor
          entry.actor.getJointPosition(hit.index, this.dragOffset).sub(hit.point);
          entry.actor.setJointPin(hit.index, this.vTmp.copy(this.dragTarget).add(this.dragOffset));
        }
      }
      e.preventDefault();
    });

    window.addEventListener('pointermove', (e: PointerEvent) => {
      if (!this.dragging) return;
      this.updateRayFromEvent(e);
      if (!this.raycaster.ray.intersectPlane(this.dragPlane, this.dragTarget)) return;
      if (this.dragBodyIdx >= 0) {
        this.opts.xpbdSim.setPin(3, this.dragBodyIdx, this.dragLocalAnchor, this.dragTarget, 1400, 0.0005, false);
      } else if (this.dragVerletActor) {
        this.dragVerletActor.setJointPin(this.dragVerletJoint, this.vTmp.copy(this.dragTarget).add(this.dragOffset));
      }
    });

    window.addEventListener('pointerup', () => this.endDrag());
    window.addEventListener('pointercancel', () => this.endDrag());
  }

  private endDrag(): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.opts.controls.enabled = !this.gizmoDragging;
    if (this.dragBodyIdx >= 0) {
      if (!this.stickyPin) this.opts.xpbdSim.clearPin(3);
      if (this.holdPoseOnRelease) {
        this.opts.xpbdSim.holdCurrentPose();
        this.targetCache.clear();
      }
    }
    if (this.dragVerletActor) this.dragVerletActor.setJointPin(0, null);
    this.dragBodyIdx = -1;
    this.dragVerletActor = null;
    this.dragVerletJoint = -1;
  }
}
