import { canonicalCoats } from './materialsShelf/coats';
import { formatVersion, refuseNewer } from './formatVersion';
import { canonicalGraph, type SurfaceGraph } from './shaderGraph';
import type { SceneDocument, Surface } from './scene';

export const TEXTURE_PATTERNS = ['checker', 'grid', 'stripes', 'noise', 'bricks', 'dots'] as const;
export type TexturePattern = (typeof TEXTURE_PATTERNS)[number];

/** Portable reference to a built-in procedural pattern. No external files or URLs. */
export interface TextureRef {
  pattern: TexturePattern;
  /** UV repeat density. Finite number in (0, 64]. Default 1. */
  scale?: number;
  /** Deterministic integer seed in [-1e9, 1e9]. Default 0. */
  seed?: number;
  /** Primary hex tint (#rrggbb). */
  colorA?: string;
  /** Secondary hex tint (#rrggbb). */
  colorB?: string;
  /** Pattern contrast/blend weight in [0, 1]. Default 1. */
  strength?: number;
}

export interface MaterialPresetDocument {
  format: 'fresnel-material-v1';
  id: string;
  surface: Surface;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const TEXTURE_KEYS = new Set(['pattern', 'scale', 'seed', 'colorA', 'colorB', 'strength']);
const SURFACE_KEYS = new Set(['color', 'metalness', 'roughness', 'map', 'roughnessMap', 'shader', 'coats']);
const PRESET_KEYS = new Set(['format', 'id', 'surface']);
const MAX_SCALE = 64;
const MAX_SEED = 1_000_000_000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateTextureRef(ref: unknown): asserts ref is TextureRef {
  if (!isPlainObject(ref)) throw Error('Invalid texture reference');
  for (const key of Object.keys(ref)) {
    if (!TEXTURE_KEYS.has(key)) throw Error(`Unsupported texture field: ${key}`);
  }
  if (typeof ref.pattern !== 'string' || !TEXTURE_PATTERNS.includes(ref.pattern as TexturePattern)) {
    throw Error('Invalid texture pattern');
  }
  if (ref.scale !== undefined && (typeof ref.scale !== 'number' || !Number.isFinite(ref.scale) || ref.scale <= 0 || ref.scale > MAX_SCALE)) {
    throw Error('Invalid texture scale');
  }
  if (ref.seed !== undefined && (typeof ref.seed !== 'number' || !Number.isInteger(ref.seed) || Math.abs(ref.seed) > MAX_SEED)) {
    throw Error('Invalid texture seed');
  }
  if (ref.colorA !== undefined && (typeof ref.colorA !== 'string' || !HEX_COLOR.test(ref.colorA))) {
    throw Error('Invalid texture colorA');
  }
  if (ref.colorB !== undefined && (typeof ref.colorB !== 'string' || !HEX_COLOR.test(ref.colorB))) {
    throw Error('Invalid texture colorB');
  }
  if (ref.strength !== undefined && (typeof ref.strength !== 'number' || !Number.isFinite(ref.strength) || ref.strength < 0 || ref.strength > 1)) {
    throw Error('Invalid texture strength');
  }
}

export function validateSurface(surface: unknown): asserts surface is Surface {
  if (!isPlainObject(surface)) throw Error('Invalid material');
  for (const key of Object.keys(surface)) {
    if (!SURFACE_KEYS.has(key)) throw Error(`Unsupported material field: ${key}`);
  }
  if (
    typeof surface.color !== 'string' ||
    !HEX_COLOR.test(surface.color) ||
    typeof surface.metalness !== 'number' ||
    typeof surface.roughness !== 'number' ||
    ![surface.metalness, surface.roughness].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
  ) {
    throw Error('Invalid material');
  }
  if (surface.coats !== undefined) canonicalCoats(surface.coats);
  if (surface.shader !== undefined) canonicalGraph(surface.shader as SurfaceGraph);
  if (surface.map !== undefined) validateTextureRef(surface.map);
  if (surface.roughnessMap !== undefined) validateTextureRef(surface.roughnessMap);
}

export function cloneTextureRef(ref: TextureRef): TextureRef {
  return canonicalTextureRef(ref);
}

export function cloneSurface(surface: Surface): Surface {
  const out: Surface = {
    color: surface.color,
    metalness: surface.metalness,
    roughness: surface.roughness,
  };
  if (surface.coats !== undefined) out.coats = canonicalCoats(surface.coats);
  if (surface.shader !== undefined) out.shader = canonicalGraph(surface.shader);
  if (surface.map !== undefined) out.map = cloneTextureRef(surface.map);
  if (surface.roughnessMap !== undefined) out.roughnessMap = cloneTextureRef(surface.roughnessMap);
  return out;
}

export function canonicalTextureRef(ref: TextureRef): TextureRef {
  validateTextureRef(ref);
  const out: TextureRef = { pattern: ref.pattern };
  if (ref.scale !== undefined) out.scale = ref.scale;
  if (ref.seed !== undefined) out.seed = ref.seed;
  if (ref.colorA !== undefined) out.colorA = ref.colorA.toLowerCase();
  if (ref.colorB !== undefined) out.colorB = ref.colorB.toLowerCase();
  if (ref.strength !== undefined) out.strength = ref.strength;
  return out;
}

export function canonicalSurface(surface: Surface): Surface {
  validateSurface(surface);
  const out: Surface = {
    color: surface.color.toLowerCase(),
    metalness: surface.metalness,
    roughness: surface.roughness,
  };
  if (surface.coats !== undefined) out.coats = canonicalCoats(surface.coats);
  if (surface.shader !== undefined) out.shader = canonicalGraph(surface.shader);
  if (surface.map !== undefined) out.map = canonicalTextureRef(surface.map);
  if (surface.roughnessMap !== undefined) out.roughnessMap = canonicalTextureRef(surface.roughnessMap);
  return out;
}

export function textureRefsEqual(a?: TextureRef, b?: TextureRef): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  return textureRefKey(a) === textureRefKey(b);
}

export function surfacesEqual(a: Surface, b: Surface): boolean {
  return (
    a.color.toLowerCase() === b.color.toLowerCase() &&
    JSON.stringify(a.coats && canonicalCoats(a.coats)) === JSON.stringify(b.coats && canonicalCoats(b.coats)) &&
    a.metalness === b.metalness &&
    a.roughness === b.roughness &&
    JSON.stringify(a.shader && canonicalGraph(a.shader)) === JSON.stringify(b.shader && canonicalGraph(b.shader)) &&
    textureRefsEqual(a.map, b.map) &&
    textureRefsEqual(a.roughnessMap, b.roughnessMap)
  );
}

export function textureRefKey(ref: TextureRef): string {
  return JSON.stringify(canonicalTextureRef(ref));
}

export function surfaceKey(surface: Surface): string {
  return JSON.stringify(canonicalSurface(surface));
}

export function encodeMaterialPreset(preset: MaterialPresetDocument): string {
  if (!isPlainObject(preset)) throw Error('Invalid material preset');
  refuseNewer('material', formatVersion(preset.format, 'fresnel-material'), 1, 'Unsupported material preset format');
  for (const key of Object.keys(preset)) {
    if (!PRESET_KEYS.has(key)) throw Error(`Unsupported preset field: ${key}`);
  }
  if (preset.format !== 'fresnel-material-v1') throw Error('Unsupported material preset format');
  if (typeof preset.id !== 'string' || !preset.id.trim()) throw Error('Invalid preset ID');
  const id = preset.id.trim();
  const surface = canonicalSurface(preset.surface);
  return JSON.stringify({ format: 'fresnel-material-v1', id, surface }, null, 2);
}

export function decodeMaterialPreset(text: string): MaterialPresetDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw Error('Invalid material preset JSON');
  }
  const canonical = encodeMaterialPreset(raw as MaterialPresetDocument);
  return JSON.parse(canonical) as MaterialPresetDocument;
}

/**
 * Apply a validated preset to nodes matching `targetIds` (and any existing nodes
 * already linked to `preset.id` so shared preset consistency is preserved).
 */
export function applyMaterialPreset(
  doc: SceneDocument,
  targetIds: Iterable<string>,
  preset: MaterialPresetDocument,
): number {
  const validated = decodeMaterialPreset(encodeMaterialPreset(preset));
  const wanted = new Set(targetIds);
  let updated = 0;
  for (const node of doc.nodes) {
    if (node.model || node.light || node.group) continue;
    if (wanted.has(node.id) || node.preset === validated.id) {
      node.preset = validated.id;
      node.surface = cloneSurface(validated.surface);
      updated++;
    }
  }
  return updated;
}

function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hash2D(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function samplePattern(pattern: TexturePattern, u: number, v: number, seed: number): number {
  switch (pattern) {
    case 'checker': {
      const cx = Math.floor(u * 2) & 1;
      const cy = Math.floor(v * 2) & 1;
      return cx ^ cy;
    }
    case 'grid': {
      const fx = (u * 4) % 1;
      const fy = (v * 4) % 1;
      return fx < 0.08 || fy < 0.08 ? 1 : 0;
    }
    case 'stripes': {
      const t = (u + v) * 4;
      return Math.floor(t) % 2 === 0 ? 0 : 1;
    }
    case 'noise': {
      const cells = 8;
      const gx = u * cells;
      const gy = v * cells;
      const x0 = Math.floor(gx) % cells;
      const y0 = Math.floor(gy) % cells;
      const x1 = (x0 + 1) % cells;
      const y1 = (y0 + 1) % cells;
      const tx = gx - Math.floor(gx);
      const ty = gy - Math.floor(gy);
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const n00 = hash2D(x0, y0, seed);
      const n10 = hash2D(x1, y0, seed);
      const n01 = hash2D(x0, y1, seed);
      const n11 = hash2D(x1, y1, seed);
      const nx0 = n00 + (n10 - n00) * sx;
      const nx1 = n01 + (n11 - n01) * sx;
      return nx0 + (nx1 - nx0) * sy;
    }
    case 'bricks': {
      const rows = 4;
      const cols = 2;
      const row = Math.floor(v * rows);
      const offset = row % 2 === 0 ? 0 : 0.5 / cols;
      const fu = ((u + offset) * cols) % 1;
      const fv = (v * rows) % 1;
      return fu < 0.05 || fv < 0.08 ? 1 : 0;
    }
    case 'dots': {
      const count = 4;
      const fu = (u * count) % 1 - 0.5;
      const fv = (v * count) % 1 - 0.5;
      return fu * fu + fv * fv < 0.07 ? 1 : 0;
    }
  }
}

export interface PatternPixelOptions {
  size?: number;
  defaultColorA?: string;
  defaultColorB?: string;
}

/**
 * Generate deterministic tileable RGBA pixel data for a procedural TextureRef.
 * Suitable for Three.js DataTexture without DOM/Canvas dependencies.
 */
export function generatePatternPixels(ref: TextureRef, options: PatternPixelOptions = {}): Uint8Array {
  validateTextureRef(ref);
  const size = options.size ?? 64;
  if (!Number.isInteger(size) || size < 1 || size > 512) throw Error('Invalid pattern size');
  const seed = ref.seed ?? 0;
  const strength = ref.strength ?? 1;
  const [ar, ag, ab] = parseHex(ref.colorA ?? options.defaultColorA ?? '#ffffff');
  const [br, bg, bb] = parseHex(ref.colorB ?? options.defaultColorB ?? '#6b7280');
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const t = samplePattern(ref.pattern, u, v, seed) * strength;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(ar + (br - ar) * t);
      data[idx + 1] = Math.round(ag + (bg - ag) * t);
      data[idx + 2] = Math.round(ab + (bb - ab) * t);
      data[idx + 3] = 255;
    }
  }
  return data;
}
