import { refuseNewer } from './formatVersion';
import type { MusicDef } from '../audio/musicTypes';
import { validateMusic } from './sceneMusic';
import { validateVisualRule, type VisualRule } from './visual';
import { validateLandscape, type Landscape } from './landscape';
import { validateCopy } from './copyVariation';
import { surfacesEqual, validateSurface, type TextureRef } from './materials';
import type { SurfaceGraph } from './shaderGraph';
export interface Surface {
  coats?: import('./materialsShelf/coats').Coat[];
  shader?: SurfaceGraph;
  color: string;
  metalness: number;
  roughness: number;
  /** Optional portable procedural color pattern reference. */
  map?: TextureRef;
  /** Optional portable procedural roughness modulation pattern reference. */
  roughnessMap?: TextureRef;
}
export type Triple = [number, number, number];
export interface SceneNode {
  /** Optional per-instance tint, value and surface weathering. */
  variation?: import('./copyVariation').CopyVariation;
  id: string;
  parent: string | null;
  /** Stable key into the project asset catalog. Omitted for primitive boxes. */
  model?: string;
  prop?: 'pine' | 'rock';
  falling?: boolean;
  rule?: VisualRule;
  name?: string;
  group?: boolean;
  light?: { kind: 'point' | 'directional' | 'spot'; intensity: number; color: string };
  /** Static collision bounds in local coordinates, projected to a world AABB. */
  collider?: { size: Triple; offset: Triple };
  position: Triple;
  rotation: [number, number, number, number];
  scale: Triple;
  preset?: string;
  surface: Surface;
}
export interface SceneDocument {
  version: 1;
  music?: MusicDef;
  terrain?: Landscape;
  spawn?: [number, number];
  nodes: SceneNode[];
}
export function box(id: string): SceneNode {
  return {
    id,
    parent: null,
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
    surface: { color: '#52bba6', roughness: 0.6, metalness: 0.1 },
  };
}
function tuple(a: unknown, n: number) {
  return Array.isArray(a) && a.length === n && a.every(Number.isFinite);
}
export function encodeScene(doc: SceneDocument) {
  refuseNewer('scene', doc?.version, 1);
  if (doc?.version !== 1 || !Array.isArray(doc.nodes)) throw Error('Expected scene version 1');
  if (doc.music !== undefined) validateMusic(doc.music);
  if (doc.terrain !== undefined) validateLandscape(doc.terrain);
  if (doc.spawn !== undefined && (!tuple(doc.spawn, 2) || doc.spawn.some((v) => Math.abs(v) > 20)))
    throw Error('Invalid player spawn');
  const presets = new Map<string, Surface>();
  const parents = new Map<string, string | null>();
  for (const n of doc.nodes) {
    if (n?.variation !== undefined) {
      if (!n.model && !n.prop) throw Error('Only props and models support copy finishes');
      validateCopy(n.variation);
    }
    if (n?.falling !== undefined && typeof n.falling !== 'boolean') throw Error('Invalid falling flag');
    if (n?.prop !== undefined && (!['pine', 'rock'].includes(n.prop) || n.model || n.group || n.light))
      throw Error('Invalid prop');
    if (typeof n?.id !== 'string' || !n.id.trim() || parents.has(n.id)) throw Error('Missing or duplicate ID');
    if (
      !tuple(n.position, 3) ||
      !tuple(n.rotation, 4) ||
      Math.abs(Math.hypot(...n.rotation) - 1) > 1e-5 ||
      !tuple(n.scale, 3) ||
      n.scale.some((v) => v <= 0)
    )
      throw Error('Invalid transform');
    if (n.model !== undefined && (typeof n.model !== 'string' || !n.model.trim()))
      throw Error('Invalid model reference');
    if (n.name !== undefined && (typeof n.name !== 'string' || !n.name.trim())) throw Error('Invalid name');
    if (n.group !== undefined && typeof n.group !== 'boolean') throw Error('Invalid group');
    if ([n.group, n.light, n.model].filter(Boolean).length > 1) throw Error('Conflicting node types');
    if (
      n.light !== undefined &&
      (!n.light ||
        !['point', 'spot', 'directional'].includes(n.light.kind) ||
        !Number.isFinite(n.light.intensity) ||
        n.light.intensity < 0 ||
        typeof n.light.color !== 'string' ||
        !/^#[0-9a-f]{6}$/i.test(n.light.color))
    )
      throw Error('Invalid light');
    if (
      n.collider !== undefined &&
      (!n.collider ||
        !tuple(n.collider.size, 3) ||
        !tuple(n.collider.offset, 3) ||
        n.collider.size.some((x) => x <= 0))
    )
      throw Error('Invalid collider');
    if (n.rule !== undefined) {
      if (n.model || n.prop || n.group || n.light) throw Error('Rules require a box');
      validateVisualRule(n.rule);
    }
    const s = n.surface;
    validateSurface(s);
    if (n.preset !== undefined) {
      if (typeof n.preset !== 'string' || !n.preset.trim() || n.model || n.light || n.group)
        throw Error('Invalid preset');
      const existing = presets.get(n.preset);
      if (existing && !surfacesEqual(existing, s)) throw Error('Inconsistent preset');
      presets.set(n.preset, s);
    }
    parents.set(n.id, n.parent);
  }
  const checked = new Set<string>();
  for (const id of parents.keys()) {
    const path = new Set<string>();
    let key: string | null = id;
    while (key !== null && !checked.has(key)) {
      if (!parents.has(key) || path.has(key)) throw Error('Broken hierarchy');
      path.add(key);
      key = parents.get(key)!;
    }
    for (const k of path) checked.add(k);
  }
  return JSON.stringify(doc);
}
export function decodeScene(text: string): SceneDocument {
  const d = JSON.parse(text);
  encodeScene(d);
  return d;
}
export class SceneHistory {
  private past: string[] = [];
  private future: string[] = [];
  private baseline: string;
  private current: string;
  get dirty() {
    return this.current !== this.baseline;
  }
  markExported() {
    this.baseline = this.current;
  }
  constructor(doc: SceneDocument) {
    this.baseline = this.current = encodeScene(doc);
  }
  read() {
    return decodeScene(this.current);
  }
  edit(fn: (doc: SceneDocument) => void) {
    const doc = this.read();
    fn(doc);
    const next = encodeScene(doc);
    if (next === this.current) return;
    this.past.push(this.current);
    if (this.past.length > 100) this.past.shift();
    this.future = [];
    this.current = next;
  }
  undo() {
    if (this.past.length) {
      this.future.push(this.current);
      this.current = this.past.pop()!;
    }
  }
  redo() {
    if (this.future.length) {
      this.past.push(this.current);
      this.current = this.future.pop()!;
    }
  }
}
