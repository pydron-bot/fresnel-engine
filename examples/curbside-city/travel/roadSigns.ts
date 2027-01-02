/**
 * Road signs on the way to other places: before the bridge or the pass, which place it goes to and how far; on the
 * way in, the name of the place they are coming into. One mesh and one drawn sheet for a whole map's, so one draw
 * call, and that only where one is in view. Placed by the links' roads (`crossing.ts`), so a new link has its signs.
 */
import * as THREE from 'three/webgpu';
import { NO_CUT, setShadowCut } from '../../../src/webgpu/core/shadowCut';
import type { CollisionWorld } from '../../../src/index';
import { FOG_FROM } from './stretch';
import { crossingRoads, pointIn, type CrossingRoad } from '../crossing';
import { graphFromMap } from '../island/islandMap';
import type { CityMapFile } from '../../../src/kits/urban/index';
import { textureContext } from '../../../src/core/paper';

/** A board: where its middle stands on the ground, the way its face looks, what it says. */
export interface SignSpot {
  x: number;
  z: number;
  /** Its face looks this way (atan2(x, z)): at the drivers it is for. */
  heading: number;
  kind: 'ahead' | 'welcome';
  name: string;
  /** Kilometres to go, as the board says it. */
  km?: number;
}

/** Board size and how high its lower edge stands, m. */
const WIDE = 6.4;
const TALL = 2.4;
const CLEAR = 2.6;
/** Off the kerb, m: on the parapet of a bridge, on the verge of a road. */
const OFF_KERB = 0.45;
/** Leaned back, rad: read from above as well as from the wheel. */
const LEAN = 0.3;
/** The posts go this far down: beside a bridge they stand in the water, m. */
const FOOT = 3;
/** Texture rows. */
const SHEET_W = 512;
const ROW_H = 192;
/** A white strip under the rows: posts and backs take their grey from it. */
const PLAIN_H = 32;

/** The boards of `roads` (this map's linked ones), `here` its own name. */
export function signSpots(roads: readonly CrossingRoad[], here: string, name: (world: string) => string): SignSpot[] {
  const out: SignSpot[] = [];
  for (const road of roads) {
    const length = road.ds[road.ds.length - 1];
    // Going out, on the right: near the start of the road, before the fog.
    const out1 = Math.max(FOG_FROM - 20, Math.min(length - 26, FOG_FROM + 150));
    const off = road.width / 2 + OFF_KERB + WIDE / 2;
    const a = pointIn(road, out1, 0);
    out.push({ x: a.x + Math.cos(a.heading) * off, z: a.z - Math.sin(a.heading) * off, heading: a.heading, kind: 'ahead', name: name(road.to), km: road.bridge ? 3 : 5 });
    // Coming in, on their right: as the fog lets go of them.
    const b = pointIn(road, Math.min(length - 10, FOG_FROM - 45), 0);
    out.push({ x: b.x - Math.cos(b.heading) * off, z: b.z + Math.sin(b.heading) * off, heading: b.heading + Math.PI, kind: 'welcome', name: here });
  }
  return out;
}

function sheet(spots: readonly SignSpot[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SHEET_W;
  canvas.height = ROW_H * spots.length + PLAIN_H;
  const c = textureContext(canvas)!;
  c.fillStyle = '#fff';
  c.fillRect(0, ROW_H * spots.length, SHEET_W, PLAIN_H);
  spots.forEach((s, i) => {
    const y = i * ROW_H;
    const ahead = s.kind === 'ahead';
    c.fillStyle = ahead ? '#0b5a43' : '#123f66';
    c.fillRect(0, y, SHEET_W, ROW_H);
    c.strokeStyle = '#f4f7f5';
    c.lineWidth = 7;
    c.beginPath();
    c.roundRect(11, y + 11, SHEET_W - 22, ROW_H - 22, 20);
    c.stroke();
    c.fillStyle = '#f4f7f5';
    c.textBaseline = 'middle';
    c.textAlign = ahead ? 'left' : 'center';
    if (ahead) {
      c.font = '700 66px system-ui, sans-serif';
      c.fillText(s.name, 40, y + 70, 360);
      c.font = '600 44px system-ui, sans-serif';
      c.fillText(`${s.km} km`, 40, y + 134);
      // Straight on.
      c.beginPath();
      c.moveTo(446, y + 40);
      c.lineTo(478, y + 84);
      c.lineTo(457, y + 84);
      c.lineTo(457, y + 152);
      c.lineTo(435, y + 152);
      c.lineTo(435, y + 84);
      c.lineTo(414, y + 84);
      c.closePath();
      c.fill();
    } else {
      c.font = '500 38px system-ui, sans-serif';
      c.fillText('Welcome to', SHEET_W / 2, y + 56);
      c.font = '700 74px system-ui, sans-serif';
      c.fillText(s.name, SHEET_W / 2, y + 122, SHEET_W - 70);
    }
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** A town's name as a sign has it (the maps' names are in capitals). */
export function onSign(name: string): string {
  return name.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

/** A map's road signs, in `scene`. */
export class RoadSigns {
  readonly mesh: THREE.Mesh | null;

  constructor(scene: THREE.Object3D, map: CityMapFile, name: (world: string) => string, collision?: CollisionWorld) {
    const roads = crossingRoads({ id: map.id, roads: map.roads as unknown as { nodes: { link?: string }[] } }, graphFromMap(map));
    const spots = signSpots(roads, onSign(name(map.id)), (w) => onSign(name(w)));
    if (!spots.length) {
      this.mesh = null;
      return;
    }
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), n = new THREE.Vector3();
    /** A box of `w`×`h`×`d` standing in `at`; its front takes row `row` of the sheet, the rest is bare metal. */
    const sheetH = ROW_H * spots.length + PLAIN_H;
    const box = (at: THREE.Matrix4, w: number, h: number, d: number, row: number, grey: number): void => {
      const g = new THREE.BoxGeometry(w, h, d);
      const base = pos.length / 3;
      const gp = g.attributes.position, gn = g.attributes.normal, gu = g.attributes.uv;
      for (let i = 0; i < gp.count; i++) {
        p.fromBufferAttribute(gp, i).applyMatrix4(at);
        n.fromBufferAttribute(gn, i).transformDirection(at);
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        // (Box faces: +x −x +y −y +z −z, four corners each; the front is +z.)
        const front = row >= 0 && i >= 16 && i < 20;
        uv.push(front ? gu.getX(i) : 0.5, front ? 1 - ((row + 1 - gu.getY(i)) * ROW_H) / sheetH : PLAIN_H / 2 / sheetH);
        const shade = front ? 1 : grey;
        col.push(shade, shade, shade);
      }
      for (const i of g.index!.array) idx.push(base + i);
      g.dispose();
    };
    spots.forEach((s, row) => {
      const root = new THREE.Matrix4().makeRotationY(s.heading).setPosition(s.x, 0, s.z);
      const tilt = new THREE.Matrix4().makeRotationX(-LEAN);
      box(m.copy(root).multiply(new THREE.Matrix4().makeTranslation(0, CLEAR + TALL / 2, 0)).multiply(tilt).clone(), WIDE, TALL, 0.09, row, 0.45);
      for (const side of [-1, 1]) {
        box(m.copy(root).multiply(new THREE.Matrix4().makeTranslation(side * WIDE * 0.32, (CLEAR + TALL * 0.72 - FOOT) / 2, -0.24)).clone(), 0.16, CLEAR + TALL * 0.72 + FOOT, 0.16, -1, 0.5);
        const px = s.x + Math.cos(s.heading) * side * WIDE * 0.32, pz = s.z - Math.sin(s.heading) * side * WIDE * 0.32;
        collision?.addCircle(`road-sign-${row}-${side}`, px, pz, 0.16, 'prop', CLEAR);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const map2 = sheet(spots);
    const mat = new THREE.MeshStandardNodeMaterial({ map: map2, vertexColors: true, roughness: 0.55, metalness: 0.05 });
    // Reflective sheeting: it catches enough light to be read at night.
    mat.emissiveMap = map2;
    mat.emissive.setScalar(0.16);
    setShadowCut(mat, NO_CUT);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'road-signs';
    this.mesh.castShadow = true;
    scene.add(this.mesh);
  }

  dispose(): void {
    if (!this.mesh) return;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    const mat = this.mesh.material as THREE.MeshStandardNodeMaterial;
    mat.map?.dispose();
    mat.dispose();
  }
}
