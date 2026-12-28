/**
 * The page of `run.mjs`: a town's own boards, each drawn alone and straight on by the game's meshes and materials, and
 * read again by laying every name of its sheet over the picture, the right way up and turned over.
 */
import * as THREE from 'three/webgpu';
import { buildCityNeon } from '../../examples/curbside-city/cityNeon';
import { SHOP_WORDS } from '../../examples/curbside-city/cityPlan';
import { createIslandBuildings, planIslandBuildings, SIGNS } from '../../examples/curbside-city/island/islandBuildings';
import { worldLight, type CityMapFile } from '../../src/kits/urban/index';

/** A board as it hangs: its middle, its reader's right and up, its size (m), what it should say. */
interface Board { at: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; w: number; h: number; row: number }
interface Sheet { mesh: THREE.Mesh; picture: HTMLCanvasElement; names: readonly string[]; boards: Board[] }
/** `stands`: how much lighter the board is by day than its letters, or they than it (WCAG's contrast: 1 is none, 4.5 reads well). */
export interface Reading { name: string; reads: string; way: Way; sure: number; stands: number }
const WAYS = ['upright', 'turned over', 'mirrored', 'upside down'] as const;
type Way = (typeof WAYS)[number];

const W = 256, H = 64;
let pictures: HTMLCanvasElement[] = [];
/** The sheets' canvases, as the game draws them (it keeps them to itself). */
const make = document.createElement.bind(document);
document.createElement = ((tag: string, o?: ElementCreationOptions) => {
  const el = make(tag, o);
  if (tag === 'canvas') pictures.push(el as HTMLCanvasElement);
  return el;
}) as typeof document.createElement;

function board(m: THREE.Matrix4, w: number, d: number, row: number, turned: boolean): Board {
  const right = new THREE.Vector3().setFromMatrixColumn(m, 0).normalize(), up = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize().negate();
  if (turned) { right.negate(); up.negate(); }
  return { at: new THREE.Vector3(0, 1, 0).applyMatrix4(m), right, up, w, h: d, row };
}

/** The names on the roofs: every board of the town. */
function roofs(map: CityMapFile): Sheet | null {
  const { signs } = planIslandBuildings(map, false);
  if (!signs.length) return null;
  pictures = [];
  const mesh = createIslandBuildings(map, false).getObjectByName('island-signs') as THREE.Mesh;
  const m = new THREE.Matrix4(), tilt = new THREE.Matrix4();
  return {
    mesh, picture: pictures[pictures.length - 1], names: SIGNS.map((s) => s.name),
    boards: signs.map((s) => board(m.makeRotationY(s.rot).multiply(tilt.makeRotationX(s.tilt ?? 0)).setPosition(s.x, s.y, s.z).scale(new THREE.Vector3(s.w, s.h, s.d)), s.w, s.d, s.row, false)),
  };
}

/** The trades on the City's awnings: each once, on either side of a street. */
function awnings(map: CityMapFile): Sheet | null {
  pictures = [];
  const neon = buildCityNeon(map);
  if (!neon) return null;
  neon.update(0, 0, Infinity);
  const mesh = neon.group.getObjectByName('curbside-awnings') as THREE.InstancedMesh, facts = mesh.geometry.getAttribute('aNeon'), boards = new Map<string, Board>();
  for (let i = 0; i < mesh.count; i++) {
    const row = facts.getX(i), turned = facts.getY(i) > 1.5, key = `${row} ${turned}`;
    if (row < 0 || boards.has(key)) continue;
    const m = new THREE.Matrix4(), size = new THREE.Vector3();
    mesh.getMatrixAt(i, m);
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), size);
    // The word stands in the awning's middle: 11 cm a pixel of its letters at most.
    boards.set(key, board(m, Math.min(size.x - 0.4, (facts.getZ(i) * 6 - 1) * 0.1), 0.77, row, turned));
  }
  return { mesh, picture: pictures[pictures.length - 1], names: SHOP_WORDS, boards: [...boards.values()] };
}

/** A picture as W × H of ink: how far each pixel is from the ground it stands on, in steps of one spread. */
function ink(draw: (c: CanvasRenderingContext2D) => void): Float32Array {
  const c = make('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  draw(ctx);
  const px = ctx.getImageData(0, 0, W, H).data, out = new Float32Array(W * H);
  const ground = [0, 1, 2].map((k) => { const v = Array.from(out, (_, i) => px[i * 4 + k]).sort((a, b) => a - b); return v[v.length >> 1]; });
  let sum = 0, sq = 0;
  for (let i = 0; i < out.length; i++) { out[i] = Math.hypot(px[i * 4] - ground[0], px[i * 4 + 1] - ground[1], px[i * 4 + 2] - ground[2]); sum += out[i]; sq += out[i] ** 2; }
  const mean = sum / out.length, spread = Math.sqrt(sq / out.length - mean ** 2) || 1;
  return out.map((v) => (v - mean) / spread);
}
/** How far the letters stand out from the board they are on: its commonest light against that of the pixels farthest from it. */
function contrast(from: HTMLCanvasElement): number {
  const c = make('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(from, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data, linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const light = Array.from({ length: W * H }, (_, i) => 0.2126 * linear(px[i * 4]) + 0.7152 * linear(px[i * 4 + 1]) + 0.0722 * linear(px[i * 4 + 2])).sort((a, b) => a - b);
  const ground = light[light.length >> 1], ratio = (v: number) => (Math.max(v, ground) + 0.05) / (Math.min(v, ground) + 0.05);
  // (The fiftieth part of the picture: the strokes of the shortest name are more.)
  return Math.max(ratio(light[Math.floor(light.length * 0.02)]), ratio(light[Math.floor(light.length * 0.98)]));
}
const alike = (a: Float32Array, b: Float32Array): number => a.reduce((n, v, i) => n + v * b[i], 0) / a.length;

export async function read(town: string, map: CityMapFile, webgl: boolean): Promise<{ sheets: Record<string, Reading[]>; look: string; backend: string }> {
  const renderer = new THREE.WebGPURenderer({ forceWebGL: webgl, antialias: true });
  renderer.setSize(W, H);
  await renderer.init();
  worldLight.night.value = 0;
  const out: Record<string, Reading[]> = {}, looks: HTMLCanvasElement[] = [];
  for (const [kind, sheet] of Object.entries({ roofs: town === 'city' ? null : roofs(map), awnings: town === 'city' ? awnings(map) : null })) {
    if (!sheet) continue;
    const { mesh, picture, names, boards } = sheet, rows = kind === 'roofs' ? Math.max(...boards.map((b) => b.row)) + 1 : names.length, rowH = picture.height / rows;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0);
    scene.add(mesh, new THREE.HemisphereLight(0xffffff, 0xffffff, 3));
    mesh.frustumCulled = false;
    // Every name of the sheet, in each way it could come out, as wide as it is on the board.
    const across = (row: number) => (kind === 'roofs' ? picture.width : ((names[row].length * 6 - 1) / 54) * picture.width);
    const want = names.slice(0, rows).flatMap((_, row) => WAYS.map((way) => ink((c) => {
      c.translate(W / 2, H / 2);
      c.scale(way === 'mirrored' || way === 'upside down' ? -1 : 1, way === 'turned over' || way === 'upside down' ? -1 : 1);
      c.drawImage(picture, 0, row * rowH, across(row), rowH, -W / 2, -H / 2, W, H);
    })));
    const look = make('canvas'), show = look.getContext('2d')!, across4 = 4;
    look.width = across4 * (W + 6); look.height = Math.ceil(boards.length / across4) * (H + 6);
    show.fillStyle = '#404860';
    show.fillRect(0, 0, look.width, look.height);
    out[kind] = [];
    for (const [i, b] of boards.entries()) {
      // What of the board the sheet's row fills: it keeps its shape there.
      const shape = across(b.row) / rowH, full = kind === 'roofs', w = full ? Math.min(b.w, b.h * shape) : b.w, h = full ? w / shape : b.h;
      const camera = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, 3), out1 = b.right.clone().cross(b.up);
      camera.position.copy(b.at).addScaledVector(out1, 1.5);
      camera.setRotationFromMatrix(new THREE.Matrix4().makeBasis(b.right, b.up, out1));
      renderer.render(scene, camera);
      const got = ink((c) => c.drawImage(renderer.domElement, 0, 0, W, H));
      renderer.render(scene, camera);
      const stands = Math.round(contrast(renderer.domElement) * 10) / 10;
      renderer.render(scene, camera);
      show.drawImage(renderer.domElement, (i % across4) * (W + 6) + 3, Math.floor(i / across4) * (H + 6) + 3, W, H);
      const scores = want.map((w1) => alike(got, w1)), best = scores.indexOf(Math.max(...scores));
      out[kind].push({ name: names[b.row], reads: names[best >> 2], way: WAYS[best & 3], sure: Math.round(scores[best] * 100) / 100, stands });
    }
    looks.push(look);
  }
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  return { sheets: out, look: looks[0]?.toDataURL('image/png') ?? '', backend };
}
