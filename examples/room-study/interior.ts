import { roomSet, registerPosition } from './fifties';
import { roomShell } from './shell';
import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FloorPlan, Item } from '../../src/experimental/buildings/rooms';
import {
  buildFurnishing,
  FURNISHING_LAYOUT_SPECS,
  type FurnishPart,
  type FurnishingKind,
} from '../../src/experimental/furnishings';
import { getMaterialRecipe } from '../../src/experimental/materialsShelf/recipes';

const turn = { x: Math.PI / 2, '-x': -Math.PI / 2, z: Math.PI, '-z': 0 };
const oak = 0x70452e,
  teal = 0x285550;
export const finishes = {
  'Sea glass': { oak, teal, brass: 0xc78c4c },
  Cherry: { oak: 0x683e38, teal: 0x882e3d, brass: 0xdcb98b },
  Fifties: { oak: 0x553732, teal: 0x287a77, brass: 0xe6cb95 },
  Indigo: { oak: 0x374568, teal: 0x254376, brass: 0xafbbc8 },
};

/** A single generation owns its buffers, lamps and textures. Merge repeated finishes before upload. */
export function interior(
  p: FloorPlan,
  phone: boolean,
  outside: 'study' | 'town' = 'study',
  style: keyof typeof finishes = 'Sea glass',
) {
  const { oak, teal, brass } = finishes[style];
  const group = new T.Group();
  const signs: T.CanvasTexture[] = [];
  function sign(x: number, z: number, y: number, width: number, title: string, line: string) {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 208;
    const c = canvas.getContext('2d')!;
    c.fillStyle = style === 'Sea glass' ? '#143732' : '#' + teal.toString(16);
    c.fillRect(0, 0, 768, 208);
    c.strokeStyle = '#d69755';
    c.lineWidth = 6;
    c.strokeRect(10, 10, 748, 188);
    c.textAlign = 'center';
    c.fillStyle = '#ffdf8b';
    c.shadowColor = '#ef8d47';
    c.shadowBlur = 14;
    c.font = 'italic 900 94px Georgia,serif';
    c.fillText(title, 384, 111, 710);
    c.shadowBlur = 0;
    c.fillStyle = '#cfedda';
    c.font = 'bold 32px system-ui';
    c.fillText(line, 384, 165, 708);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    signs.push(map);
    const mat = finish(title, { map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.48 });
    add(new T.PlaneGeometry(width, (width * 208) / 768), mat, x, y, z);
  }
  const batches = new Map<T.Material, T.BufferGeometry[]>();
  const materials = new Map<string, T.MeshStandardMaterial>();
  const diner = p.kind === 'diner';
  function finish(key: string, params: T.MeshStandardMaterialParameters) {
    let mat = materials.get(key);
    if (!mat) {
      mat = new T.MeshStandardMaterial(params);
      materials.set(key, mat);
    }
    return mat;
  }
  function solid(color: number) {
    return finish(String(color), { color });
  }
  function add(geometry: T.BufferGeometry, mat: T.Material, x: number, y: number, z: number, angle = 0) {
    geometry.rotateY(angle);
    geometry.translate(x, y, -z);
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat)!.push(geometry);
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, colour: number) {
    add(new T.BoxGeometry(w, h, d), solid(colour), x, y, z);
  }
  function paint(part: FurnishPart) {
    const { arrays, ...parameters } = part;
    const r = getMaterialRecipe(part.recipeId);
    return finish(JSON.stringify(parameters), {
      color: part.colorHex ?? r.baseColor,
      roughness: part.roughnessOverride ?? r.roughness,
      metalness: part.metalnessOverride ?? r.metalness,
      emissive: part.emissiveHex ?? 0,
      emissiveIntensity: part.emissiveIntensity ?? 1,
      transparent: part.transparent ?? false,
      opacity: part.opacity ?? 1,
      depthWrite: !part.transparent,
      side: T.DoubleSide,
    });
  }
  function item(
    kind: FurnishingKind,
    x: number,
    z: number,
    y: number,
    facing: Item['facing'] = '-z',
    variant = 0,
  ) {
    const [width, depth, height] = FURNISHING_LAYOUT_SPECS[kind].footprint;
    const body = buildFurnishing({
      kind,
      width,
      depth,
      height: kind === 'stool' ? 0.75 : height,
      seed: (p.seed + variant) >>> 0,
      lod: phone ? 'mid' : 'close',
    });
    for (const part of body.parts) {
      const g = new T.BufferGeometry(),
        a = part.arrays;
      g.setAttribute('position', new T.BufferAttribute(a.positions, 3));
      g.setAttribute('normal', new T.BufferAttribute(a.normals, 3));
      g.setAttribute('uv', new T.BufferAttribute(a.uvs, 2));
      g.setIndex(new T.BufferAttribute(a.indices, 1));
      add(g, paint(part), x, y, z, turn[facing]);
    }
  }
  function light(x: number, y: number, z: number, intensity: number, range: number) {
    const bulb = new T.PointLight(0xffcc8a, intensity, range);
    bulb.position.set(x, y, -z);
    group.add(bulb);
  }
  const glow = finish('glow', { color: 0xffedc2, emissive: 0xffdf9a, emissiveIntensity: 1.1 });
  const back = p.rooms[0].bounds.d;
  const retro = diner && style === 'Fifties' ? roomSet(phone) : undefined;
  const frontCounters = p.items.filter((a) => a.kind === 'counter' && a.z < back);
  const register = retro ? registerPosition(p) : undefined;
  let lamps = 0;
  for (const a of p.items) {
    if (a.kind === 'television') {
      box(a.x, 0.32, a.z, a.w, 0.64, a.d, oak);
      for (const y of [0.17, 0.45]) box(a.x, y, a.z, a.w + 0.018, 0.25, a.d - 0.08, 0xa17750);
      box(a.x, 0.66, a.z, a.w + 0.04, 0.04, a.d + 0.04, 0x42342d);
    }
    if (retro && (a.kind === 'booth' || a.kind === 'stool' || (a.kind === 'counter' && a.z < back))) {
      const facing = a.kind === 'counter' && !a.facing.endsWith('x') ? '-z' : a.facing;
      retro.place(a === register ? 'register' : a.kind, a.x, 0, a.z, turn[facing]);
    } else item(a.kind, a.x, a.z, a.kind === 'television' ? 0.68 : 0, a.facing);
    if (a.kind === 'night_table') {
      item('lamp', a.x, a.z, a.h);
      if (lamps++ < 2) light(a.x, 1.08, a.z, 1.12, 3.4);
    }
    if (a.kind === 'bed') {
      const side = a.facing === 'x' ? 1 : -1;
      if (Math.min(a.x, p.width - a.x) < 1.16) item('pictures', a.x - side * 0.97, a.z, 1.42, a.facing);
      item('rug', a.x + side * 1.45, a.z, 0.002, a.facing);
    }
    if (a.kind === 'booth') {
      item('plates_and_cups', a.x, a.z, 0.772, 'x', Math.floor(a.x));
      box(a.x, 2.59, a.z, 0.018, 0.52, 0.018, 0x373330);
      add(new T.CylinderGeometry(0.075, 0.225, 0.15, 20), solid(teal), a.x, 2.32, a.z);
      add(new T.CylinderGeometry(0.21, 0.19, 0.046, 20), glow, a.x, 2.236, a.z);
    }
    if (a.kind === 'counter') {
      const i = frontCounters.indexOf(a);
      if (retro && a === register) continue;
      if (i === 0) item('pie_case', a.x, a.z, a.h, a.facing.endsWith('x') ? a.facing : '-z');
      else if (i === 1) item('till', a.x, a.z, a.h, a.facing.endsWith('x') ? a.facing : '-z');
      else item('coffee_machine', a.x, a.z, a.h, a.facing.endsWith('x') ? a.facing : '-z');
    }
  }
  if (diner) {
    const first = frontCounters[0];
    for (const a of frontCounters) {
      if (a.facing.endsWith('x')) continue;
      box(a.x, 2.81, a.z, 1.82, 0.08, 0.24, brass);
      add(new T.BoxGeometry(1.76, 0.035, 0.18), glow, a.x, 2.755, a.z);
    }
    if (first) for (const a of new Set([first, frontCounters.at(-1)!])) light(a.x, 2.4, a.z - 0.5, 3, 4.6);
    const left = p.entry.x < p.width / 2;
    const signX = left ? 2.45 : p.width - 2.45;
    if (!retro) item('menu_board', signX, back - 0.115, 1.2);
    // The span between kitchen and first restroom stays solid even on the narrow plan.
    const doors = p.doors.slice(1);
    const centre = (doors[0].x + doors[1].x) / 2;
    // Pair the neon cup with the wordmark on the solid span visible from
    // the entrance, clear of both door openings on every plan.
    if (retro) retro.place('sign', centre + (left ? 1 : -1) * 1.53, 1.9, back - 0.18, 0);
    sign(
      centre + (retro ? (left ? -0.72 : 0.72) : 0),
      back - 0.09,
      retro ? 1.92 : 1.94,
      retro ? 2.83 : 3.45,
      'Daybreak',
      'C O F F E E    ·    P I E    ·    G R I L L',
    );
    for (const d of doors)
      sign(
        d.x,
        back - 0.1,
        2.49,
        1.16,
        d.into === 'Kitchen' ? 'Kitchen' : 'Restroom',
        d.into === 'Kitchen' ? 'S T A F F' : 'G U E S T S',
      );
    item('pictures', left ? p.width - 0.1 : 0.1, back * 0.61, 1.22, left ? '-x' : 'x');
  } else {
    const pane = p.windows[0];
    item('curtain', pane.x, 0.17, 0.1, 'z');
  }
  // Painted panels, picture rails and a timber reveal at the ceiling.
  for (const a of p.walls) {
    const end = a.w < a.d,
      span = end ? a.d : a.w;
    for (const [y, h, col] of [
      [0.46, 0.73, diner ? teal : oak],
      [0.84, 0.044, brass],
      [p.height - 0.06, 0.11, oak],
    ]) {
      // Keep the cornice above the glass. Other trim sits under the sill.
      box(a.x, y, a.z, end ? 0.145 : span, h, end ? span : 0.145, col);
    }
  }
  for (const a of p.windows) {
    for (const side of [-1, 1]) box(a.x + side * (a.width / 2 - 0.022), 1.57, a.z, 0.044, 1.34, 0.165, teal);
    box(a.x, 2.01, a.z, a.width, 0.036, 0.164, teal);
    add(
      new T.BoxGeometry(a.width, 0.01 + 1.29, 0.012),
      finish('window', { color: 0xbbdfec, opacity: 0.12, transparent: true, depthWrite: false }),
      a.x,
      1.58,
      a.z,
    );
  }
  for (let x = 0.6; x < p.width; x += 1.32) box(x, p.height - 0.032, p.depth / 2, 0.062, 0.07, p.depth, 0xa88a69);
  for (const room of p.rooms.slice(1)) {
    const { x, z, w } = room.bounds;
    const width = Math.min(1.35, w * 0.46);
    box(x, p.height - 0.056, z, width + 0.08, 0.093, 0.42, teal);
    add(new T.BoxGeometry(width, 0.02, 0.34), glow, x, p.height - 0.11, z);
    if (!phone && (room.name === 'Kitchen' || room.name === 'Bathroom')) light(x, p.height - 0.19, z, 3.8, 3);
  }
  if (outside === 'study') street(p, box, add, solid);
  else roomShell(p, (r, y, h, col) => box(r.x, y + h / 2, r.z, r.w, h, r.d, Number.parseInt(col.slice(1), 16)));
  retro?.bake(group);
  for (const [mat, list] of batches) {
    const geom = mergeGeometries(list, false);
    const mesh = new T.Mesh(geom, mat);
    group.add(mesh);
    for (const piece of list) piece.dispose();
  }
  return {
    group,
    dispose() {
      for (const obj of group.children) {
        if (obj instanceof T.Mesh) {
          obj.dispatchEvent({ type: 'dispose' } as never);
          obj.geometry.dispose();
        }
        if (obj instanceof T.PointLight) obj.dispose();
      }
      retro?.dispose();
      for (const map of signs) map.dispose();
      for (const m of materials.values()) m.dispose();
      // Light nodes may outlive this room in the renderer. Sever their
      // parent links so a retired light cannot hold the room's meshes.
      group.removeFromParent();
      group.clear();
    },
  };
}

function street(
  p: FloorPlan,
  box: (x: number, y: number, z: number, w: number, h: number, d: number, colour: number) => void,
  add: (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number) => void,
  solid: (color: number) => T.Material,
) {
  const mid = p.width * 0.5;
  box(mid, -0.07, -2.4, 100, 0.12, 4.8, 0xc4bba7);
  box(mid, -0.18, -10, 100, 0.14, 10.4, 0x505b61);
  for (let i = -7; i <= 7; i++) {
    const x = mid + i * 5;
    box(x, -0.098, -9.65, 2.5, 0.012, 0.14, 0xffd689);
    box(x, -0.006, -2.5, 0.025, 0.01, 4.5, 0x978e80);
    if (i % 2) continue;
    const h = 5 + ((i + 6) % 3);
    box(x, h * 0.5, -21, 9.93, h, 8, [0xd08462, 0xcebe9a, 0x8bafaf, 0x9b6856][((i + 6) / 2) % 4]);
    box(x, h, -21, 10, 0.36, 8.4, 0xede7d5);
    box(x, 2.75, -16.5, 9.5, 0.21, 1.36, teal);
    for (let j = -1; j <= 1; j++) {
      box(x + j * 2.9, 1.39, -16.95, 2.62, 2.37, 0.13, 0x294450);
      box(x + j * 2.9, 3.85, -16.95, 1.37, 1.64, 0.13, 0x44626d);
      box(x + j * 2.9, 3.02, -16.92, 1.53, 0.12, 0.22, 0xf3dbc1);
    }
    box(x + 2, 1.45, -14, 0.26, 2.9, 0.26, oak);
    for (let j = 0; j < 3; j++)
      add(
        new T.IcosahedronGeometry(1.43, 1),
        solid([0x4c8459, 0x668e4d, 0x93af64][j]),
        x + 1 + j,
        3.2 + (j % 2) * 1.17,
        -14,
      );
  }
}
