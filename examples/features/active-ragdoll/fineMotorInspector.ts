/**
 * Fine Motor Inspector & Limb Puppeteer (`examples/features/active-ragdoll/fineMotorInspector.ts`):
 *
 * Floating right-hand inspector drawer + 3D limb drag/selection controller for the Active Ragdolls & DMS lab:
 *  - Select any ragdoll in the arena (XPBD 15-body articulated rig or any Verlet crowd/hero actor) via
 *    dropdown or Alt+Click in the 3D scene.
 *  - Inspect and tune every single constant of every element:
 *      * XPBD: per-joint target Pitch/Yaw/Roll (deg), Motor Strength, Max Torque (N·m), Motor Damping,
 *        Motor Compliance, Min/Max Angle limits, Swing Cone limit, Limit Compliance, child Body Mass (kg),
 *        Kinematic Lock, plus global Gravity / Friction / Substeps / Motor & Damping Scale.
 *      * Verlet: per-joint selection (all 17 particles) + full ActiveRagdollConfig tuning & per-joint impulse nudge.
 *  - Manual 3D limb puppeteering: Shift+Drag (or toggle Drag mode) on any limb to grab and move it in 3D space
 *    via a force-limited XPBD world pin (slot 3) or Verlet joint pull, with optional Sticky Pin and Pelvis
 *    Marionette Suspend (pin pelvis in mid-air to test limbs freely).
 */
import * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ARTICULATED_BODY,
  RAGDOLL_JOINTS,
  type ArticulatedHumanoid,
  type CharacterActor,
} from '../../../src/kits/characters/index';

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;

const VERLET_JOINT_NAMES: readonly string[] = [
  'PELVIS', 'SPINE', 'CHEST', 'NECK', 'HEAD',
  'L_SH', 'L_EL', 'L_HN', 'R_SH', 'R_EL', 'R_HN',
  'L_HP', 'L_KN', 'L_FT', 'R_HP', 'R_KN', 'R_FT',
];

export interface InspectorActorEntry {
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
  readonly getActors: () => readonly InspectorActorEntry[];
  readonly isXpbdActive: () => boolean;
  /** Spawn/enter standalone XPBD Fine Motor Puppet mode (disables DMS/Hybrid/Learned auto-overwrite). */
  readonly onEnterXpbdPuppet: (suspendPelvis: boolean) => void;
  /** Ensure a Verlet actor is in ragdoll mode when nudged/dragged. */
  readonly onEnsureVerletRagdoll: (actor: CharacterActor) => void;
}

interface JointBackup {
  minAngle: number;
  maxAngle: number;
  swingMax: number;
  limitCompliance: number;
  motorCompliance: number;
  defaultMaxTorque: number;
}

function injectStyles(): void {
  if (document.getElementById('fm-inspector-css')) return;
  const st = document.createElement('style');
  st.id = 'fm-inspector-css';
  st.textContent = `
    .fm-toggle-btn {
      position: fixed; z-index: 22; top: max(10px, env(safe-area-inset-top, 10px)); right: 10px;
      background: rgba(10, 15, 24, 0.86); backdrop-filter: blur(10px);
      border: 1px solid rgba(127, 216, 255, 0.35); color: #eef4fc;
      border-radius: 999px; padding: 6px 12px; font: 600 12px system-ui, sans-serif;
      cursor: pointer;
    }
    .fm-toggle-btn.on { background: #2674d8; border-color: #79beff; }
    .fm-panel {
      position: fixed; z-index: 21; top: 52px; right: 10px; bottom: 12px; width: 326px;
      display: none; flex-direction: column;
      background: rgba(10, 15, 26, 0.90); backdrop-filter: blur(14px);
      border: 1px solid rgba(127, 216, 255, 0.22); border-radius: 14px; overflow: hidden;
      color: #e8eef8; font: 12px/1.45 system-ui, -apple-system, sans-serif;
    }
    .fm-panel.open { display: flex; }
    .fm-head {
      padding: 12px 14px 8px; border-bottom: 1px solid rgba(255,255,255,0.1);
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .fm-head h2 { margin: 0; font-size: 14px; color: #7fd8ff; }
    .fm-hint { font-size: 11px; color: #93a6bd; padding: 6px 14px; background: rgba(255,255,255,0.03); border-bottom: 1px solid rgba(255,255,255,0.07); }
    .fm-body { flex: 1; overflow-y: auto; padding: 10px 14px 14px; overscroll-behavior: contain; }
    .fm-sec { margin: 12px 0 4px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.7px; color: #7fd8ff; }
    .fm-sec:first-child { margin-top: 0; }
    .fm-row { margin: 7px 0; }
    .fm-row label { display: flex; justify-content: space-between; gap: 8px; color: #d4e0ee; margin-bottom: 2px; }
    .fm-row .val { color: #7fd8ff; font-variant-numeric: tabular-nums; font-family: ui-monospace, monospace; font-size: 11px; }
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
    .fm-live {
      font: 11px/1.45 ui-monospace, monospace; color: #a5c4e4;
      background: rgba(0,0,0,0.35); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 7px; padding: 6px 8px; margin: 6px 0; white-space: pre-wrap;
    }
    @media (max-width: 720px) {
      .fm-panel { width: calc(100vw - 16px); right: 8px; top: auto; height: 48vh; }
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

  private isOpen = false;
  private selectedTarget = 'xpbd'; // 'xpbd' or Verlet actor id
  /** Selected XPBD element: `0..13` = joint index, `-1` = pelvis root body. */
  private selectedXpbdJoint = 4; // shoulderL by default
  /** Selected Verlet joint index `0..16`. */
  private selectedVerletJoint: number = RAGDOLL_JOINTS.L_HN;

  private dragMode = false;
  private stickyPin = false;
  private pelvisPinned = false;
  private dragging = false;
  private dragBodyIdx = -1;
  private dragVerletActor: CharacterActor | null = null;
  private dragVerletJoint = -1;
  private readonly dragPlane = new THREE.Plane();
  private readonly dragTarget = new THREE.Vector3();
  private readonly dragLocalAnchor = new THREE.Vector3();
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly camDir = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly vTmp = new THREE.Vector3();
  private readonly qTmp = new THREE.Quaternion();

  // Backups for Reset Constants
  private readonly defaultMasses: number[];
  private readonly defaultJoints: JointBackup[];

  // 3D visual gizmos (selected element marker + drag tether line)
  private readonly markerMesh: THREE.Mesh;
  private readonly tetherLine: THREE.Line;
  private readonly tetherPositions = new Float32Array(6);

  constructor(opts: FineMotorInspectorOptions) {
    this.opts = opts;
    injectStyles();

    this.defaultMasses = opts.xpbdSim.bodies.map((b) => b.mass);
    this.defaultJoints = opts.xpbdSim.joints.map((j) => ({
      minAngle: j.minAngle,
      maxAngle: j.maxAngle,
      swingMax: j.swingMax,
      limitCompliance: j.limitCompliance,
      motorCompliance: j.motorCompliance,
      defaultMaxTorque: j.defaultMaxTorque,
    }));

    // 3D selection & drag visual helpers
    this.markerMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 14, 12),
      new THREE.MeshBasicNodeMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, depthTest: false }),
    );
    this.markerMesh.renderOrder = 999;
    this.markerMesh.visible = false;
    opts.scene.add(this.markerMesh);

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.tetherPositions, 3));
    this.tetherLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicNodeMaterial({ color: 0xfacc15, depthTest: false }),
    );
    this.tetherLine.frustumCulled = false;
    this.tetherLine.renderOrder = 999;
    this.tetherLine.visible = false;
    opts.scene.add(this.tetherLine);

    // Top-right toggle pill
    this.toggleBtn = document.createElement('button');
    this.toggleBtn.className = 'fm-toggle-btn';
    this.toggleBtn.textContent = 'Fine Motor Inspector';
    this.toggleBtn.addEventListener('click', () => this.setOpen(!this.isOpen));
    document.body.appendChild(this.toggleBtn);

    // Right-hand inspector panel
    this.panel = document.createElement('div');
    this.panel.className = 'fm-panel';
    const head = document.createElement('div');
    head.className = 'fm-head';
    head.innerHTML = '<h2>Fine Motor & Limb Inspector</h2>';
    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕';
    closeBtn.style.cssText = 'background:none;border:none;color:#93a6bd;font-size:15px;cursor:pointer;';
    closeBtn.addEventListener('click', () => this.setOpen(false));
    head.appendChild(closeBtn);

    const hint = document.createElement('div');
    hint.className = 'fm-hint';
    hint.textContent = 'Shift+Drag (or Drag Mode) grabs any limb in 3D · Alt+Click selects a ragdoll/limb.';

    this.liveEl = document.createElement('div');
    this.liveEl.className = 'fm-live';
    this.liveEl.textContent = 'Ready';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'fm-body';

    this.panel.append(head, hint, this.bodyEl);
    document.body.appendChild(this.panel);

    this.rebuildBody();
    this.bindPointerEvents();
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.panel.classList.toggle('open', open);
    this.toggleBtn.classList.toggle('on', open);
    this.markerMesh.visible = open;
    if (open) this.rebuildBody();
  }

  /** Call once per fixed physics step (before or after stepping) to apply active Verlet drag pulls. */
  stepFixed(): void {
    if (this.dragging && this.dragVerletActor && this.dragVerletJoint >= 0) {
      this.dragVerletActor.getJointPosition(this.dragVerletJoint, this.vTmp);
      const pull = this.vTmp.subVectors(this.dragTarget, this.vTmp);
      const len = pull.length();
      if (len > 0.01) {
        pull.multiplyScalar(1 / len);
        this.dragVerletActor.applyImpulseAtJoint(this.dragVerletJoint, pull, Math.min(8, len * 9));
      }
    }
    if (this.pelvisPinned && this.opts.isXpbdActive()) {
      const pelvis = this.opts.xpbdSim.bodies[ARTICULATED_BODY.PELVIS];
      pelvis.kinematic = true;
      pelvis.vel.set(0, 0, 0);
      pelvis.angVel.set(0, 0, 0);
    }
  }

  /** Call every render frame to update the 3D selection marker, drag tether, and live readout. */
  updateVisuals(): void {
    if (!this.isOpen) {
      this.markerMesh.visible = false;
      this.tetherLine.visible = false;
      return;
    }

    if (this.selectedTarget === 'xpbd') {
      const sim = this.opts.xpbdSim;
      const bodyIdx = this.selectedXpbdJoint < 0 ? ARTICULATED_BODY.PELVIS : sim.joints[this.selectedXpbdJoint].child;
      const b = sim.bodies[bodyIdx];
      this.markerMesh.visible = this.opts.isXpbdActive();
      this.markerMesh.position.copy(b.pos);

      const pin = sim.pins[3];
      if (pin.active && this.opts.isXpbdActive()) {
        const pb = sim.bodies[pin.bodyIndex];
        this.vTmp.copy(pin.localAnchor).applyQuaternion(pb.quat).add(pb.pos);
        this.tetherPositions[0] = this.vTmp.x;
        this.tetherPositions[1] = this.vTmp.y;
        this.tetherPositions[2] = this.vTmp.z;
        this.tetherPositions[3] = pin.worldTarget.x;
        this.tetherPositions[4] = pin.worldTarget.y;
        this.tetherPositions[5] = pin.worldTarget.z;
        this.tetherLine.geometry.attributes.position.needsUpdate = true;
        this.tetherLine.visible = true;
      } else {
        this.tetherLine.visible = false;
      }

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
    } else {
      const entry = this.opts.getActors().find((a) => a.id === this.selectedTarget);
      if (entry) {
        entry.actor.getJointPosition(this.selectedVerletJoint, this.vTmp);
        this.markerMesh.visible = true;
        this.markerMesh.position.copy(this.vTmp);
        if (this.dragging && this.dragVerletActor === entry.actor) {
          this.tetherPositions[0] = this.vTmp.x;
          this.tetherPositions[1] = this.vTmp.y;
          this.tetherPositions[2] = this.vTmp.z;
          this.tetherPositions[3] = this.dragTarget.x;
          this.tetherPositions[4] = this.dragTarget.y;
          this.tetherPositions[5] = this.dragTarget.z;
          this.tetherLine.geometry.attributes.position.needsUpdate = true;
          this.tetherLine.visible = true;
        } else {
          this.tetherLine.visible = false;
        }
        const tel = entry.actor.getRagdollTelemetry();
        this.liveEl.textContent =
          `${entry.label} · Joint: ${VERLET_JOINT_NAMES[this.selectedVerletJoint]}\n` +
          `Ragdoll: ${entry.actor.ragdoll} · Mode: ${tel.mode} · Tone: ${(tel.muscleTone * 100).toFixed(0)}%\n` +
          `Joint Pos: (${this.vTmp.x.toFixed(2)}, ${this.vTmp.y.toFixed(2)}, ${this.vTmp.z.toFixed(2)})`;
      } else {
        this.markerMesh.visible = false;
        this.tetherLine.visible = false;
      }
    }
  }

  /** Export current fine-motor constants for the selected XPBD rig as JSON. */
  exportTuningJson(): string {
    const sim = this.opts.xpbdSim;
    return JSON.stringify(
      {
        config: sim.config,
        bodies: sim.bodies.map((b) => ({ bone: b.bone, mass: Number(b.mass.toFixed(2)), kinematic: b.kinematic })),
        joints: sim.joints.map((j, i) => {
          const m = sim.motors[i];
          const e = new THREE.Euler().setFromQuaternion(m.targetQuat, 'YXZ');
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
            targetDeg: [
              Number((e.x * RAD2DEG).toFixed(1)),
              Number((e.y * RAD2DEG).toFixed(1)),
              Number((e.z * RAD2DEG).toFixed(1)),
            ],
          };
        }),
      },
      null,
      2,
    );
  }

  private addSection(label: string): void {
    const d = document.createElement('div');
    d.className = 'fm-sec';
    d.textContent = label;
    this.bodyEl.appendChild(d);
  }

  private addSlider(
    label: string,
    min: number,
    max: number,
    step: number,
    value: number,
    unit: string,
    onChange: (v: number) => void,
  ): void {
    const row = document.createElement('div');
    row.className = 'fm-row';
    const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 4;
    const lbl = document.createElement('label');
    const nameSpan = document.createElement('span');
    nameSpan.textContent = label;
    const valSpan = document.createElement('span');
    valSpan.className = 'val';
    valSpan.textContent = `${value.toFixed(dec)}${unit}`;
    lbl.append(nameSpan, valSpan);

    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(value);
    inp.addEventListener('input', () => {
      const v = Number(inp.value);
      valSpan.textContent = `${v.toFixed(dec)}${unit}`;
      onChange(v);
    });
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

  private rebuildBody(): void {
    this.bodyEl.innerHTML = '';

    // 1. Ragdoll target selector
    this.addSection('Selected Ragdoll');
    const actorOpts = [
      { value: 'xpbd', label: 'XPBD Articulated Dummy (15-body / 14-joint)' },
      ...this.opts.getActors().map((a) => ({ value: a.id, label: `Verlet — ${a.label}` })),
    ];
    this.addSelect('Ragdoll target', this.selectedTarget, actorOpts, (v) => {
      this.selectedTarget = v;
      this.rebuildBody();
    });

    this.bodyEl.appendChild(this.liveEl);

    // Puppet & Drag toolbar
    const btns = document.createElement('div');
    btns.className = 'fm-btns';
    const mkBtn = (label: string, onClick: () => void, active = false) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (active) b.classList.add('on');
      b.addEventListener('click', onClick);
      btns.appendChild(b);
    };

    mkBtn('Drag limbs (3D)', () => {
      this.dragMode = !this.dragMode;
      this.rebuildBody();
    }, this.dragMode);

    if (this.selectedTarget === 'xpbd') {
      mkBtn('Puppet mode', () => {
        this.opts.onEnterXpbdPuppet(this.pelvisPinned);
      });
      mkBtn(this.pelvisPinned ? 'Unpin pelvis' : 'Pin pelvis (air)', () => {
        this.pelvisPinned = !this.pelvisPinned;
        if (this.pelvisPinned) {
          this.opts.onEnterXpbdPuppet(true);
        } else {
          this.opts.xpbdSim.bodies[ARTICULATED_BODY.PELVIS].kinematic = false;
        }
        this.rebuildBody();
      }, this.pelvisPinned);
      mkBtn('Release limb pin', () => {
        this.opts.xpbdSim.clearPin(3);
      });
      mkBtn('Zero-G', () => {
        const sim = this.opts.xpbdSim;
        sim.config.gravity = Math.abs(sim.config.gravity) < 0.1 ? -9.81 : 0;
        this.rebuildBody();
      }, Math.abs(this.opts.xpbdSim.config.gravity) < 0.1);
    }
    this.bodyEl.appendChild(btns);

    this.addCheckbox('Sticky pin (keep limb pinned on mouse up)', this.stickyPin, (v) => {
      this.stickyPin = v;
      if (!v) this.opts.xpbdSim.clearPin(3);
    });

    if (this.selectedTarget === 'xpbd') {
      this.buildXpbdControls();
    } else {
      this.buildVerletControls();
    }
  }

  private buildXpbdControls(): void {
    const sim = this.opts.xpbdSim;
    this.addSection('Element (Joint / Body)');
    const elemOpts = [
      { value: '-1', label: 'Root — pelvis (body)' },
      ...sim.joints.map((j, i) => ({
        value: String(i),
        label: `Joint ${i}: ${j.name} (${j.kind}) → ${sim.bodies[j.child].bone}`,
      })),
    ];
    this.addSelect('Inspect element', String(this.selectedXpbdJoint), elemOpts, (v) => {
      this.selectedXpbdJoint = Number(v);
      this.rebuildBody();
    });

    const bodyIdx = this.selectedXpbdJoint < 0 ? ARTICULATED_BODY.PELVIS : sim.joints[this.selectedXpbdJoint].child;
    const body = sim.bodies[bodyIdx];

    if (this.selectedXpbdJoint >= 0) {
      const ji = this.selectedXpbdJoint;
      const j = sim.joints[ji];
      const m = sim.motors[ji];
      const curEuler = new THREE.Euler().setFromQuaternion(m.targetQuat, 'YXZ');
      let tgtPitch = curEuler.x * RAD2DEG;
      let tgtYaw = curEuler.y * RAD2DEG;
      let tgtRoll = curEuler.z * RAD2DEG;
      const syncTarget = () => {
        if (!this.opts.isXpbdActive()) this.opts.onEnterXpbdPuppet(this.pelvisPinned);
        m.worldSpace = false;
        m.driveParentWorld = false;
        m.targetQuat.setFromEuler(this.euler.set(tgtPitch * DEG2RAD, tgtYaw * DEG2RAD, tgtRoll * DEG2RAD, 'YXZ'));
      };

      this.addSection(`Manual Limb Target (${j.name})`);
      this.addSlider('Target Pitch (X)', -180, 180, 1, tgtPitch, '°', (v) => { tgtPitch = v; syncTarget(); });
      this.addSlider('Target Yaw (Y)', -180, 180, 1, tgtYaw, '°', (v) => { tgtYaw = v; syncTarget(); });
      this.addSlider('Target Roll (Z)', -180, 180, 1, tgtRoll, '°', (v) => { tgtRoll = v; syncTarget(); });

      this.addSection(`Motor Constants (${j.name})`);
      this.addSlider('Motor strength', 0, 1, 0.02, m.strength, '', (v) => { m.strength = v; });
      this.addSlider('Max torque', 0, 450, 5, m.maxTorque, ' N·m', (v) => { m.maxTorque = v; });
      this.addSlider('Motor damping', 0, 1, 0.02, m.damping, '', (v) => { m.damping = v; });
      this.addSlider('Motor compliance', 0.0002, 0.04, 0.0002, j.motorCompliance, '', (v) => {
        sim.setJointConstants(ji, { motorCompliance: v });
      });

      this.addSection(`Anatomical Limits (${j.kind})`);
      this.addSlider('Min angle / twist', -180, 180, 1, j.minAngle * RAD2DEG, '°', (v) => {
        sim.setJointConstants(ji, { minAngle: v * DEG2RAD });
      });
      this.addSlider('Max angle / twist', -180, 180, 1, j.maxAngle * RAD2DEG, '°', (v) => {
        sim.setJointConstants(ji, { maxAngle: v * DEG2RAD });
      });
      if (j.kind === 'swingTwist') {
        this.addSlider('Swing cone max', 0, 170, 1, j.swingMax * RAD2DEG, '°', (v) => {
          sim.setJointConstants(ji, { swingMax: v * DEG2RAD });
        });
      }
      this.addSlider('Limit compliance', 0.0001, 0.02, 0.0001, j.limitCompliance, '', (v) => {
        sim.setJointConstants(ji, { limitCompliance: v });
      });
    }

    this.addSection(`Body Constants (${body.bone})`);
    this.addSlider('Mass', 0.2, 40, 0.1, body.mass, ' kg', (v) => {
      sim.setBodyMass(bodyIdx, v);
    });
    this.addCheckbox(`Kinematic lock (${body.bone})`, body.kinematic, (v) => {
      body.kinematic = v;
      if (bodyIdx === ARTICULATED_BODY.PELVIS) this.pelvisPinned = v;
    });

    const actBtns = document.createElement('div');
    actBtns.className = 'fm-btns';
    const mk = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', fn);
      actBtns.appendChild(b);
    };
    mk(`Nudge ${body.bone}`, () => {
      if (!this.opts.isXpbdActive()) this.opts.onEnterXpbdPuppet(this.pelvisPinned);
      sim.applyImpulseAtBody(bodyIdx, new THREE.Vector3(0, 8, 28));
    });
    mk('Zero target pose', () => {
      for (const m of sim.motors) m.targetQuat.identity();
      this.rebuildBody();
    });
    mk('Reset constants', () => {
      this.resetXpbdConstants();
      this.rebuildBody();
    });
    mk('Download tuning JSON', () => {
      const blob = new Blob([this.exportTuningJson()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `xpbd-fine-motor-tuning-${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    this.bodyEl.appendChild(actBtns);

    this.addSection('Global XPBD Solver Constants');
    this.addSlider('Gravity', -20, 5, 0.2, sim.config.gravity, ' m/s²', (v) => { sim.config.gravity = v; });
    this.addSlider('Ground friction', 0, 1.5, 0.05, sim.config.friction, '', (v) => { sim.config.friction = v; });
    this.addSlider('Substeps / frame', 1, 10, 1, sim.config.substeps, '', (v) => { sim.config.substeps = Math.round(v); });
    this.addSlider('Global motor scale', 0, 2, 0.05, sim.config.motorScale, '×', (v) => { sim.config.motorScale = v; });
    this.addSlider('Global damping scale', 0, 2, 0.05, sim.config.dampingScale, '×', (v) => { sim.config.dampingScale = v; });
  }

  private buildVerletControls(): void {
    const entry = this.opts.getActors().find((a) => a.id === this.selectedTarget);
    if (!entry) return;
    const cfg = entry.actor.activeRagdoll.config;

    this.addSection('Verlet Joint Selection');
    this.addSelect(
      'Joint (17 particles)',
      String(this.selectedVerletJoint),
      VERLET_JOINT_NAMES.map((name, idx) => ({ value: String(idx), label: `${idx}: ${name}` })),
      (v) => {
        this.selectedVerletJoint = Number(v);
      },
    );

    const btns = document.createElement('div');
    btns.className = 'fm-btns';
    const mk = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', fn);
      btns.appendChild(b);
    };
    mk('Nudge joint (+Z)', () => {
      this.opts.onEnsureVerletRagdoll(entry.actor);
      entry.actor.applyImpulseAtJoint(this.selectedVerletJoint, new THREE.Vector3(0, 0.2, 1).normalize(), 8.5);
    });
    mk('Nudge joint (+Y)', () => {
      this.opts.onEnsureVerletRagdoll(entry.actor);
      entry.actor.applyImpulseAtJoint(this.selectedVerletJoint, new THREE.Vector3(0, 1, 0), 8.5);
    });
    mk('Stand up', () => entry.actor.standUp());
    this.bodyEl.appendChild(btns);

    this.addSection(`Verlet Constants (${entry.label})`);
    this.addSlider('Muscle strength', 0, 2.5, 0.05, cfg.muscleStrength, '', (v) => entry.actor.configureRagdoll({ muscleStrength: v }));
    this.addSlider('Muscle damping', 0, 1, 0.02, cfg.muscleDamping, '', (v) => entry.actor.configureRagdoll({ muscleDamping: v }));
    this.addSlider('Neutral posture (NBP)', 0, 1, 0.02, cfg.neutralPostureStrength, '', (v) => entry.actor.configureRagdoll({ neutralPostureStrength: v }));
    this.addSlider('Soft limit stiffness', 0.05, 1, 0.05, cfg.softLimitStiffness, '', (v) => entry.actor.configureRagdoll({ softLimitStiffness: v }));
    this.addSlider('Soft limit damping', 0, 0.85, 0.05, cfg.softLimitDamping, '', (v) => entry.actor.configureRagdoll({ softLimitDamping: v }));
    this.addSlider('Animation blend', 0, 1, 0.05, cfg.animationBlend, '', (v) => entry.actor.configureRagdoll({ animationBlend: v }));
    this.addSlider('Muscle recovery /s', 0, 2, 0.05, cfg.muscleRecoveryRate, '', (v) => entry.actor.configureRagdoll({ muscleRecoveryRate: v }));
    this.addSlider('Joint recovery /s', 0, 2, 0.05, cfg.jointRecoveryRate, '', (v) => entry.actor.configureRagdoll({ jointRecoveryRate: v }));
  }

  private resetXpbdConstants(): void {
    const sim = this.opts.xpbdSim;
    for (let i = 0; i < sim.bodies.length; i++) {
      sim.setBodyMass(i, this.defaultMasses[i]);
      sim.bodies[i].kinematic = false;
    }
    for (let i = 0; i < sim.joints.length; i++) {
      const def = this.defaultJoints[i];
      sim.setJointConstants(i, def);
      sim.motors[i].maxTorque = def.defaultMaxTorque;
      sim.motors[i].strength = 0.45;
      sim.motors[i].damping = 0.25;
      sim.motors[i].targetQuat.identity();
    }
    sim.config.gravity = -9.81;
    sim.config.friction = 0.85;
    sim.config.substeps = 4;
    sim.config.motorScale = 1.0;
    sim.config.dampingScale = 1.0;
    this.pelvisPinned = false;
    sim.clearAllPins();
  }

  private updateRayFromEvent(e: PointerEvent): void {
    const rect = this.opts.domElement.getBoundingClientRect();
    this.ndc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.opts.camera);
  }

  /** Pick the closest XPBD body or Verlet joint to the current ray. */
  private pickNearestElement(): { target: string; bodyOrJoint: number; hitPoint: THREE.Vector3 } | null {
    const ray = this.raycaster.ray;
    let bestDist = 0.34;
    let best: { target: string; bodyOrJoint: number; hitPoint: THREE.Vector3 } | null = null;
    const pClosest = new THREE.Vector3();

    if (this.opts.isXpbdActive()) {
      for (let i = 0; i < this.opts.xpbdSim.bodies.length; i++) {
        const b = this.opts.xpbdSim.bodies[i];
        ray.closestPointToPoint(b.pos, pClosest);
        const d = pClosest.distanceTo(b.pos);
        if (d < bestDist) {
          bestDist = d;
          best = { target: 'xpbd', bodyOrJoint: i, hitPoint: b.pos.clone() };
        }
      }
    }

    const jPos = new THREE.Vector3();
    for (const entry of this.opts.getActors()) {
      if (!entry.actor.group.visible) continue;
      for (let ji = 0; ji < RAGDOLL_JOINTS.COUNT; ji++) {
        entry.actor.getJointPosition(ji, jPos);
        ray.closestPointToPoint(jPos, pClosest);
        const d = pClosest.distanceTo(jPos);
        if (d < bestDist) {
          bestDist = d;
          best = { target: entry.id, bodyOrJoint: ji, hitPoint: jPos.clone() };
        }
      }
    }
    return best;
  }

  private bindPointerEvents(): void {
    const el = this.opts.domElement;

    el.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0) return;
      const wantDrag = this.dragMode || e.shiftKey;
      const wantSelect = e.altKey || wantDrag;
      if (!wantSelect) return;

      this.updateRayFromEvent(e);
      const hit = this.pickNearestElement();
      if (!hit) return;

      // Update selection in inspector
      this.selectedTarget = hit.target;
      if (hit.target === 'xpbd') {
        if (hit.bodyOrJoint === ARTICULATED_BODY.PELVIS) {
          this.selectedXpbdJoint = -1;
        } else {
          const ji = this.opts.xpbdSim.joints.findIndex((j) => j.child === hit.bodyOrJoint);
          if (ji >= 0) this.selectedXpbdJoint = ji;
        }
      } else {
        this.selectedVerletJoint = hit.bodyOrJoint;
      }
      if (!this.isOpen) this.setOpen(true);
      else this.rebuildBody();

      if (!wantDrag) return;

      // Start 3D limb drag along a camera-facing plane through the hit point
      this.opts.camera.getWorldDirection(this.camDir);
      this.dragPlane.setFromNormalAndCoplanarPoint(this.camDir.clone().negate(), hit.hitPoint);
      this.dragTarget.copy(hit.hitPoint);
      this.dragging = true;
      this.opts.controls.enabled = false;

      if (hit.target === 'xpbd') {
        this.dragBodyIdx = hit.bodyOrJoint;
        this.dragVerletActor = null;
        this.dragLocalAnchor.set(0, 0, 0);
        this.opts.xpbdSim.setPin(3, this.dragBodyIdx, this.dragLocalAnchor, this.dragTarget, 1400, 0.0005, false);
      } else {
        const entry = this.opts.getActors().find((a) => a.id === hit.target);
        if (entry) {
          this.opts.onEnsureVerletRagdoll(entry.actor);
          this.dragVerletActor = entry.actor;
          this.dragVerletJoint = hit.bodyOrJoint;
          this.dragBodyIdx = -1;
        }
      }
      e.preventDefault();
    });

    window.addEventListener('pointermove', (e: PointerEvent) => {
      if (!this.dragging) return;
      this.updateRayFromEvent(e);
      if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragTarget)) {
        if (this.dragBodyIdx >= 0) {
          this.opts.xpbdSim.setPin(3, this.dragBodyIdx, this.dragLocalAnchor, this.dragTarget, 1400, 0.0005, false);
        }
      }
    });

    const endDrag = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.opts.controls.enabled = true;
      if (this.dragBodyIdx >= 0 && !this.stickyPin) {
        this.opts.xpbdSim.clearPin(3);
      }
      this.dragBodyIdx = -1;
      this.dragVerletActor = null;
      this.dragVerletJoint = -1;
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }
}
