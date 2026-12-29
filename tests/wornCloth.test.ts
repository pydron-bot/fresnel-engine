/**
 * Job 216 worn-cloth verification (`tests/wornCloth.test.ts`):
 *  - Full side-seam-to-side-seam hip-wrapping panels (`WornPanelSpec` unchanged!).
 *  - Closed 360° pleated wrap-around skirts (`addSkirt`) with seamless UV wrap.
 *  - Weighted braid chain (9 links + ribbon end), 2 hat ribbons, and 5 loose hair guide strands.
 *  - Zero cloth/strand penetration across run, spin, dash, and landing.
 *  - Exact determinism from identical input steps & safe 20 m teleport (no NaN, no rip).
 *  - Hitstop (`timeScale = 0`) stops everything; noticing (`timeScale = 0.5`) slows smoothly.
 *  - Phone budget: ONE Ella with dress + braid + 2 hat ribbons together <= 0.5 ms/step average;
 *    desktop/close <= 1.5 ms/step.
 *  - Adaptive grid sizing (`recommendPanelGrid`, `recommendSkirtGrid`) scales down gracefully.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildHumanoidRig, humanoidDims } from '../src/kits/characters';
import {
  WornClothRig,
  createHumanoidClothColliders,
  recommendPanelGrid,
  recommendSkirtGrid,
} from '../src/experimental/cloth/worn';

function makeWideTunicFigure(cols: number, rows: number) {
  const rig = buildHumanoidRig(humanoidDims({ height: 0.875, shoulders: 0.78, limbs: 0.82, hips: 1.18 }));
  const colsSpec = createHumanoidClothColliders(rig.bones as unknown as Record<string, THREE.Object3D>, 0.875);
  const cloth = new WornClothRig(rig.root, colsSpec);
  cloth.addPanel({
    id: 'front',
    pinBone: rig.bones.hips,
    cols,
    rows,
    widthTop: 0.34,
    widthBottom: 0.44,
    length: 0.42,
    offset: [0, 0.04, 0.11],
    outBias: 0.06,
  });
  cloth.addPanel({
    id: 'back',
    pinBone: rig.bones.hips,
    cols,
    rows,
    widthTop: 0.34,
    widthBottom: 0.44,
    length: 0.43,
    offset: [0, 0.04, -0.11],
    outBias: -0.06,
  });
  cloth.reset();
  return { rig, cloth };
}

function makeEllaFigure(tier: 'phone' | 'close', withHairGuides = false) {
  const rig = buildHumanoidRig(humanoidDims({ height: 0.805, shoulders: 0.72, limbs: 0.76, hips: 1.16 }));
  const colsSpec = createHumanoidClothColliders(rig.bones as unknown as Record<string, THREE.Object3D>, 0.805);
  const cloth = new WornClothRig(rig.root, colsSpec, { skinClearance: 0.008 });
  const sg = recommendSkirtGrid(tier);
  const skirtMat = new THREE.MeshBasicMaterial();
  const skirtMesh = cloth.addSkirt(
    {
      id: 'dress',
      pinBone: rig.bones.hips,
      segments: sg.segments,
      rows: sg.rows,
      radiusXTop: 0.155,
      radiusZTop: 0.118,
      radiusXBottom: 0.245,
      radiusZBottom: 0.195,
      length: 0.36,
      offset: [0, 0.08, 0],
      pleats: 10,
      pleatDepth: 0.012,
      stiffness: 0.56,
      damping: 0.10,
    },
    skirtMat,
  );
  const braid = cloth.addStrand(
    {
      id: 'braid',
      pinBone: rig.bones.head,
      links: 9,
      length: 0.38,
      offset: [0, 0.065, -0.115],
      outBiasDir: [0, -0.94, -0.34],
      tipWeight: 2.2,
      radiusTop: 0.024,
      radiusBottom: 0.011,
      twist: 0.004,
      stiffness: 0.88,
      damping: 0.07,
      ribbonMaterial: skirtMat,
    },
    skirtMat,
  );
  const ribL = cloth.addStrand({
    id: 'hatRibbonL',
    pinBone: rig.bones.head,
    links: 5,
    length: 0.24,
    offset: [-0.075, 0.18, -0.09],
    outBiasDir: [-0.25, -0.9, -0.35],
    radiusTop: 0.012,
    radiusBottom: 0.01,
    crossSection: 'ribbon',
    stiffness: 0.72,
    damping: 0.09,
  }, skirtMat);
  const ribR = cloth.addStrand({
    id: 'hatRibbonR',
    pinBone: rig.bones.head,
    links: 5,
    length: 0.24,
    offset: [0.075, 0.18, -0.09],
    outBiasDir: [0.25, -0.9, -0.35],
    radiusTop: 0.012,
    radiusBottom: 0.01,
    crossSection: 'ribbon',
    stiffness: 0.72,
    damping: 0.09,
  }, skirtMat);

  if (withHairGuides) {
    for (let i = 0; i < 5; i++) {
      const a = ((i - 2) / 2) * 0.85;
      cloth.addStrand({
        id: `hairGuide${i}`,
        pinBone: rig.bones.head,
        links: 6,
        length: 0.29,
        offset: [Math.sin(a) * 0.105, 0.08, -Math.cos(a) * 0.105],
        outBiasDir: [Math.sin(a) * 0.22, -0.92, -Math.cos(a) * 0.32],
        stiffness: 0.82,
        damping: 0.08,
      });
    }
  }
  cloth.reset();
  return { rig, cloth, skirtMesh, braid, ribL, ribR, skirtMat };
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
  it('wraps wide front/back panels side-seam to side-seam round the hips', () => {
    const { cloth } = makeWideTunicFigure(9, 6);
    const front = cloth.panels[0];
    // Top row (`r = 0`) matches requested flat-pattern arc length (`0.34 m`) wrapped 180° round hips.
    let arcLen = 0;
    for (let c = 0; c < 8; c++) {
      const a = c * 3;
      const b = (c + 1) * 3;
      arcLen += Math.hypot(
        front.pinLocal[b] - front.pinLocal[a],
        front.pinLocal[b + 2] - front.pinLocal[a + 2],
      );
    }
    const leftX = front.pinLocal[0];
    const midX = front.pinLocal[4 * 3];
    const rightX = front.pinLocal[8 * 3];
    const leftZ = front.pinLocal[2];
    const midZ = front.pinLocal[4 * 3 + 2];
    expect(arcLen).toBeGreaterThanOrEqual(0.279);
    expect(rightX - leftX).toBeGreaterThanOrEqual(0.21);
    expect(Math.abs(midX)).toBeLessThan(1e-4);
    expect(midZ - leftZ).toBeGreaterThan(0.05);
    cloth.dispose();
  });

  it('keeps skirt, braid, ribbons, and hair guides outside capsules in run/spin/dash/land', () => {
    const dt = 1 / 60;
    for (const mode of ['run', 'spin', 'dash', 'land'] as const) {
      const { rig, cloth, skirtMesh, skirtMat } = makeEllaFigure('close', true);
      expect(skirtMesh).not.toBeNull();
      // Verify seamless wrap-around skirt UV seam duplicates column 0 into column `segments`.
      const attr = skirtMesh!.geometry.getAttribute('position') as THREE.BufferAttribute;
      const segs = recommendSkirtGrid('close').segments;
      for (let i = 0; i < 45; i++) {
        poseMotion(rig, mode, i * dt);
        cloth.step(dt, 0.8, 0, -0.4);
        const clr = cloth.minClearance();
        expect(Number.isFinite(clr), mode).toBe(true);
        expect(clr, `${mode} frame ${i}`).toBeGreaterThanOrEqual(-1e-4);
        for (const p of cloth.panels) {
          for (let k = 0; k < p.pos.length; k++) expect(Number.isFinite(p.pos[k])).toBe(true);
        }
        for (const s of cloth.strands) {
          for (let k = 0; k < s.pos.length; k++) expect(Number.isFinite(s.pos[k])).toBe(true);
        }
      }
      // Seam col 0 and col `segs` match identically on hem row 1.
      const i0 = (segs + 1);
      const iEnd = i0 + segs;
      expect(attr.getX(i0)).toBeCloseTo(attr.getX(iEnd), 5);
      expect(attr.getY(i0)).toBeCloseTo(attr.getY(iEnd), 5);
      expect(attr.getZ(i0)).toBeCloseTo(attr.getZ(iEnd), 5);
      cloth.dispose();
      skirtMat.dispose();
    }
  });

  it('stays deterministic and survives 20 m teleport cleanly for panels, skirt, and braid', () => {
    const a = makeEllaFigure('phone', true);
    const b = makeEllaFigure('phone', true);
    for (let i = 0; i < 60; i++) {
      poseMotion(a.rig, 'run', i / 60);
      poseMotion(b.rig, 'run', i / 60);
      a.cloth.step(1 / 60, 1.2, 0, 0.6);
      b.cloth.step(1 / 60, 1.2, 0, 0.6);
    }
    expect(Array.from(a.cloth.panels[0].pos)).toEqual(Array.from(b.cloth.panels[0].pos));
    expect(Array.from(a.braid.positions)).toEqual(Array.from(b.braid.positions));

    a.rig.root.position.set(20, 0, -14);
    a.cloth.step(1 / 60, 0, 0, 0);
    expect(a.cloth.minClearance()).toBeGreaterThanOrEqual(-1e-4);
    expect(Math.abs(a.cloth.panels[0].pos[0] - 20)).toBeLessThan(1.0);
    expect(Math.abs(a.braid.positions[9 * 3] - 20)).toBeLessThan(1.0);
    a.cloth.dispose();
    b.cloth.dispose();
    a.skirtMat.dispose();
    b.skirtMat.dispose();
  });

  it('freezes skirt and braid under hitstop (0×) and slows smoothly under noticing (0.5×)', () => {
    const { rig, cloth, skirtMat } = makeEllaFigure('phone', false);
    poseMotion(rig, 'spin', 0.25);
    cloth.step(1 / 60, 2.0, 0, 0, 1.0);
    const skirtSnap = cloth.panels[0].pos.slice();
    const braidSnap = cloth.strands[0].pos.slice();

    poseMotion(rig, 'spin', 0.35);
    cloth.step(1 / 60, 4.0, 0, 0, 0);
    expect(cloth.panels[0].pos).toEqual(skirtSnap);
    expect(cloth.strands[0].pos).toEqual(braidSnap);

    cloth.step(1 / 60, 2.0, 0, 0, 0.5);
    expect(cloth.panels[0].pos).not.toEqual(skirtSnap);
    expect(cloth.strands[0].pos).not.toEqual(braidSnap);
    expect(cloth.minClearance()).toBeGreaterThanOrEqual(-1e-4);
    cloth.dispose();
    skirtMat.dispose();
  });

  it('meets phone budget (<= 0.5 ms) for one Ella with dress + braid + hat ribbons together', () => {
    const frames = 180;
    const ella = makeEllaFigure('phone', false);
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      poseMotion(ella.rig, i % 90 < 45 ? 'run' : 'spin', i / 60);
      ella.cloth.step(1 / 60, 1.0, 0, -0.5);
    }
    const avgEllaMs = (performance.now() - t0) / frames;
    const sg = recommendSkirtGrid('phone');
    console.log(`[wornCloth] phone Ella (dress ${sg.segments}x${sg.rows} + braid 9 + 2 ribbons): ${avgEllaMs.toFixed(3)} ms/frame`);
    expect(avgEllaMs).toBeLessThanOrEqual(0.5);
    ella.cloth.dispose();
    ella.skirtMat.dispose();

    const ellaFull = makeEllaFigure('phone', true);
    const t1 = performance.now();
    for (let i = 0; i < frames; i++) {
      poseMotion(ellaFull.rig, 'run', i / 60);
      ellaFull.cloth.step(1 / 60, 1.0, 0, -0.5);
    }
    const avgEllaFullMs = (performance.now() - t1) / frames;
    console.log(`[wornCloth] phone Ella + 5 loose hair guides: ${avgEllaFullMs.toFixed(3)} ms/frame`);
    expect(avgEllaFullMs).toBeLessThanOrEqual(0.5);
    ellaFull.cloth.dispose();
    ellaFull.skirtMat.dispose();

    const closeElla = makeEllaFigure('close', true);
    const t2 = performance.now();
    for (let i = 0; i < frames; i++) {
      poseMotion(closeElla.rig, 'run', i / 60);
      closeElla.cloth.step(1 / 60, 1.0, 0, -0.5);
    }
    const avgCloseMs = (performance.now() - t2) / frames;
    const csg = recommendSkirtGrid('close');
    console.log(`[wornCloth] close Ella (dress ${csg.segments}x${csg.rows} + braid + 2 ribbons + 5 guides): ${avgCloseMs.toFixed(3)} ms/frame`);
    expect(avgCloseMs).toBeLessThanOrEqual(1.5);
    closeElla.cloth.dispose();
    closeElla.skirtMat.dispose();

    const redPanel = recommendPanelGrid('close', 3.0, 1.5);
    const redSkirt = recommendSkirtGrid('close', 3.0, 1.5);
    expect(redPanel.cols).toBeLessThan(recommendPanelGrid('close').cols);
    expect(redSkirt.segments).toBeLessThan(csg.segments);
  });
});
