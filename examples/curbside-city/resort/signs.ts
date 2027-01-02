/**
 * Palmera's neon lettering: every name on the map painted once into an atlas, one letter over another where it hangs
 * on a fin, and one mesh of boards that wear them. Lettered as neon is: a bright tube, its colour round it.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { powerAt, worldLight } from '../../../src/kits/urban/index';
import type { N } from '../island/ubTsl';
import { accent } from './mesher';
import type { SignSpot } from './deco';
import { textureContext } from '../../../src/core/paper';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { attribute, float, floor, fract, max, min, mix, positionWorld, sin, step, texture, uv, varying, vec4 } = TSL as any;

const SIZE = 2048;
/** A cell for a name across, and one for a name down, in the atlas's pixels. */
const WIDE = [500, 76] as const, TALL = [76, 500] as const;
const FACES = ['800 60px "Futura", "Century Gothic", "Avenir Next", "Trebuchet MS", sans-serif', 'italic 700 60px "Georgia", "Times New Roman", serif', '700 60px "Trebuchet MS", "Gill Sans", sans-serif'] as const;

export interface Boards { mesh: THREE.Mesh; dispose(): void }

/** Names painted between two looks at the clock: a dozen outlined words are a millisecond or two, a font's first far more. */
const AT_ONCE = 4;
const PAINTED = 'palmera: signs painted';

/** All of it at once ({@link hangSignsSteps} for a place made ready behind another). */
export const hangSigns = (spots: readonly SignSpot[], phone: boolean): Boards | null => allAtOnce(hangSignsSteps(spots, phone));

/** A few names at a time; each font's first on its own, for the browser looks the font up then. */
export function* hangSignsSteps(spots: readonly SignSpot[], phone: boolean): Steps<Boards | null> {
  if (typeof document === 'undefined' || !spots.length) return null;
  const canvas = document.createElement('canvas'), scale = phone ? 0.5 : 1;
  canvas.width = canvas.height = SIZE * scale;
  const ctx = textureContext(canvas)!;
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // Names across fill rows from the top, names down stand along the bottom.
  const cells = new Map<string, readonly [number, number, number, number]>(), met = new Set<string>();
  let painted = 0;
  yield PAINTED;
  let across = 0, down = 0;
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], own: number[] = [], idx: number[] = [];
  for (const s of spots) {
    const key = `${s.tall ? '|' : '-'}${s.accent & 7}${s.text}`;
    let cell = cells.get(key);
    if (!cell) {
      const [w, h] = s.tall ? TALL : WIDE, perRow = Math.floor(SIZE / (w + 8));
      const x = s.tall ? (down % perRow) * (w + 8) + 4 : (across % perRow) * (w + 8) + 4, y = s.tall ? SIZE - (Math.floor(down / perRow) + 1) * (h + 8) + 4 : Math.floor(across / perRow) * (h + 8) + 4;
      if (s.tall) down++; else across++;
      const face = s.tall ? FACES[0] : FACES[[...s.text].reduce((n, c) => n + c.charCodeAt(0), 0) % FACES.length];
      if (s.tall) { const letters = [...s.text], step = h / letters.length; letters.forEach((l, i) => letter(ctx, l, x + w / 2, y + step * (i + 0.5), w * 0.8, Math.min(step * 0.92, 70), s.accent, face)); }
      else letter(ctx, s.text, x + w / 2, y + h / 2, w - 20, h - 14, s.accent, face);
      cells.set(key, cell = [x, y, w, h]);
      if (++painted % AT_ONCE === 0 || !met.has(face)) yield PAINTED;
      met.add(face);
    }
    const [x, y, w, h] = cell, c = Math.cos(s.rot), n = Math.sin(s.rot), i = pos.length / 3, seed = frac(s.x * 0.317 + s.z * 0.713);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(s.x + (c * u * s.w) / 2, s.y + (v * s.h) / 2, s.z - (n * u * s.w) / 2);
      nor.push(n, 0, c);
      uvs.push((x + (w * (u + 1)) / 2) / SIZE, 1 - (y + (h * (1 - v)) / 2) / SIZE);
      own.push(seed);
    }
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  yield PAINTED;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = phone ? 2 : 8;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aOwn', new THREE.Float32BufferAttribute(own, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, transparent: true, depthWrite: false });
  m.name = 'palmera-signs';
  const paint: N = texture(map, uv()), seed: N = varying(attribute('aOwn', 'float'), 'vSignOwn'), time = worldLight.time;
  // One in twelve has a tired transformer.
  const tired = step(0.917, seed), stutter = mix(float(1), step(0.32, fract(sin(floor(time.mul(7).add(seed.mul(90)))).mul(43.7))).mul(0.75).add(0.25), tired.mul(step(0.6, fract(time.mul(0.11).add(seed.mul(9))))));
  m.colorNode = vec4(paint.rgb.mul(0.75), paint.a);
  const heart = min(paint.r, min(paint.g, paint.b));
  m.emissiveNode = paint.rgb.mul(max(paint.a, heart)).mul(worldLight.night.mul(2.0).add(0.08)).mul(stutter).mul(powerAt(positionWorld.xz));
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'palmera-signs';
  mesh.renderOrder = 2;
  return { mesh, dispose() { g.dispose(); m.dispose(); map.dispose(); } };
}
const frac = (v: number): number => v - Math.floor(v);

/** One word (or letter) in a cell, stretched to fill it: a dark back, the glow, the tube, its white heart. */
function letter(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, tone: number, font: string): void {
  const [r, g, b] = accent(tone).map((v) => Math.round(v * 255)), css = (a: number, up = 0) => `rgba(${r + (255 - r) * up},${g + (255 - g) * up},${b + (255 - b) * up},${a})`;
  ctx.save();
  ctx.font = font;
  const wide = Math.max(1, ctx.measureText(text).width), k = text.length < 2 ? Math.min(w / wide, h / 48) : w / wide;
  ctx.translate(x, y + h * 0.04);
  ctx.scale(k, h / 52);
  ctx.strokeStyle = 'rgba(18,16,28,.85)';
  ctx.lineWidth = 11;
  ctx.strokeText(text, 0, 0);
  ctx.strokeStyle = css(1);
  ctx.lineWidth = 6.5;
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = css(1, 0.35);
  ctx.fillText(text, 0, 0);
  ctx.strokeStyle = css(1, 0.8);
  ctx.lineWidth = 1.6;
  ctx.strokeText(text, 0, 0);
  ctx.restore();
}
