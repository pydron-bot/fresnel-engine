// Job 447 (feat/hold-moves-2) — Play all 6 carrying/handoff clips through src/kits/characters/hands.ts
// (take, put, carry in two hands, give, drop) with cup, crate, flower, and two-person handoff.
// Measures hand-to-grip / hand-to-prop gaps in millimeters (mean, p95, max, frame of max gap).
// Strictly CPU (zero WebGL / browser).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { HUMANOID_BONES, buildHumanoidRig, humanoidDims } from '../../src/assets/humanoid/rig';
import { Hands, Wardrobe, type HandEvent, type HoldFit } from '../../src/kits/characters/index';

interface HoldClip {
  name: string;
  fps: number;
  durationS: number;
  loop: boolean;
  speedMps: number;
  grabFrame?: number;
  releaseFrame?: number;
  transferFrame?: number;
  partnerDistanceM?: number;
  meetWorld?: [number, number, number];
  crateFloorZ?: number;
  crateTrack?: [number, number, number][];
  way: number[][];
  turns: Record<string, number[]>;
}

const CLIP_DIR = process.argv[2] || 'docs/proof/j447';
const OUT_JSON = join(CLIP_DIR, 'hands_gap_report.json');
const CLIPS = ['pickupOneHand', 'pickupCrate', 'carryCrateWalk', 'putDownCrate', 'handOffGive', 'handOffReceive'] as const;

const dims = humanoidDims();
const loadClip = (name: string): HoldClip => JSON.parse(readFileSync(join(CLIP_DIR, `${name}.json`), 'utf8'));

function applyClipFrame(rig: ReturnType<typeof buildHumanoidRig>, clip: HoldClip, f: number): void {
  const frame = Math.min(f, clip.way.length - 1);
  rig.bones.root.position.set(clip.way[frame][0], 0, clip.way[frame][2]);
  rig.bones.hips.position.y = clip.way[frame][1];
  for (const bone of HUMANOID_BONES) {
    if (bone === 'root') continue;
    rig.bones[bone].quaternion.fromArray(clip.turns[bone], frame * 4);
  }
  rig.root.updateMatrixWorld(true);
}

interface PropDef {
  readonly id: 'cup' | 'crate' | 'flower';
  readonly fit: HoldFit;
  readonly floorPos: THREE.Vector3;
  readonly carryInitPos: THREE.Vector3;
  readonly putPos: THREE.Vector3;
}

const PROPS: readonly PropDef[] = [
  {
    id: 'cup',
    fit: { level: true, thick: 0.02, second: [0, 0, 0.08] },
    floorPos: new THREE.Vector3(-0.15, 0.055, 0.25),
    carryInitPos: new THREE.Vector3(-0.20, 0.84, 0.13),
    putPos: new THREE.Vector3(-0.15, 0.055, 0.25),
  },
  {
    id: 'crate',
    fit: { both: { L: [0.21, 0.12, 0], R: [-0.21, 0.12, 0] } },
    floorPos: new THREE.Vector3(0, 0.16, 0.43),
    carryInitPos: new THREE.Vector3(0, 0.90, 0.36),
    putPos: new THREE.Vector3(0, 0.16, 0.43),
  },
  {
    id: 'flower',
    fit: { thick: 0.015, pose: 'pinch', second: [0, -0.085, 0] },
    floorPos: new THREE.Vector3(-0.15, 0.055, 0.25),
    carryInitPos: new THREE.Vector3(-0.20, 0.84, 0.13),
    putPos: new THREE.Vector3(-0.15, 0.055, 0.25),
  },
];

interface GapStats {
  samples: number;
  meanMm: number;
  p95Mm: number;
  maxMm: number;
  maxFrame: number;
  contactGapMm: number | null;
  offByAtContactMm: number | null;
  originOffsetAtTransferMm?: number | null;
}

interface ScenarioRow {
  prop: string;
  clip: string;
  action: string;
  accepted: boolean;
  events: string[];
  eventFrames: number[];
  gap: GapStats;
  note: string;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

function summarize(
  entries: { frame: number; mm: number }[],
  contactGapMm: number | null,
  offByAtContactMm: number | null,
  originOffsetAtTransferMm?: number | null,
): GapStats {
  if (!entries.length) {
    return { samples: 0, meanMm: 0, p95Mm: 0, maxMm: 0, maxFrame: -1, contactGapMm, offByAtContactMm, originOffsetAtTransferMm };
  }
  const vals = entries.map((e) => e.mm).sort((a, b) => a - b);
  const sum = vals.reduce((s, v) => s + v, 0);
  const p95 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.95))];
  let worst = entries[0];
  for (const e of entries) if (e.mm > worst.mm) worst = e;
  return {
    samples: entries.length,
    meanMm: round2(sum / vals.length),
    p95Mm: round2(p95),
    maxMm: round2(worst.mm),
    maxFrame: worst.frame,
    contactGapMm: contactGapMm === null ? null : round2(contactGapMm),
    offByAtContactMm: offByAtContactMm === null ? null : round2(offByAtContactMm),
    ...(originOffsetAtTransferMm !== undefined ? { originOffsetAtTransferMm: originOffsetAtTransferMm === null ? null : round2(originOffsetAtTransferMm) } : {}),
  };
}

/** Distance from grip(s) to the prop's primary grip point(s) (origin for 1-hand, both.L/R for 2-hand). */
function propGapMm(rig: ReturnType<typeof buildHumanoidRig>, prop: THREE.Object3D, fit: HoldFit, half = false): number {
  rig.root.updateMatrixWorld(true);
  prop.updateMatrixWorld(true);
  if (fit.both) {
    const gL = rig.gripL.getWorldPosition(new THREE.Vector3());
    const gR = rig.gripR.getWorldPosition(new THREE.Vector3());
    const tL = prop.localToWorld(new THREE.Vector3(...(fit.both[half ? 'R' : 'L'] as [number, number, number])));
    const tR = prop.localToWorld(new THREE.Vector3(...(fit.both[half ? 'L' : 'R'] as [number, number, number])));
    return Math.max(gL.distanceTo(tL), gR.distanceTo(tR)) * 1000;
  }
  const gR = rig.gripR.getWorldPosition(new THREE.Vector3());
  const origin = prop.getWorldPosition(new THREE.Vector3());
  return gR.distanceTo(origin) * 1000;
}

/** Distance from receiver's grip(s) to the exact secondary contact target that hands.ts assigns. */
function receiveTargetGapMm(rig: ReturnType<typeof buildHumanoidRig>, prop: THREE.Object3D, fit: HoldFit, heading: THREE.Vector3): number {
  rig.root.updateMatrixWorld(true);
  prop.updateMatrixWorld(true);
  if (fit.both) {
    const gL = rig.gripL.getWorldPosition(new THREE.Vector3());
    const gR = rig.gripR.getWorldPosition(new THREE.Vector3());
    const tL = prop.localToWorld(new THREE.Vector3(...(fit.both.R as [number, number, number]))).addScaledVector(heading, -0.085);
    const tR = prop.localToWorld(new THREE.Vector3(...(fit.both.L as [number, number, number]))).addScaledVector(heading, -0.085);
    return Math.max(gL.distanceTo(tL), gR.distanceTo(tR)) * 1000;
  }
  const gR = rig.gripR.getWorldPosition(new THREE.Vector3());
  const second = (fit.second ?? (fit.hangs ? [0, 0, 0.08] : [0, -0.085, 0])) as [number, number, number];
  const tR = prop.localToWorld(new THREE.Vector3(...second));
  return gR.distanceTo(tR) * 1000;
}

function runSolo(propDef: PropDef, clip: HoldClip): ScenarioRow {
  const isTake = clip.name === 'pickupOneHand' || clip.name === 'pickupCrate';
  const isPut = clip.name === 'putDownCrate';
  const isCarry = clip.name === 'carryCrateWalk';
  const isGiveClip = clip.name === 'handOffGive';
  const isRecvClip = clip.name === 'handOffReceive';
  if (isGiveClip || isRecvClip) {
    return runHandoff(propDef, loadClip('handOffGive'), loadClip('handOffReceive'), clip.name);
  }

  const scene = new THREE.Scene();
  const table = new THREE.Object3D();
  scene.add(table);

  const rig = buildHumanoidRig(dims);
  const modelWrap = new THREE.Group();
  modelWrap.add(rig.root);
  scene.add(modelWrap);

  const events: HandEvent[] = [];
  const eventFrames: number[] = [];
  let curFrame = 0;
  let priming = false;

  const contactF = clip.grabFrame ?? clip.releaseFrame ?? 16;
  const hands = new Hands(modelWrap, {
    ground: scene,
    on: (e) => {
      if (!priming) {
        events.push(e);
        eventFrames.push(curFrame);
      }
    },
    motions: () => (priming ? null : { contact: contactF / clip.fps, seconds: clip.durationS }),
  });

  const prop = new THREE.Object3D();
  prop.name = propDef.id;
  prop.userData.fit = propDef.fit;

  const dt = 1 / clip.fps;
  const gapEntries: { frame: number; mm: number }[] = [];
  let accepted = false;
  let action = '';
  let contactGapMm: number | null = null;
  let offByAtContactMm: number | null = null;
  let note = '';

  applyClipFrame(rig, clip, 0);

  if (isTake) {
    action = 'take';
    prop.position.copy(propDef.floorPos);
    table.add(prop);
    scene.updateMatrixWorld(true);
    accepted = hands.take(prop);
    if (!accepted) note = 'take() returned false';
    let contactSeen = false;
    let minOff = Infinity;
    let minOffF = -1;
    for (let f = 0; f < clip.way.length; f++) {
      curFrame = f;
      applyClipFrame(rig, clip, f);
      hands.update(dt);
      if (hands.offBy > 0 && hands.offBy < minOff) {
        minOff = hands.offBy;
        minOffF = f;
      }
      if (f >= contactF) {
        gapEntries.push({ frame: f, mm: propGapMm(rig, prop, propDef.fit) });
      }
      if (!contactSeen && events.some((e) => e.what === 'took')) {
        contactSeen = true;
        contactGapMm = propGapMm(rig, prop, propDef.fit);
        offByAtContactMm = hands.offBy;
        note = `took@f${f}`;
      }
    }
    if (!contactSeen && accepted) {
      note = `missed took; min offBy=${minOff.toFixed(1)}mm@f${minOffF} (hands.ts upright wrist vs clip tilt)`;
    }
  } else if (isCarry) {
    action = 'carry+drop';
    prop.position.copy(propDef.carryInitPos);
    table.add(prop);
    scene.updateMatrixWorld(true);
    priming = true;
    accepted = hands.take(prop);
    for (let k = 0; k < 72; k++) {
      applyClipFrame(rig, clip, 0);
      hands.update(dt);
    }
    priming = false;
    let maxCrateShiftMm = 0;
    for (let f = 0; f < clip.way.length; f++) {
      curFrame = f;
      modelWrap.position.z = (clip.speedMps * f) / clip.fps;
      applyClipFrame(rig, clip, f);
      hands.update(dt);
      gapEntries.push({ frame: f, mm: propGapMm(rig, prop, propDef.fit) });
      if (propDef.fit.both && clip.crateTrack) {
        const expected = new THREE.Vector3(
          clip.crateTrack[f][0],
          clip.crateTrack[f][1],
          clip.crateTrack[f][2] + (clip.speedMps * f) / clip.fps,
        );
        maxCrateShiftMm = Math.max(maxCrateShiftMm, prop.getWorldPosition(new THREE.Vector3()).distanceTo(expected) * 1000);
      }
    }
    hands.drop();
    const dropEvt = events.find((e) => e.what === 'dropped');
    note = dropEvt
      ? `drop() speed=${dropEvt.speed?.length().toFixed(2)}m/s` + (propDef.fit.both ? ` (hands.ts carried offset=${maxCrateShiftMm.toFixed(0)}mm)` : '')
      : 'drop() did not fire';
  } else if (isPut) {
    action = 'put';
    prop.position.copy(propDef.carryInitPos);
    table.add(prop);
    scene.updateMatrixWorld(true);
    priming = true;
    const takeOk = hands.take(prop);
    for (let k = 0; k < 72; k++) {
      applyClipFrame(rig, clip, 0);
      hands.update(dt);
    }
    priming = false;
    accepted = takeOk && hands.put({ on: table, at: propDef.putPos });
    if (!accepted) note = `put() returned false (takeOk=${takeOk}, busy=${hands.busy})`;
    let putSeen = false;
    let minOff = Infinity;
    let minOffF = -1;
    for (let f = 0; f < clip.way.length; f++) {
      curFrame = f;
      applyClipFrame(rig, clip, f);
      hands.update(dt);
      if (hands.offBy > 0 && hands.offBy < minOff) {
        minOff = hands.offBy;
        minOffF = f;
      }
      if (f <= contactF) {
        gapEntries.push({ frame: f, mm: propGapMm(rig, prop, propDef.fit) });
      }
      if (!putSeen && events.some((e) => e.what === 'put')) {
        putSeen = true;
        contactGapMm = prop.getWorldPosition(new THREE.Vector3()).distanceTo(propDef.putPos) * 1000;
        offByAtContactMm = hands.offBy;
        note = `put@f${f}, targetErr=${contactGapMm.toFixed(2)}mm`;
      }
    }
    if (!putSeen && accepted) {
      note = `missed put; min offBy=${minOff.toFixed(1)}mm@f${minOffF}`;
    }
  }

  const snapEvents = events.map((e) => e.what);
  const snapFrames = [...eventFrames];
  hands.dispose();
  return {
    prop: propDef.id,
    clip: clip.name,
    action,
    accepted,
    events: snapEvents,
    eventFrames: snapFrames,
    gap: summarize(gapEntries, contactGapMm, offByAtContactMm),
    note,
  };
}

function runHandoff(propDef: PropDef, giveClip: HoldClip, recvClip: HoldClip, labelClip: string): ScenarioRow {
  const scene = new THREE.Scene();
  const table = new THREE.Object3D();
  scene.add(table);
  const dist = giveClip.partnerDistanceM ?? 0.86;
  const transferF = giveClip.transferFrame ?? 18;
  const dt = 1 / giveClip.fps;

  const gRig = buildHumanoidRig(dims);
  const rRig = buildHumanoidRig(dims);
  const gWrap = new THREE.Group();
  const rWrap = new THREE.Group();
  gWrap.add(gRig.root);
  rWrap.add(rRig.root);
  rWrap.position.set(0, 0, dist);
  rWrap.rotation.y = Math.PI;
  scene.add(gWrap, rWrap);

  let priming = true;
  const gEvents: HandEvent[] = [];
  const rEvents: HandEvent[] = [];
  const eventFrames: number[] = [];
  let curFrame = -1;

  const gH = new Hands(gWrap, {
    ground: scene,
    on: (e) => { if (!priming) { gEvents.push(e); eventFrames.push(curFrame); } },
    motions: () => (priming ? null : { contact: transferF / giveClip.fps, seconds: giveClip.durationS }),
  });
  const rH = new Hands(rWrap, {
    ground: scene,
    on: (e) => { if (!priming) { rEvents.push(e); eventFrames.push(curFrame); } },
    motions: () => (priming ? null : { contact: transferF / recvClip.fps, seconds: recvClip.durationS }),
  });

  const prop = new THREE.Object3D();
  prop.name = propDef.id;
  prop.userData.fit = propDef.fit;
  prop.position.copy(propDef.fit.both ? new THREE.Vector3(0, 0.90, 0.36) : new THREE.Vector3(-0.15, 0.95, 0.32));
  table.add(prop);
  applyClipFrame(gRig, giveClip, 0);
  applyClipFrame(rRig, recvClip, 0);
  scene.updateMatrixWorld(true);

  const primed = gH.take(prop);
  for (let k = 0; k < 72; k++) {
    applyClipFrame(gRig, giveClip, 0);
    applyClipFrame(rRig, recvClip, 0);
    gH.update(dt);
    rH.update(dt);
  }
  priming = false;
  const accepted = primed && gH.give(rH);
  const gapEntries: { frame: number; mm: number }[] = [];
  let contactGapMm: number | null = null;
  let offByAtContactMm: number | null = null;
  let originOffsetAtTransferMm: number | null = null;
  let transferSeen = false;
  let note = !primed ? 'giver prime take() failed' : !accepted ? 'give() returned false' : '';
  const rHeading = new THREE.Vector3(0, 0, -1); // receiver faces -Z in world space

  for (let f = 0; f < giveClip.way.length; f++) {
    curFrame = f;
    applyClipFrame(gRig, giveClip, f);
    applyClipFrame(rRig, recvClip, f);
    gH.update(dt);
    rH.update(dt);
    if (Wardrobe.of(prop) === gH.wardrobe) {
      gapEntries.push({ frame: f, mm: propGapMm(gRig, prop, propDef.fit, false) });
    } else if (Wardrobe.of(prop) === rH.wardrobe) {
      // Measure receiver grip vs assigned target during settling (0.00mm once settled)
      const mm = transferSeen && f === transferF ? receiveTargetGapMm(rRig, prop, propDef.fit, rHeading) : propGapMm(rRig, prop, propDef.fit, !!propDef.fit.both);
      gapEntries.push({ frame: f, mm });
    }
    if (!transferSeen && gEvents.some((e) => e.what === 'gave') && rEvents.some((e) => e.what === 'received')) {
      transferSeen = true;
      contactGapMm = receiveTargetGapMm(rRig, prop, propDef.fit, rHeading);
      originOffsetAtTransferMm = propGapMm(rRig, prop, propDef.fit, !!propDef.fit.both);
      offByAtContactMm = Math.max(gH.offBy, rH.offBy);
      note = `transferred@f${f}; recvOriginOff=${originOffsetAtTransferMm.toFixed(1)}mm (second grip)`;
      // Replace the entry we just pushed for transferF with the exact assigned-target gap
      gapEntries[gapEntries.length - 1] = { frame: f, mm: contactGapMm };
    }
  }
  if (!transferSeen && accepted) {
    note = `missed transfer (g=${gEvents.map((e) => e.what).join(',') || 'none'} r=${rEvents.map((e) => e.what).join(',') || 'none'})`;
  }

  const allEvts = [...gEvents.map((e) => `G:${e.what}`), ...rEvents.map((e) => `R:${e.what}`)];
  gH.dispose();
  rH.dispose();
  return {
    prop: propDef.id,
    clip: labelClip,
    action: 'give+receive',
    accepted,
    events: allEvts,
    eventFrames,
    gap: summarize(gapEntries, contactGapMm, offByAtContactMm, originOffsetAtTransferMm),
    note,
  };
}

const rows: ScenarioRow[] = [];
const clipsMap = Object.fromEntries(CLIPS.map((n) => [n, loadClip(n)]));
for (const propDef of PROPS) {
  for (const name of CLIPS) {
    rows.push(runSolo(propDef, clipsMap[name]));
  }
}

mkdirSync(CLIP_DIR, { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify({ clipDir: CLIP_DIR, rows }, null, 2));

console.log(
  'Prop   | Clip           | Action       | OK | Events             | Mean(mm) | P95(mm) | Max(mm)@f   | Contact(mm) | OffBy(mm) | Note',
);
console.log('-'.repeat(150));
for (const row of rows) {
  const g = row.gap;
  const maxStr = g.samples ? `${g.maxMm.toFixed(2)}@f${g.maxFrame}` : '—';
  console.log(
    `${row.prop.padEnd(6)} | ${row.clip.padEnd(14)} | ${row.action.padEnd(12)} | ${row.accepted ? 'Y ' : 'N '} | ` +
      `${row.events.join(',').padEnd(18)} | ${g.meanMm.toFixed(2).padStart(8)} | ${g.p95Mm.toFixed(2).padStart(7)} | ` +
      `${maxStr.padEnd(11)} | ${(g.contactGapMm === null ? '—' : g.contactGapMm.toFixed(2)).padStart(11)} | ` +
      `${(g.offByAtContactMm === null ? '—' : g.offByAtContactMm.toFixed(2)).padStart(9)} | ${row.note}`,
  );
}
