/**
 * Job 186 — Rare white-tailed deer herds (`3` deer per site: buck, doe, young buck) standing
 * right at Night Drive's real Ozark forest edge (never on the road or shoulder!).
 *
 * - Strictly 4 rare rural wooded sites across the 343 km I-44 corridor (~every 50 miles),
 *   auto-snapped off bridges, billboards, and exit pads onto gentle verge ground (`rightEdge + 3.4..6.4 m`).
 * - Pure CPU LBS skinning + vertex colors baked once from `evaluateAnimalGroom` (`src/experimental/animals`)
 *   merged into 1 body/antler/nose/hoof draw + 1 glossy eyes/tapetum-eyeshine draw per visible herd:
 *   `0` draws when > 260 m away, `2` draws / `~13.8k` tris when lit by headlights, `0` in-drive compiles!
 */
import * as THREE from 'three/webgpu';
import {
  atan, attribute, clamp, dot, exp, float, Fn, length, max, mix, normalWorld, positionWorld,
  pow, smoothstep, vec2, vec3,
} from 'three/tsl';
import {
  ANIMAL_COAT_PROFILES,
  AnimalWalker,
  DEER_PARAMS,
  buildAnimalMesh,
  evaluateAnimalGroom,
  type AnimalFeatureMesh,
  type AnimalGroomSample,
  type AnimalParams,
} from '../../../src/experimental/animals';
import type { RouteService, Vec3d } from '../contract';
import { beamCandela } from '../light/beams';
import { ditherNight, evalLights, LED_TINT, MOON_TINT, nightState } from '../light/nightShader';
import { AIR, HALF_MAX, uExposure } from '../light/units';
import type { FlattenPad } from './placeHost';
import type { TreeClearZone } from './roadsideInstancer';

const RARE_TARGET_STATIONS = [68_000, 148_000, 212_000, 286_000] as const;
const VISIBLE_DIST_M = 260;

export interface DeerSiteInfo {
  readonly index: number;
  readonly s: number;
  readonly lat: number;
  readonly wx: number;
  readonly wy: number;
  readonly wz: number;
  readonly tris: number;
}

interface DeerHerdNode {
  readonly info: DeerSiteInfo;
  readonly group: THREE.Group;
}

interface MergeBuf {
  pos: number[];
  nrm: number[];
  col: number[];
  idx: number[];
}

function makeDeerBodyMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = 'night-drive-deer-body';
  mat.colorNode = Fn(() => {
    const p = positionWorld.toVar();
    const n = normalWorld.normalize().toVar();
    const vc = attribute('color', 'vec3');
    const sum = evalLights(p, n, vc, vc.mul(0.08), null, false);
    const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.35), float(2.8), nightState.wetness))));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.6));
    return ditherNight(clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.86)).mul(uExposure), 0.0, HALF_MAX));
  })();
  return mat;
}

function makeDeerEyeMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.name = 'night-drive-deer-eyes';
  mat.colorNode = Fn(() => {
    const p = positionWorld.toVar();
    const n = normalWorld.normalize().toVar();
    const toEye = p.negate().toVar();
    const eyeD = max(length(toEye), 0.1).toVar();
    const vDir = toEye.div(eyeD).toVar();
    const baseDark = evalLights(p, n, vec3(0.015, 0.012, 0.010), vec3(0.0), null, false);
    // Retroreflective green-gold tapetum eyeshine: ONLY lights up when real headlamp beams strike the deer!
    const shine = vec3(0).toVar();
    const right = nightState.lampRight;
    const ahead = nightState.lampFwd;
    for (const side of [-0.76, 0.76]) {
      const lp = nightState.lampPos.add(right.mul(side)).toVar();
      const d = p.sub(lp).toVar();
      const r2 = max(dot(d, d), 2.0).toVar();
      const dist = r2.sqrt().toVar();
      const lToP = d.div(dist).toVar();
      const fwd = dot(d, ahead).toVar();
      const hAng = atan(dot(d, right).div(max(fwd, 0.08))).mul(180 / Math.PI);
      const vAng = atan(d.y.div(max(length(vec2(fwd, dot(d, right))), 0.08))).mul(180 / Math.PI);
      const cd = beamCandela(hAng, vAng).toVar();
      const lx = mix(cd.x, cd.y, nightState.highBeam).div(r2).mul(smoothstep(2.0, 8.0, fwd)).mul(nightState.headlampsOn).mul(exp(dist.mul(-AIR)));
      const retro = pow(max(dot(vDir, lToP.negate()), 0.0), 10.0).mul(max(dot(n, lToP.negate()), 0.08));
      shine.addAssign(vec3(0.82 * LED_TINT.x, 1.0 * LED_TINT.y, 0.56 * LED_TINT.z).mul(lx).mul(retro).mul(0.85));
    }
    const fogT = float(1.0).sub(exp(eyeD.mul(-AIR * 0.8)));
    return ditherNight(clamp(mix(baseDark.add(shine), vec3(0), clamp(fogT, 0.0, 0.75)).mul(uExposure), 0.0, HALF_MAX));
  })();
  return mat;
}

/** Bake one skinned mesh slice into `dst` using CPU linear-blend skinning & constant/groomed linear RGB vertex color. */
function bakeSkinnedPart(
  dst: MergeBuf,
  pos: Float32Array,
  nrm: Float32Array,
  indices: Uint16Array,
  skinIdx: Uint8Array,
  skinW: Float32Array,
  mats: Float32Array,
  colorAt: (restX: number, restY: number, restZ: number, nx: number, ny: number, nz: number, out: THREE.Color) => void,
): void {
  const baseV = dst.pos.length / 3;
  const vCount = pos.length / 3;
  const c = new THREE.Color();
  for (let i = 0; i < vCount; i++) {
    const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
    const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    let rx = 0, ry = 0, rz = 0;
    let rnx = 0, rny = 0, rnz = 0;
    for (let k = 0; k < 4; k++) {
      const w = skinW[i * 4 + k];
      if (w <= 1e-5) continue;
      const o = skinIdx[i * 4 + k] * 16;
      rx += w * (mats[o] * px + mats[o + 4] * py + mats[o + 8] * pz + mats[o + 12]);
      ry += w * (mats[o + 1] * px + mats[o + 5] * py + mats[o + 9] * pz + mats[o + 13]);
      rz += w * (mats[o + 2] * px + mats[o + 6] * py + mats[o + 10] * pz + mats[o + 14]);
      rnx += w * (mats[o] * nx + mats[o + 4] * ny + mats[o + 8] * nz);
      rny += w * (mats[o + 1] * nx + mats[o + 5] * ny + mats[o + 9] * nz);
      rnz += w * (mats[o + 2] * nx + mats[o + 6] * ny + mats[o + 10] * nz);
    }
    const nl = Math.hypot(rnx, rny, rnz) || 1;
    colorAt(px, py, pz, nx, ny, nz, c);
    dst.pos.push(rx, ry, rz);
    dst.nrm.push(rnx / nl, rny / nl, rnz / nl);
    dst.col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < indices.length; i++) dst.idx.push(baseV + indices[i]);
}

function makeBufGeo(buf: MergeBuf): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  g.setIndex(buf.idx);
  return g;
}

function buildHerdAtLocalOrigin(
  members: readonly {
    params: AnimalParams;
    lx: number;
    ly: number;
    lz: number;
    yaw: number;
    lookTarget: { x: number; y: number; z: number };
  }[],
  bodyMat: THREE.Material,
  eyeMat: THREE.Material,
): { group: THREE.Group; tris: number } {
  const bodyBuf: MergeBuf = { pos: [], nrm: [], col: [], idx: [] };
  const eyeBuf: MergeBuf = { pos: [], nrm: [], col: [], idx: [] };
  const profile = ANIMAL_COAT_PROFILES.deer;
  const cMain = new THREE.Color(profile.main);
  const cLight = new THREE.Color(profile.light);
  const cDark = new THREE.Color(profile.dark);
  const cAntler = new THREE.Color(profile.antlerColor);
  const cHoof = new THREE.Color(profile.hoofColor);
  const cNose = new THREE.Color(profile.noseColor);
  const cEye = new THREE.Color(0x0c0b09);
  const scratch: AnimalGroomSample = { wayX: 0, wayY: 0, wayZ: 0, flat: 0.8, length: 0.02, light: 0, dark: 0, thick: 1, open: 1 };

  for (const m of members) {
    const built = buildAnimalMesh(m.params, 'low');
    const walker = new AnimalWalker(m.params, () => m.ly);
    walker.x = m.lx;
    walker.z = m.lz;
    walker.yaw = m.yaw;
    walker.poseAtPhase(0, 'stand', 0);
    walker.lookAt(m.lookTarget);
    const pose = walker.poseAtPhase(0, 'stand', 0);

    // Sculpted single-skin fur coat baked cleanly onto vertex colors (zero FurCoat overhead!).
    bakeSkinnedPart(
      bodyBuf,
      built.positions,
      built.normals,
      built.indices,
      built.skinIndices,
      built.skinWeights,
      pose.skinMatrices,
      (x, y, z, nx, ny, nz, out) => {
        evaluateAnimalGroom(x, y, z, nx, ny, nz, m.params, built.skeleton, scratch);
        out.copy(cMain).lerp(cDark, scratch.dark * 0.82).lerp(cLight, scratch.light * 0.90);
      },
    );
    // Glossy dark wet deer nose pad
    bakeSkinnedPart(
      bodyBuf, built.nose.positions, built.nose.normals, built.nose.indices,
      built.nose.skinIndices, built.nose.skinWeights, pose.skinMatrices,
      (_x, _y, _z, _nx, _ny, _nz, out) => { out.copy(cNose); },
    );
    // Antlers (above knee) & dark hooves (near ground)
    if (built.hardParts) {
      const hp: AnimalFeatureMesh = built.hardParts;
      bakeSkinnedPart(
        bodyBuf, hp.positions, hp.normals, hp.indices, hp.skinIndices, hp.skinWeights, pose.skinMatrices,
        (_x, y, _z, _nx, _ny, _nz, out) => { out.copy(y > 0.35 ? cAntler : cHoof); },
      );
    }
    // Glossy eyes with tapetum retroreflection
    bakeSkinnedPart(
      eyeBuf, built.eyes.positions, built.eyes.normals, built.eyes.indices,
      built.eyes.skinIndices, built.eyes.skinWeights, pose.skinMatrices,
      (_x, _y, _z, _nx, _ny, _nz, out) => { out.copy(cEye); },
    );
  }

  const group = new THREE.Group();
  const bodyMesh = new THREE.Mesh(makeBufGeo(bodyBuf), bodyMat);
  bodyMesh.name = 'night-drive-deer-body';
  bodyMesh.frustumCulled = false;
  const eyeMesh = new THREE.Mesh(makeBufGeo(eyeBuf), eyeMat);
  eyeMesh.name = 'night-drive-deer-eyes';
  eyeMesh.frustumCulled = false;
  group.add(bodyMesh, eyeMesh);
  return { group, tris: Math.round((bodyBuf.idx.length + eyeBuf.idx.length) / 3) };
}

/** Manages 4 rare rural forest-edge herds of 3 deer along I-44 westbound. */
export class ForestEdgeDeerHost {
  readonly group = new THREE.Group();
  readonly sites: DeerSiteInfo[] = [];
  private readonly herds: DeerHerdNode[] = [];
  readonly bodyMat: THREE.MeshBasicNodeMaterial;
  readonly eyeMat: THREE.MeshBasicNodeMaterial;

  constructor(
    service: RouteService,
    clearZones: readonly TreeClearZone[],
    pads: readonly FlattenPad[],
  ) {
    this.group.name = 'night-drive-forest-deer';
    this.bodyMat = makeDeerBodyMaterial();
    this.eyeMat = makeDeerEyeMaterial();

    const doeParams: AnimalParams = {
      ...DEER_PARAMS, name: 'doe', antlerScale: 0, shoulderHeight: 0.90, trunkLength: 0.90, neckLength: 0.39,
    };
    const youngBuckParams: AnimalParams = {
      ...DEER_PARAMS, name: 'young_buck', antlerScale: 0.44, shoulderHeight: 0.84, trunkLength: 0.84, neckLength: 0.36,
    };

    const isBlocked = (s: number, lat: number, wx: number, wz: number): boolean => {
      for (const p of pads) {
        const dx = wx - p.ox;
        const dz = wz - p.oz;
        const c = Math.cos(p.yaw);
        const sn = Math.sin(p.yaw);
        const lx = dx * c - dz * sn;
        const lz = dx * sn + dz * c;
        if (Math.abs(lx - p.cx) < p.hx + p.fade + 20 && Math.abs(lz - p.cz) < p.hz + p.fade + 20) return true;
      }
      for (const z of clearZones) {
        if (Math.abs(s - z.s) < z.radius + 12 && Math.abs(lat - z.offset) < z.radius + 8) return true;
      }
      return false;
    };

    /** Match `roadWorker.ts` verge height blend so all 4 hooves sit cleanly ON the grass (never sunk in a ditch!). */
    const vergeY = (s: number, lat: number): { wy: number; gRaw: number; rightEdge: number } => {
      const fs = service.sample({ way: 'wb', s, offset: 0 });
      const rightEdge = fs.lanes * 0.5 * fs.laneWidth + fs.shoulderRight;
      const gRaw = service.groundOffsetY('wb', s, lat);
      const distOut = Math.max(0, Math.abs(lat) - rightEdge);
      const blend = Math.min(1, distOut / 10);
      const gClamped = distOut < 2.8 ? Math.min(0, gRaw) : Math.min(gRaw, (distOut - 2.2) * 0.55);
      const wy = fs.position[1] - Math.tan(fs.bank ?? 0) * lat + gClamped * blend;
      return { wy, gRaw, rightEdge };
    };

    RARE_TARGET_STATIONS.forEach((targetS, idx) => {
      // Snap cleanly to a level non-bridge rural forest-edge verge (NEVER on road/shoulder/fill guardrail!).
      let chosenS: number = targetS;
      let chosenLat = 10.2;
      let found = false;
      for (let off = 0; off <= 1200; off += 16) {
        const s = targetS + off;
        if (s < service.range[0] + 500 || s > service.range[1] - 500) continue;
        const f0 = service.sample({ way: 'wb', s: s - 16, offset: 0 });
        const f = service.sample({ way: 'wb', s, offset: 0 });
        const f1 = service.sample({ way: 'wb', s: s + 16, offset: 0 });
        if (f0.bridge || f.bridge || f1.bridge) continue;
        const rightEdge = f.lanes * 0.5 * f.laneWidth + f.shoulderRight;
        const lat = rightEdge + 2.8;
        const wx = f.position[0] + f.right[0] * lat;
        const wz = f.position[2] + f.right[2] * lat;
        if (isBlocked(s, lat, wx, wz)) continue;
        const v0 = vergeY(s, rightEdge + 2.6);
        const v1 = vergeY(s, rightEdge + 6.4);
        if (Math.abs(v0.gRaw) > 0.9 || Math.abs(v1.gRaw) > 1.2 || Math.abs(v1.wy - v0.wy) > 0.85) continue;
        chosenS = s;
        chosenLat = lat;
        found = true;
        break;
      }
      if (!found) return;

      const f = service.sample({ way: 'wb', s: chosenS, offset: 0 });
      const { wy: anchorWy, rightEdge } = vergeY(chosenS, chosenLat);
      const anchorWx = f.position[0] + f.right[0] * chosenLat;
      const anchorWz = f.position[2] + f.right[2] * chosenLat;

      const toRel = (ds: number, lat: number, isRoad = false): { x: number; y: number; z: number } => {
        const fs = service.sample({ way: 'wb', s: chosenS + ds, offset: 0 });
        const wy = isRoad
          ? fs.position[1] - Math.tan(fs.bank ?? 0) * lat
          : vergeY(chosenS + ds, lat).wy;
        return {
          x: fs.position[0] + fs.right[0] * lat - anchorWx,
          y: wy - anchorWy,
          z: fs.position[2] + fs.right[2] * lat - anchorWz,
        };
      };

      // Stand firmly on verge grass right beside the real Ozark forest line (NEVER on pavement or shoulder!).
      const pBuck = toRel(0, chosenLat);
      const pDoe = toRel(2.8, rightEdge + 4.3);
      const pYoung = toRel(-2.4, rightEdge + 5.7);
      // Approaching westbound car headlights lie at `s - 22 m`, lane offset `+1.83 m`!
      const pCarUp = toRel(-22, 1.83, true);
      pCarUp.y += 2.45; // Lead buck lifts head UP into the approaching headlights!
      const pCarEye = toRel(-24, 1.83, true);
      pCarEye.y += 1.35;

      // Face slightly obliquely toward the road so headlights sweep across sleek profile + white throat + face!
      const roadFacingYaw = Math.atan2(-f.right[0], -f.right[2]);
      const built = buildHerdAtLocalOrigin(
        [
          { params: DEER_PARAMS, lx: pBuck.x, ly: pBuck.y, lz: pBuck.z, yaw: roadFacingYaw + 0.36, lookTarget: pCarUp },
          { params: doeParams, lx: pDoe.x, ly: pDoe.y, lz: pDoe.z, yaw: roadFacingYaw - 0.14, lookTarget: pCarEye },
          { params: youngBuckParams, lx: pYoung.x, ly: pYoung.y, lz: pYoung.z, yaw: roadFacingYaw + 0.22, lookTarget: pCarEye },
        ],
        this.bodyMat,
        this.eyeMat,
      );
      built.group.visible = false;
      this.group.add(built.group);

      const info: DeerSiteInfo = {
        index: idx,
        s: chosenS,
        lat: chosenLat,
        wx: anchorWx,
        wy: anchorWy,
        wz: anchorWz,
        tris: built.tris,
      };
      this.sites.push(info);
      this.herds.push({ info, group: built.group });
    });
  }

  update(origin: Vec3d, playerS: number): void {
    for (const h of this.herds) {
      const ds = Math.abs(playerS - h.info.s);
      const vis = ds <= VISIBLE_DIST_M;
      h.group.visible = vis;
      if (vis) {
        h.group.position.set(
          h.info.wx - origin[0],
          h.info.wy - origin[1],
          h.info.wz - origin[2],
        );
      }
    }
  }
}
