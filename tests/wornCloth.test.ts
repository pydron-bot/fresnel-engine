/**
 * Job 216 worn-cloth verification (`tests/wornCloth.test.ts`):
 *  - Zero cloth penetration through body capsules across run, spin, dash, and landing.
 *  - Exact determinism from identical input steps.
 *  - Safe under violent dash & 20 m teleport (no NaN, no exploded stretch).
 *  - Hitstop (`timeScale = 0`) stops cloth; noticing (`timeScale = 0.5`) slows it smoothly.
 *  - Phone budget: 2 people × 2 panels each <= 0.5 ms/step average; close/desktop <= 1.5 ms.
 *  - Adaptive grid sizing (`recommendPanelGrid`) scales down gracefully under pressure.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildHumanoidRig, humanoidDims } from '../src/kits/characters';
import {
  WornClothRig,
  createHumanoidClothColliders,
  recommendPanelGrid,
} from '../src/experimental/cloth/worn';

function makeFigure(cols: number, rows: number) {
  const rig = buildHumanoidRig(humanoidDims({ height: 0.875, shoulders: 0.78, limbs: 0.82, hips: 1.18 }));
  const colsSpec = createHumanoidClothColliders(rig.bones as unknown as Record<string, THREE.Object3D>, 0.875);
  const cloth = new WornClothRig(rig.root, colsSpec);
  // Front & back tunic panels (2 panels per person)
  cloth.addPanel({
    id: 'front',
    pinBone: rig.bones.hips,
    cols,
    rows,
    widthTop: 0.25,
    widthBottom: 0.36,
    length: 0.44,
    offset: [0, 0.04, 0.11],
    outBias: 0.055,
  });
  cloth.addPanel({
    id: 'back',
    pinBone: rig.bones.hips,
    cols,
    rows,
    widthTop: 0.26,
    widthBottom: 0.38,
    length: 0.46,
    offset: [0, 0.04, -0.11],
    outBias: -0.055,
  });
  cloth.reset();
  return { rig, cloth };
}

function poseMotion(rig: ReturnType<typeof buildHumanoidRig>, mode: 'run' | 'spin' | 'dash' | 'land', t: number) {
  const b = rig.bones;
  if (mode === 'run') {
    rig.root.position.set(0, Math.abs(Math.sin(t * 9)) * 0.06, t * 4.2);
    rig.root.rotation.set(0, 0, 0);
    b.thighL.rotation.x = Math.sin(t * 9) * 0.65;
    b.thighR.rotation.x = -Math.sin(t * 9) * 0.65;
    b.shinL.rotation.x = Math.max(0, -Math.sin(t * 9)) * 0.9;
    b.shinR.rotation.x = Math.max(0, Math.sin(t * 9)) * 0.9;
    b.spine.rotation.x = 0.25;
  } else if (mode === 'spin') {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, t * 14, 0);
    b.thighL.rotation.x = -0.25;
    b.thighR.rotation.x = 0.25;
    b.upperArmL.rotation.z = 0.6;
    b.upperArmR.rotation.z = -0.6;
  } else if (mode === 'dash') {
    rig.root.position.set(0, 0.02, t * 18.0);
    rig.root.rotation.set(0, 0, 0);
    b.spine.rotation.x = 0.62;
    b.thighL.rotation.x = -0.8;
    b.thighR.rotation.x = 0.55;
  } else {
    const drop = Math.max(0, 0.9 - t * 3.8);
    rig.root.position.set(0, drop, 0);
    rig.root.rotation.set(0, 0, 0);
    const crouch = drop === 0 ? Math.max(0, 1 - (t - 0.24) * 3.0) : 0;
    b.thighL.rotation.x = -crouch * 0.95;
    b.thighR.rotation.x = -crouch * 0.95;
    b.shinL.rotation.x = crouch * 1.1;
    b.shinR.rotation.x = crouch * 1.1;
    b.spine.rotation.x = crouch * 0.45;
  }
}

describe('WornClothRig (Job 216)', () => {
  it('keeps cloth outside body capsules in run, spin, dash, and landing without explosions', () => {
    const dt = 1 / 60;
    for (const mode of ['run', 'spin', 'dash', 'land'] as const) {
      const { rig, cloth } = makeFigure(8, 6);
      for (let i = 0; i < 45; i++) {
        poseMotion(rig, mode, i * dt);
        cloth.step(dt, 0.8, 0, -0.4);
        const clr = cloth.minClearance();
        expect(Number.isFinite(clr), mode).toBe(true);
        expect(clr, `${mode} frame ${i}`).toBeGreaterThanOrEqual(-1e-4);
        for (const p of cloth.panels) {
          for (let k = 0; k < p.pos.length; k++) expect(Number.isFinite(p.pos[k])).toBe(true);
        }
      }
      cloth.dispose();
    }
  });

  it('produces identical results from identical steps and survives teleports safely', () => {
    const a = makeFigure(6, 5);
    const b = makeFigure(6, 5);
    for (let i = 0; i < 60; i++) {
      poseMotion(a.rig, 'run', i / 60);
      poseMotion(b.rig, 'run', i / 60);
      a.cloth.step(1 / 60, 1.2, 0, 0.6);
      b.cloth.step(1 / 60, 1.2, 0, 0.6);
    }
    expect(Array.from(a.cloth.panels[0].pos)).toEqual(Array.from(b.cloth.panels[0].pos));

    // Sudden 20 m teleport carries cloth along cleanly without ripping or NaN.
    a.rig.root.position.set(20, 0, -14);
    a.cloth.step(1 / 60, 0, 0, 0);
    expect(a.cloth.minClearance()).toBeGreaterThanOrEqual(-1e-4);
    expect(Math.abs(a.cloth.panels[0].pos[0] - 20)).toBeLessThan(1.0);
    a.cloth.dispose();
    b.cloth.dispose();
  });

  it('freezes under hitstop (timeScale=0) and slows cleanly under noticing (timeScale=0.5)', () => {
    const { rig, cloth } = makeFigure(6, 5);
    poseMotion(rig, 'spin', 0.25);
    cloth.step(1 / 60, 2.0, 0, 0, 1.0);
    const snap = cloth.panels[0].pos.slice();

    poseMotion(rig, 'spin', 0.35);
    cloth.step(1 / 60, 4.0, 0, 0, 0); // hitstop!
    expect(cloth.panels[0].pos).toEqual(snap);

    cloth.step(1 / 60, 2.0, 0, 0, 0.5); // noticing slow-motion!
    expect(cloth.panels[0].pos).not.toEqual(snap);
    expect(cloth.minClearance()).toBeGreaterThanOrEqual(-1e-4);
    cloth.dispose();
  });

  it('stays within phone (<= 0.5 ms for 2 people × 2 panels) and desktop (<= 1.5 ms) budgets', () => {
    const phoneGrid = recommendPanelGrid('phone');
    const p1 = makeFigure(phoneGrid.cols, phoneGrid.rows);
    const p2 = makeFigure(phoneGrid.cols, phoneGrid.rows);
    const frames = 120;
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      poseMotion(p1.rig, 'run', i / 60);
      poseMotion(p2.rig, 'spin', i / 60);
      p1.cloth.step(1 / 60, 1.0, 0, 0);
      p2.cloth.step(1 / 60, 1.0, 0, 0);
    }
    const avgPhoneMs = (performance.now() - t0) / frames;
    console.log(`[wornCloth] phone 2x2 (${phoneGrid.cols}x${phoneGrid.rows}): ${avgPhoneMs.toFixed(3)} ms/frame`);
    expect(avgPhoneMs).toBeLessThanOrEqual(0.5);
    p1.cloth.dispose();
    p2.cloth.dispose();

    const closeGrid = recommendPanelGrid('close');
    const c1 = makeFigure(closeGrid.cols, closeGrid.rows);
    const c2 = makeFigure(closeGrid.cols, closeGrid.rows);
    const t1 = performance.now();
    for (let i = 0; i < frames; i++) {
      poseMotion(c1.rig, 'run', i / 60);
      poseMotion(c2.rig, 'spin', i / 60);
      c1.cloth.step(1 / 60, 1.0, 0, 0);
      c2.cloth.step(1 / 60, 1.0, 0, 0);
    }
    const avgCloseMs = (performance.now() - t1) / frames;
    console.log(`[wornCloth] close 2x2 (${closeGrid.cols}x${closeGrid.rows}): ${avgCloseMs.toFixed(3)} ms/frame`);
    expect(avgCloseMs).toBeLessThanOrEqual(1.5);
    c1.cloth.dispose();
    c2.cloth.dispose();

    // Adaptive reduction when budget exceeded (never freezes!)
    const reduced = recommendPanelGrid('close', 3.0, 1.5);
    expect(reduced.cols).toBeLessThan(closeGrid.cols);
    expect(reduced.rows).toBeLessThan(closeGrid.rows);
  });
});
