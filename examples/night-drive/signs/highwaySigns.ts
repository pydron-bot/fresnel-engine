/**
 * True-size MUTCD Interstate guide signs, exit gore signs, speed-limit plaques, and reference markers
 * for I-44 Exits 247 (Union / US 50), 242 (MO AH), 240 (St. Clair / MO 47), and 239 (St. Clair / MO 30).
 *
 * Uses the real bundled federal highway sign fonts (`road-plain-C/D/E/EM.woff2`) and packs every sign
 * face into ONE `2048×1024` CanvasTexture atlas behind the startup loader (zero in-drive compiles!).
 * Signs mount on galvanized breakaway I-beam posts (roadside) or steel overhead trusses.
 */
import * as THREE from 'three/webgpu';
import type { ExitDef, RouteService, Vec3d } from '../contract';
import { makeNightLitMaterial, makeRetroSignMaterial } from '../light/nightShader';
import fontEUrl from './fonts/road-plain-E.woff2?url';
import fontEMUrl from './fonts/road-plain-EM.woff2?url';
import fontDUrl from './fonts/road-plain-D.woff2?url';
import fontCUrl from './fonts/road-plain-C.woff2?url';

interface SignSlot {
  readonly uv: [number, number, number, number]; // u0, v0, u1, v1
  readonly w: number;
  readonly h: number;
}

interface PlacedSign {
  readonly wx: number;
  readonly wy: number;
  readonly wz: number;
  readonly yaw: number;
  readonly w: number;
  readonly h: number;
  readonly centerY: number;
  readonly mesh: THREE.Mesh;
  readonly posts: { offX: number; postH: number; sx: number; sz: number }[];
  readonly s: number;
}

async function loadRoadFonts(): Promise<void> {
  const defs: [string, string][] = [
    ['RoadPlainE', fontEUrl],
    ['RoadPlainEM', fontEMUrl],
    ['RoadPlainD', fontDUrl],
    ['RoadPlainC', fontCUrl],
  ];
  await Promise.all(defs.map(async ([family, url]) => {
    try {
      const f = new FontFace(family, `url(${url})`);
      await f.load();
      document.fonts.add(f);
    } catch {
      // Fallback cleanly to sans-serif if font blocked.
    }
  }));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawGuideSign(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  exitNum: string, lines: string[], foot: string, hasTab: boolean,
): void {
  // MUTCD Interstate Green #006B54
  ctx.fillStyle = '#006b54';
  roundRect(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 7;
  roundRect(ctx, x + 8, y + 8, w - 16, h - 16, 10);
  ctx.stroke();

  if (hasTab) {
    const tw = Math.min(w * 0.38, 170), th = 40;
    const tx = x + w - tw - 18, ty = y + 14;
    ctx.fillStyle = '#005642';
    roundRect(ctx, tx, ty, tw, th, 7);
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 4;
    roundRect(ctx, tx + 3, ty + 3, tw - 6, th - 6, 5);
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px "RoadPlainE", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`EXIT ${exitNum}`, tx + tw * 0.5, ty + th * 0.52);
  }

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const startY = y + h * (hasTab ? 0.42 : 0.34);
  const stepY = h * 0.22;
  ctx.font = 'bold 40px "RoadPlainD", sans-serif';
  lines.forEach((ln, i) => ctx.fillText(ln, x + w * 0.5, startY + i * stepY, w - 46));
  ctx.font = 'bold 30px "RoadPlainD", sans-serif';
  ctx.fillText(foot, x + w * 0.5, y + h - 34, w - 46);
}

function drawGoreSign(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, exitNum: string): void {
  ctx.fillStyle = '#006b54';
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  roundRect(ctx, x + 7, y + 7, w - 14, h - 14, 7);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 28px "RoadPlainD", sans-serif';
  ctx.fillText('EXIT', x + w * 0.38, y + h * 0.34);
  ctx.font = 'bold 48px "RoadPlainD", sans-serif';
  ctx.fillText(exitNum, x + w * 0.38, y + h * 0.70);
  // Up-right gore arrow
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.70, y + h * 0.75);
  ctx.lineTo(x + w * 0.84, y + h * 0.34);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + w * 0.73, y + h * 0.37);
  ctx.lineTo(x + w * 0.84, y + h * 0.34);
  ctx.lineTo(x + w * 0.88, y + h * 0.45);
  ctx.stroke();
}

function drawSpeedSign(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, mph: string): void {
  ctx.fillStyle = '#f1f5f9';
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 8;
  roundRect(ctx, x + 8, y + 8, w - 16, h - 16, 7);
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 26px "RoadPlainD", sans-serif';
  ctx.fillText('SPEED', x + w * 0.5, y + h * 0.19);
  ctx.fillText('LIMIT', x + w * 0.5, y + h * 0.36);
  ctx.font = 'bold 80px "RoadPlainD", sans-serif';
  ctx.fillText(mph, x + w * 0.5, y + h * 0.72);
}

function drawMileMarker(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, mp: string): void {
  ctx.fillStyle = '#006b54';
  roundRect(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 5;
  roundRect(ctx, x + 5, y + 5, w - 10, h - 10, 5);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 26px "RoadPlainC", sans-serif';
  ctx.fillText('MILE', x + w * 0.5, y + h * 0.20);
  ctx.font = 'bold 54px "RoadPlainC", sans-serif';
  for (let i = 0; i < mp.length; i++) {
    ctx.fillText(mp[i], x + w * 0.5, y + h * (0.40 + i * 0.22));
  }
}

export class HighwaySigns {
  readonly group = new THREE.Group();
  private readonly signs: PlacedSign[] = [];
  private readonly tex: THREE.CanvasTexture;
  private readonly signMat: THREE.MeshBasicNodeMaterial;
  private readonly postMat: THREE.MeshBasicNodeMaterial;
  private readonly postGeo: THREE.BoxGeometry;
  private readonly postIM: THREE.InstancedMesh;
  private readonly tmpObj = new THREE.Object3D();

  private constructor(tex: THREE.CanvasTexture, signMat: THREE.MeshBasicNodeMaterial, postMat: THREE.MeshBasicNodeMaterial, signs: PlacedSign[]) {
    this.group.name = 'night-drive-highway-signs';
    this.tex = tex;
    this.signMat = signMat;
    this.postMat = postMat;
    this.signs = signs;
    this.postGeo = new THREE.BoxGeometry(1, 1, 1);
    this.postIM = new THREE.InstancedMesh(this.postGeo, postMat, 64);
    this.postIM.count = 0;
    this.postIM.frustumCulled = false;
    this.group.add(this.postIM);
    for (const s of signs) this.group.add(s.mesh);
  }

  static async create(service: RouteService): Promise<HighwaySigns> {
    await loadRoadFonts();

    const cv = document.createElement('canvas');
    cv.width = 2048;
    cv.height = 2048;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#006b54';
    ctx.fillRect(0, 0, cv.width, cv.height);

    const atlasSlots = new Map<string, SignSlot>();
    const uvOf = (px: number, py: number, pw: number, ph: number): [number, number, number, number] => [
      px / cv.width,
      1 - (py + ph) / cv.height,
      (px + pw) / cv.width,
      1 - py / cv.height,
    ];

    const majorNums = ['247', '242', '240', '239', '225', '208', '195', '185', '159', '130', '100', '88', '84'];
    const allExits: ExitDef[] = service.exitsInRange(0, service.length)
      .filter((e) => e.way === 'wb' && majorNums.includes(e.number));

    // Pack 13 major town interchanges cleanly into 2048x2048 (4 cols × 7 rows, zero runtime compiles!).
    allExits.slice(0, 13).forEach((ex, i) => {
      const col = (i % 4) * 504 + 16;
      const row = Math.floor(i / 4) * 440 + 16;
      const town = ex.number === '84' ? "Glimmerjack's" : (ex.destinations[0] ?? `Exit ${ex.number}`);
      const lines = [ex.routes.slice(0, 2).join(' / ') || `EXIT ${ex.number}`, town];
      drawGuideSign(ctx, col, row, 476, 224, ex.number, lines, '1/2 MILE', true);
      atlasSlots.set(`${ex.id}:half`, { uv: uvOf(col, row, 476, 224), w: 5.5, h: 2.65 });

      drawGoreSign(ctx, col + 100, row + 238, 260, 170, ex.number);
      atlasSlots.set(`${ex.id}:gore`, { uv: uvOf(col + 100, row + 238, 260, 170), w: 2.4, h: 1.60 });
    });

    drawSpeedSign(ctx, 18, 1800, 160, 190, '70');
    atlasSlots.set('speed70', { uv: uvOf(18, 1800, 160, 190), w: 1.25, h: 1.5 });

    // Mileposts for Union->St. Clair + major towns along 213 mi
    const mps = [275, 247, 246, 245, 244, 243, 242, 241, 240, 239, 238, 225, 208, 195, 185, 159, 130, 100, 88, 84];
    mps.forEach((mpNum, i) => {
      const mp = String(mpNum);
      const mx = 200 + i * 90;
      if (mx + 84 < 2048) {
        drawMileMarker(ctx, mx, 1810, 80, 170, mp);
        atlasSlots.set(`mp:${mp}`, { uv: uvOf(mx, 1810, 80, 170), w: 0.36, h: 0.72 });
      }
    });

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    const signMat = makeRetroSignMaterial(tex);
    const postMat = makeNightLitMaterial('night-drive-sign-post', [0.32, 0.34, 0.36], 0.025);
    const placed: PlacedSign[] = [];

    const addSign = (slotKey: string, s: number, latRight: number, bottomY: number, postCount: number) => {
      const slot = atlasSlots.get(slotKey);
      if (!slot) return;
      const f = service.sample({ way: 'wb', s, offset: latRight });
      const geo = new THREE.PlaneGeometry(slot.w, slot.h);
      const uvs = geo.attributes.uv as THREE.BufferAttribute;
      const [u0, v0, u1, v1] = slot.uv;
      uvs.setXY(0, u0, v1);
      uvs.setXY(1, u1, v1);
      uvs.setXY(2, u0, v0);
      uvs.setXY(3, u1, v0);
      uvs.needsUpdate = true;

      // Sign face looks straight back toward oncoming WB traffic (-forward!).
      const yaw = Math.atan2(-f.forward[0], -f.forward[2]);
      const mesh = new THREE.Mesh(geo, signMat);
      mesh.rotation.y = yaw;
      mesh.frustumCulled = false;

      const posts: { offX: number; postH: number; sx: number; sz: number }[] = [];
      const postH = bottomY + slot.h * 0.85;
      const sx = postCount === 1 ? 0.09 : 0.14;
      const sz = postCount === 1 ? 0.09 : 0.18;
      for (let p = 0; p < postCount; p++) {
        const offX = postCount === 1 ? 0 : (p === 0 ? -slot.w * 0.30 : slot.w * 0.30);
        posts.push({ offX, postH, sx, sz });
      }

      placed.push({
        wx: f.position[0], wy: f.position[1], wz: f.position[2],
        yaw, w: slot.w, h: slot.h, centerY: bottomY + slot.h * 0.5,
        mesh, posts, s,
      });
    };

    for (const ex of allExits.slice(0, 13)) {
      addSign(`${ex.id}:half`, ex.s - 804, 10.2, 2.2, 2);
      addSign(`${ex.id}:gore`, ex.s + 20, 7.6, 1.5, 2);
      addSign('speed70', ex.s + 280, 7.8, 2.1, 1);
    }
    for (const mp of mps) {
      const sMp = (292.0 - mp) * 1609.344;
      addSign(`mp:${mp}`, sMp, 7.2, 1.1, 1);
    }

    return new HighwaySigns(tex, signMat, postMat, placed);
  }

  /** Shift every sign cleanly relative to the floating origin (`doubles -> float32`) & hide beyond 1,600 m. */
  update(origin: Vec3d, playerS: number): void {
    const ox = origin[0], oy = origin[1], oz = origin[2];
    let pCount = 0;
    const obj = this.tmpObj;
    const maxP = this.postIM.instanceMatrix.count;
    for (const sg of this.signs) {
      const show = Math.abs(sg.s - playerS) < 1600;
      sg.mesh.visible = show;
      if (!show) continue;
      const rx = sg.wx - ox, ry = sg.wy - oy, rz = sg.wz - oz;
      sg.mesh.position.set(rx, ry + sg.centerY, rz);
      const rightX = -Math.cos(sg.yaw);
      const rightZ = Math.sin(sg.yaw);
      // Place breakaway posts 0.20 m behind the sign's front face (-normal) so they never poke through retroreflective sheeting.
      const backX = -Math.sin(sg.yaw) * 0.20;
      const backZ = -Math.cos(sg.yaw) * 0.20;
      for (const p of sg.posts) {
        if (pCount >= maxP) break;
        obj.position.set(rx + rightX * p.offX + backX, ry + p.postH * 0.5, rz + rightZ * p.offX + backZ);
        obj.rotation.set(0, sg.yaw, 0);
        obj.scale.set(p.sx, p.postH, p.sz);
        obj.updateMatrix();
        this.postIM.setMatrixAt(pCount++, obj.matrix);
      }
    }
    this.postIM.count = pCount;
    this.postIM.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.tex.dispose();
    this.signMat.dispose();
    this.postMat.dispose();
    this.postGeo.dispose();
    for (const s of this.signs) {
      s.mesh.geometry.dispose();
    }
  }
}
