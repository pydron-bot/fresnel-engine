/**
 * When two materials are the same shader with other numbers in it: what `instanceTwins.ts` goes by to give an instanced
 * mesh the shader built for another one with a material of its own.
 *
 * three's own material classes without nodes of their own are read off their settings. A material with nodes says so
 * itself ({@link declareTwinShape}). Kept beside the material, not in `userData`: `Material.clone()` copies that through
 * JSON, which makes rubbish of nodes and textures, and a clone may be changed. A clone starts with nothing declared.
 */
import * as THREE from 'three/webgpu';
import { fxOf, SLOTS, type Slot } from './shaderfx';
import { isWholeShadowColor } from './shadowCut';

/** What differs between two materials of one shape. Everything else their nodes read is the same object in both. */
export interface TwinSlots {
  /** Uniforms and texture nodes. */
  nodes?: readonly object[];
  /** Pictures a node made for the material reads, where the node itself isn't at hand. */
  textures?: readonly THREE.Texture[];
}
interface Declared { shape: string; slots: Required<TwinSlots>; own: Map<string, unknown> }
type Props = Record<string, unknown>;
type NodeLike = { isNode?: boolean; isTextureNode?: boolean; type?: string; value?: unknown };

const declared = new WeakMap<THREE.Material, Declared>();

/**
 * Say that `material`'s nodes write the same shader as every other material's declared with the same `shape`, but for
 * `slots`, which are in the same order in each. After its nodes are set; what is set afterwards takes it back.
 */
export function declareTwinShape(material: THREE.NodeMaterial, shape: string, slots: TwinSlots = {}): void {
  declared.set(material, { shape, slots: { nodes: slots.nodes ?? [], textures: slots.textures ?? [] }, own: ownNodes(material) });
}

/** What {@link declareTwinShape} said differs. */
export function twinSlotsOf(material: THREE.Material): Required<TwinSlots> {
  return declared.get(material)?.slots ?? { nodes: [], textures: [] };
}
export function hasTwinShape(material: THREE.Material): boolean {
  return declared.has(material);
}

const slotOf = new Map(Object.entries(SLOTS).map(([slot, property]) => [property as string, slot as Slot]));
/** The nodes a material was given, without what the shader features (`shaderfx.ts`) made of them. */
function ownNodes(material: THREE.Material): Map<string, unknown> {
  const set = fxOf(material), nodes = new Map<string, unknown>();
  for (const [property, value] of Object.entries(material)) {
    if (!(value as NodeLike | null)?.isNode) continue;
    const slot = slotOf.get(property);
    const node = set && slot ? set.own(slot) : value;
    if (node) nodes.set(property, node);
  }
  return nodes;
}
const sameNodes = (a: Map<string, unknown>, b: Map<string, unknown>) => a.size === b.size && [...a].every(([k, node]) => b.get(k) === node);

const ids = new WeakMap<object, number>();
let made = 0;
/** A number for an object, the same for as long as it lives. */
export function idOf(o: object): number {
  let id = ids.get(o);
  if (id === undefined) ids.set(o, id = ++made);
  return id;
}

/** three's own classes: all they put in a shader is in their settings. A game's class may have more. */
const STOCK = new Set<unknown>(['Basic', 'Lambert', 'Phong', 'Standard', 'Physical', 'Toon', 'Normal', 'Matcap'].flatMap((kind) => {
  const all = THREE as unknown as Record<string, unknown>;
  return [all[`Mesh${kind}NodeMaterial`], all[`Mesh${kind}Material`]];
}).filter(Boolean));
let stock: object | undefined;

/** Numeric PBR settings that Three.js r186 always reads as uniforms (never branched on `0` vs non-`0`). */
export const UNIFORM_ONLY_NUMBERS = new Set(['roughness', 'metalness', 'emissiveIntensity', 'envMapIntensity']);

const isPbrStandard = (m: Props): boolean =>
  m.isMeshStandardNodeMaterial === true || m.isMeshStandardMaterial === true
  || m.isMeshPhysicalNodeMaterial === true || m.isMeshPhysicalMaterial === true;

const PICTURES = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap', 'envMap', 'lightMap',
  'specularMap', 'specularColorMap', 'specularIntensityMap', 'displacementMap', 'transmissionMap', 'thicknessMap',
  'clearcoatMap', 'clearcoatRoughnessMap', 'clearcoatNormalMap', 'sheenColorMap', 'sheenRoughnessMap', 'iridescenceMap',
  'iridescenceThicknessMap', 'anisotropyMap', 'gradientMap', 'matcap',
];

/** What a picture's kind and settings put in the code of a shader that reads it, and in its bindings. */
function pictureKey(t: THREE.Texture | null | undefined): string {
  if (!t?.isTexture) return '-';
  const o = t as unknown as Props;
  // (Data, compressed, array, cube, depth, video, a pass's own picture: each is declared or read in its own way.)
  const kinds = Object.keys(o).filter((k) => /^is[A-Z]/.test(k) && o[k] === true).sort();
  return [
    idOf(t.constructor), kinds, t.type, t.format, t.internalFormat, t.colorSpace, t.mapping, t.magFilter, t.minFilter, t.wrapS, t.wrapT, o.wrapR,
    t.channel, t.flipY, t.generateMipmaps, t.anisotropy > 1, o.compareFunction, (o.renderTarget as { samples?: number } | null)?.samples,
  ].join();
}

const UNTURNED = new THREE.Matrix3().elements.join();
/** A picture that is moved or turned on its surface is left to three. (One that starts to move later: `twinState`.) */
const turned = (t: unknown) => {
  const picture = t as THREE.Texture | null;
  if (!picture?.isTexture) return false;
  if (picture.matrixAutoUpdate) picture.updateMatrix();
  return picture.matrix.elements.join() !== UNTURNED;
};

/**
 * A text two materials have in common only where one's shader, with the other's numbers and pictures put in, is what
 * three would build for the other; null where that isn't known. `customProgramCacheKey()` isn't part of it.
 */
export function materialShape(material: THREE.Material, sceneEnv?: THREE.Texture | null): string | null {
  const m = material as unknown as Props;
  const said = declared.get(material);
  // A light's own shadow material is mutated per mesh with `(colorNode, depthNode, positionNode)` object refs.
  if (m.isShadowPassMaterial === true) {
    if (material.transparent || material.alphaHash || Number(material.alphaTest) > 0 || m.alphaTestNode || m.maskNode || m.maskShadowNode) return null;
    if (isWholeShadowColor(m.colorNode) && !m.depthNode && !m.positionNode) return `shadow-whole|${material.side}|${material.depthWrite}|${material.depthTest}`;
    const refId = (n: unknown) => (n && typeof n === 'object' ? idOf(n) : '-');
    return `shadow|${material.side}|${material.depthWrite}|${material.depthTest}|${refId(m.colorNode)}|${refId(m.depthNode)}|${refId(m.positionNode)}`;
  }
  if (!said && !STOCK.has(material.constructor)) return null;
  const set = fxOf(material);
  const features: string[] = [];
  for (const f of set?.features() ?? []) {
    const shape = typeof f.shape === 'function' ? f.shape() : f.shape;
    if (shape === undefined || shape === null) return null;
    features.push(`${f.id}:${shape}`);
  }
  const own = ownNodes(material);
  if (said ? !sameNodes(said.own, own) : own.size > 0) return null;
  // Its own way of doing something (`setupFog`, `onBeforeCompile`) can write anything.
  const numbers: string[] = [];
  stock ??= new THREE.MeshPhysicalNodeMaterial();
  for (const [k, value] of Object.entries(m)) {
    if (typeof value === 'function') return null;
    if (typeof value !== 'number' || k === 'version' || k === 'opacity') continue;
    if (isPbrStandard(m) && UNIFORM_ONLY_NUMBERS.has(k)) continue;
    // three leaves out what does nothing (no clearcoat, no sheen) and hands its own numbers over for each object.
    numbers.push(k in stock ? `${k}${value === 0 ? '-' : '+'}` : `${k}=${value}`);
  }
  const notes: string[] = [];
  for (const [k, value] of Object.entries(material.userData ?? {})) {
    // Pure bookkeeping markers set by `worldSkylight` and boat placement; they emit zero shader code.
    if (k === 'worldSkylight' || k === 'onGround') continue;
    if (value !== null && (typeof value === 'object' || typeof value === 'function')) return null;
    notes.push(`${k}=${String(value)}`);
  }
  const slots = twinSlotsOf(material);
  const slotted = slots.nodes.map((n) => ((n as NodeLike).isTextureNode ? (n as NodeLike).value : null));
  if ([...slotted, ...slots.textures].some(turned)) return null;
  // When `sceneEnv` is set, a PBR material with `envMap === null` samples `scene.environment`, matching `envMap === sceneEnv`.
  const effEnv = (m.envMap as THREE.Texture | null) ?? (isPbrStandard(m) && sceneEnv ? sceneEnv : null);
  // One picture (or uniform) in two places is read once: which are the same is part of the code.
  const pictures = [...PICTURES.map((k) => (k === 'envMap' ? effEnv : (m[k] ?? null))), ...slotted, ...slots.textures];
  const alike = (list: readonly unknown[]) => list.map((x) => (x ? list.indexOf(x) : -1)).join();
  const p = material as THREE.MeshStandardMaterial;
  return [
    said ? `declared ${said.shape}` : 'plain', idOf(material.constructor), material.type, features.join(), numbers.sort().join(), notes.sort().join(),
    material.side, material.shadowSide, material.transparent, material.alphaTest > 0, material.alphaHash, material.alphaToCoverage, material.depthWrite,
    material.depthTest, material.depthFunc, material.colorWrite, material.blending, material.blendEquation, material.blendSrc, material.blendDst,
    material.premultipliedAlpha, material.vertexColors, p.flatShading, p.fog, material.toneMapped, p.wireframe, material.dithering, material.polygonOffset,
    m.normalMapType, m.combine, slots.nodes.map((n) => (n as NodeLike).type ?? 'node').join(), alike(slots.nodes),
    // The light of the surroundings is made from this very picture while three builds.
    effEnv?.uuid,
    // three ties a build to this very list of the material's.
    // r188 moved iridescence thickness to scalar uniforms (`iridescenceThicknessMinimum`/`Maximum`), so no array key is needed.
    pictures.map((t) => pictureKey(t as THREE.Texture | null)).join(';'), alike(pictures),
  ].join('|');
}
