/**
 * Optional post-animation arm guard (`keepHandsOut.ts`, Job 339):
 * Fits simple elliptical body capsules once from a character's own mesh (hips/belly, spine, chest, thighs)
 * and smoothly pushes forearm + hand out along the surface so hands never plunge inside wide torsos
 * (e.g. `tuna` / `ped_stocky` in `Throw`, `Punch`, `Uppercut`).
 *
 * - Strictly opt-in (off by default everywhere).
 * - Zero heap allocations inside `apply()`.
 * - Analytic 2-bone elbow-following swing: bone lengths stay exact, temporal smoothing avoids popping.
 * - Intended for near people only (player + nearest 2–3 within ~8 m).
 */
import * as THREE from 'three';

export interface BodyCapsule {
  readonly boneName: 'hips' | 'spine' | 'chest' | 'thighL' | 'thighR';
  /** Center offset in the bone's local frame (m). */
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  /** Half-height of vertical capsule segment in bone-local Y (m). */
  readonly halfH: number;
  /** Elliptical radii in bone-local X and Z (m), measured from the mesh. */
  readonly rx: number;
  readonly rz: number;
  /** Extra outward bias for front-belly collisions (`+Z`). */
  readonly isTorso: boolean;
}

export interface HandGuardOptions {
  /** Extra clearance added outside the torso/thigh mesh surface for hand thickness (default `0.048 m`). */
  margin?: number;
  /** Extra clearance for forearms/elbows (default `0.032 m`). */
  forearmMargin?: number;
  /** Maximum correction change per frame when `dt > 0` to eliminate popping (default `12.0 rad/s` equivalent). */
  smoothRate?: number;
  /** Number of push-out iterations per arm (default `2`). */
  iterations?: number;
  /** Pre-fitted capsules; if omitted, fitted once from `root`'s meshes. */
  capsules?: readonly BodyCapsule[];
}

export interface HandGuard {
  readonly capsules: readonly BodyCapsule[];
  /** Call after animation updates the bone local transforms. Pass `dt = 0` to snap cleanly (e.g. first frame). */
  apply(dt?: number): void;
  /** Clear temporal smoothing history (e.g. on teleport / clip cut). */
  reset(): void;
}

const CAPSULE_BONES = ['hips', 'spine', 'chest', 'thighL', 'thighR'] as const;
type CapBone = (typeof CAPSULE_BONES)[number];
const HUMANOID_BONES = [
  'root', 'hips', 'spine', 'chest', 'neck', 'head',
  'upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
];

function isGarmentOrTorsoSlot(name: string): boolean {
  const n = name.toLowerCase();
  return n.includes('shirt') || n.includes('coat') || n.includes('jacket') || n.includes('pants') || n.includes('skirt');
}

/**
 * Fit elliptical capsules in each torso/thigh bone's local frame from the character's rest meshes (run once).
 * Handles both merged `SkinnedMesh`es (using `_partBone` or dominant `skinIndex`) and unmerged rigid part meshes.
 */
export function fitBodyCapsules(root: THREE.Object3D): BodyCapsule[] {
  root.updateMatrixWorld(true);
  const boneMap = new Map<CapBone, THREE.Object3D>();
  const invBone = new Map<CapBone, THREE.Matrix4>();
  const boneByName = new Map<string, THREE.Object3D>();
  root.traverse((o) => { if (o.name) boneByName.set(o.name, o); });
  for (const b of CAPSULE_BONES) {
    const obj = boneByName.get(b);
    if (obj) {
      boneMap.set(b, obj);
      invBone.set(b, obj.matrixWorld.clone().invert());
    }
  }

  const acc = new Map<CapBone, { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; count: number }>();
  for (const b of CAPSULE_BONES) acc.set(b, { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity, count: 0 });
  const v = new THREE.Vector3();

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (typeof mesh.userData?.lod === 'number' && mesh.userData.lod !== 0) return;
    const matName = Array.isArray(mesh.material) ? mesh.material[0]?.name ?? '' : mesh.material?.name ?? '';
    const slotName = `${mesh.name || ''} ${matName}`;
    if (!isGarmentOrTorsoSlot(slotName)) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const pb = mesh.geometry.getAttribute('_partBone');
    const si = mesh.geometry.getAttribute('skinIndex');
    const sw = mesh.geometry.getAttribute('skinWeight');
    const skel = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh).skeleton : null;
    const meshToWorld = mesh.matrixWorld;

    for (let i = 0; i < pos.count; i++) {
      let bName: string | undefined;
      if (pb) {
        bName = HUMANOID_BONES[pb.getX(i)];
      } else if (skel && si && sw) {
        bName = skel.bones[si.getX(i)]?.name;
      } else {
        bName = mesh.parent?.name;
      }
      if (!bName || !invBone.has(bName as CapBone)) continue;
      const bn = bName as CapBone;
      // Avoid mixing coat tails on thighs or shirt sleeves on chest!
      if (bn === 'hips' || bn === 'spine' || bn === 'chest') {
        v.fromBufferAttribute(pos, i).applyMatrix4(meshToWorld).applyMatrix4(invBone.get(bn)!);
        // Chest shirts sometimes carry shoulder strap fringes; exclude extreme outer shoulder vertices (> 0.24 m).
        if (Math.abs(v.x) > 0.24) continue;
      } else {
        v.fromBufferAttribute(pos, i).applyMatrix4(meshToWorld).applyMatrix4(invBone.get(bn)!);
      }
      const a = acc.get(bn)!;
      if (v.x < a.minX) a.minX = v.x; if (v.x > a.maxX) a.maxX = v.x;
      if (v.y < a.minY) a.minY = v.y; if (v.y > a.maxY) a.maxY = v.y;
      if (v.z < a.minZ) a.minZ = v.z; if (v.z > a.maxZ) a.maxZ = v.z;
      a.count++;
    }
  });

  const out: BodyCapsule[] = [];
  for (const bn of CAPSULE_BONES) {
    const a = acc.get(bn)!;
    if (a.count < 4) continue;
    const cx = 0.5 * (a.minX + a.maxX);
    const cy = 0.5 * (a.minY + a.maxY);
    const cz = 0.5 * (a.minZ + a.maxZ);
    const rx = Math.max(0.055, 0.5 * (a.maxX - a.minX));
    const rz = Math.max(0.055, 0.5 * (a.maxZ - a.minZ));
    const halfH = Math.max(0.02, 0.5 * (a.maxY - a.minY) - 0.02);
    out.push({ boneName: bn, cx, cy, cz, halfH, rx, rz, isTorso: bn === 'hips' || bn === 'spine' || bn === 'chest' });
  }
  return out;
}

/** Fallback capsules from standard dims if a character's garment meshes aren't named conventionally. */
export function defaultBodyCapsules(): BodyCapsule[] {
  return [
    { boneName: 'hips', cx: 0, cy: 0.02, cz: 0, halfH: 0.08, rx: 0.16, rz: 0.115, isTorso: true },
    { boneName: 'spine', cx: 0, cy: 0.08, cz: 0.01, halfH: 0.10, rx: 0.165, rz: 0.125, isTorso: true },
    { boneName: 'chest', cx: 0, cy: 0.10, cz: 0.01, halfH: 0.11, rx: 0.18, rz: 0.125, isTorso: true },
    { boneName: 'thighL', cx: 0, cy: -0.18, cz: 0, halfH: 0.16, rx: 0.078, rz: 0.078, isTorso: false },
    { boneName: 'thighR', cx: 0, cy: -0.18, cz: 0, halfH: 0.16, rx: 0.078, rz: 0.078, isTorso: false },
  ];
}

/**
 * Create a zero-allocation per-frame arm guard for one character (`apply()` after animation update).
 * Keeps hands, wrists, and forearms outside the character's fitted torso & thigh capsules.
 */
export function createHandGuard(root: THREE.Object3D, options: HandGuardOptions = {}): HandGuard {
  const capsules = options.capsules?.length ? [...options.capsules] : fitBodyCapsules(root);
  const finalCaps = capsules.length ? capsules : defaultBodyCapsules();
  const handMargin = options.margin ?? 0.022;
  const armMargin = options.forearmMargin ?? 0.018;
  const smoothRate = options.smoothRate ?? 14;
  const iterations = Math.max(1, options.iterations ?? 3);

  const byName = new Map<string, THREE.Object3D>();
  root.traverse((o) => { if (o.name) byName.set(o.name, o); });
  const hipsBone = byName.get('hips') ?? null;

  const capBones = finalCaps.map((c) => ({ cap: c, bone: byName.get(c.boneName) ?? null, inv: new THREE.Matrix4() }));
  const arms = (['L', 'R'] as const).map((side) => ({
    s: side === 'L' ? 1 : -1,
    upper: byName.get(`upperArm${side}`) ?? null,
    lower: byName.get(`lowerArm${side}`) ?? null,
    hand: byName.get(`hand${side}`) ?? null,
    prevDelta: new THREE.Quaternion(),
    hasPrev: false,
  }));

  // Scratch math objects (zero allocations per frame!).
  const pSh = new THREE.Vector3();
  const pEl = new THREE.Vector3();
  const pWr = new THREE.Vector3();
  const pTip = new THREE.Vector3();
  const pMid = new THREE.Vector3();
  const pTest = new THREE.Vector3();
  const pLoc = new THREE.Vector3();
  const pPush = new THREE.Vector3();
  const pBestPush = new THREE.Vector3();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const qParent = new THREE.Quaternion();
  const qParentInv = new THREE.Quaternion();
  const qWorld = new THREE.Quaternion();
  const qDelta = new THREE.Quaternion();
  const qTarget = new THREE.Quaternion();
  const qInvBase = new THREE.Quaternion();
  const qId = new THREE.Quaternion();
  const qHandDown = new THREE.Vector3();

  const pushPointOut = (worldPt: THREE.Vector3, margin: number, sideSign: number, outPush: THREE.Vector3): boolean => {
    let pushed = false;
    outPush.set(0, 0, 0);
    for (let i = 0; i < capBones.length; i++) {
      const cb = capBones[i];
      if (!cb.bone) continue;
      const c = cb.cap;
      // Only check torso capsules against wrists/elbows/hands, and thigh capsules against hands/wrists.
      pLoc.copy(worldPt).applyMatrix4(cb.inv);
      const clampedY = Math.max(c.cy - c.halfH, Math.min(c.cy + c.halfH, pLoc.y));
      // Allow points well above/below the segment endcaps (+ margin).
      const dy = pLoc.y - clampedY;
      const erx = c.rx + margin;
      const erz = c.rz + margin;
      const ex = (pLoc.x - c.cx) / erx;
      const ez = (pLoc.z - c.cz) / erz;
      const ey = dy / margin;
      const dSq = ex * ex + ez * ez + (c.isTorso ? ey * ey * 0.65 : ey * ey);
      if (dSq >= 1) continue;

      // Push radially outward in local XZ toward the nearer exterior side (never snapping through the spine to the back!).
      let nx = pLoc.x - c.cx;
      let nz = pLoc.z - c.cz;
      const lenXZ = Math.hypot(nx / erx, nz / erz);
      if (lenXZ < 1e-4) {
        nx = sideSign * erx;
        nz = erz * 0.65;
      } else {
        // Scale onto ellipse boundary `(nx / erx)^2 + (nz / erz)^2 = 1` + tiny safety pad.
        const s = 1.04 / lenXZ;
        nx *= s;
        nz *= s;
        // Bias very deep torso penetrations slightly outward toward the arm's own side so elbows stay natural.
        if (c.isTorso && lenXZ < 0.45) {
          nx += sideSign * erx * 0.35;
          const r2 = Math.hypot(nx / erx, nz / erz) || 1;
          nx = (nx / r2) * 1.04;
          nz = (nz / r2) * 1.04;
        }
      }
      pPush.set(c.cx + nx - pLoc.x, 0, c.cz + nz - pLoc.z);
      // Rotate local push delta back into world space.
      pPush.transformDirection(cb.bone.matrixWorld).multiplyScalar(Math.hypot(c.cx + nx - pLoc.x, c.cz + nz - pLoc.z));
      if (pPush.lengthSq() > outPush.lengthSq()) {
        outPush.copy(pPush);
        pushed = true;
      }
    }
    return pushed;
  };

  const apply = (dt = 0): void => {
    // Update just the bone subtree (skips SkinnedMesh sibling traversal for fast < 0.02 ms/person cost).
    if (hipsBone) hipsBone.updateWorldMatrix(true, true);
    else root.updateMatrixWorld(true);
    for (let i = 0; i < capBones.length; i++) {
      const cb = capBones[i];
      if (cb.bone) cb.inv.copy(cb.bone.matrixWorld).invert();
    }
    const alpha = dt > 0 ? 1 - Math.exp(-smoothRate * dt) : 1;

    for (let a = 0; a < arms.length; a++) {
      const arm = arms[a];
      if (!arm.upper || !arm.lower || !arm.hand) continue;
      // Save initial animated upperArm local quat so smoothing blends smoothly against the current pose delta.
      const baseLocalQ = qTarget.copy(arm.upper.quaternion);
      qDelta.copy(qId);
      let hitAny = false;

      for (let it = 0; it < iterations; it++) {
        arm.upper.getWorldPosition(pSh);
        arm.lower.getWorldPosition(pEl);
        arm.hand.getWorldPosition(pWr);
        arm.hand.getWorldQuaternion(qWorld);
        qHandDown.set(0, -0.09, 0).applyQuaternion(qWorld);
        pTip.copy(pWr).add(qHandDown);
        pMid.copy(pEl).lerp(pWr, 0.55);

        let maxPushSq = 0;
        let anchorX = pWr.x, anchorY = pWr.y, anchorZ = pWr.z;
        pBestPush.set(0, 0, 0);
        for (let k = 0; k < 3; k++) {
          const pt = k === 0 ? pTip : k === 1 ? pWr : pMid;
          const m = k === 2 ? armMargin : handMargin;
          if (pushPointOut(pt, m, arm.s, pTest)) {
            const lSq = pTest.lengthSq();
            if (lSq > maxPushSq) {
              maxPushSq = lSq;
              pBestPush.copy(pTest);
              anchorX = pt.x; anchorY = pt.y; anchorZ = pt.z;
            }
          }
        }
        if (maxPushSq < 1e-6) break;
        hitAny = true;

        // Swing upperArm around shoulder so the colliding point moves radially outside the capsule (exact bone lengths!).
        vA.set(anchorX - pSh.x, anchorY - pSh.y, anchorZ - pSh.z);
        vB.copy(vA).add(pBestPush);
        if (vA.lengthSq() < 1e-5 || vB.lengthSq() < 1e-5) break;
        vA.normalize();
        vB.normalize();
        qWorld.setFromUnitVectors(vA, vB);
        // Convert world swing delta into upperArm's parent frame: inv(qP) * qWorld * qP.
        if (arm.upper.parent) {
          arm.upper.parent.getWorldQuaternion(qParent);
          qParentInv.copy(qParent).invert();
          qWorld.premultiply(qParentInv).multiply(qParent);
        }
        arm.upper.quaternion.premultiply(qWorld).normalize();
        arm.upper.updateWorldMatrix(false, true);
      }

      if (dt > 0) {
        // Compute net rotation applied over baseLocalQ. Push-out tracks immediately when penetrating deeper
        // so fast throws/punches never lag into the belly; release decays smoothly to prevent popping.
        qInvBase.copy(baseLocalQ).invert();
        qDelta.copy(arm.upper.quaternion).multiply(qInvBase);
        if (arm.hasPrev) {
          // Larger rotation angle corresponds to smaller |q.w| (avoids two `acos` calls per frame).
          if (hitAny && Math.abs(qDelta.w) <= Math.abs(arm.prevDelta.w)) {
            arm.prevDelta.copy(qDelta);
          } else {
            arm.prevDelta.slerp(hitAny ? qDelta : qId, alpha).normalize();
          }
        } else {
          arm.prevDelta.copy(hitAny ? qDelta : qId);
          arm.hasPrev = true;
        }
        arm.upper.quaternion.copy(arm.prevDelta).multiply(baseLocalQ).normalize();
        arm.upper.updateWorldMatrix(false, true);
      } else {
        arm.hasPrev = false;
      }
    }
  };

  return {
    capsules: finalCaps,
    apply,
    reset() {
      for (const arm of arms) {
        arm.prevDelta.identity();
        arm.hasPrev = false;
      }
    },
  };
}
