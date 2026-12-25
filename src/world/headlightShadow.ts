/**
 * What one car's headlights throw a shadow of (the player's): a depth map from between its lamps, read where the
 * headlights are worked out for the whole picture (`deferredHeadlightsNode`).
 *
 * It is no light of the scene, on purpose. A `SpotLight` that comes and goes changes the scene's lights, and every
 * lit material is compiled again for that; this only draws the scene's shadow casters once more, with the programs
 * the sun's shadow already has, and only while it is on.
 */
import * as THREE from 'three/webgpu';
import { context, float, select, uniform } from 'three/tsl';
import { shadowLights } from '../webgpu/core/shadowLights';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Half the angle the map covers, rad: the low beam's cone, near enough. */
const HALF_ANGLE = 0.86;

/**
 * How deep in other renders the game's scene is drawn: in a pass of the picture's quad. Three builds every shader
 * again for a target drawn at another depth (`RenderContexts.get`, r186), so this map is drawn as if from the scene's
 * pass, as the sun's are.
 */
const SCENE_DEPTH = 1;

type Cascaded = THREE.LightShadow & { shadowNode?: { lights?: THREE.Light[] } };

const shadowMaterialOf = (node: { light: THREE.Light }): THREE.NodeMaterial =>
  (THREE.ShadowBaseNode.prototype as unknown as { getShadowMaterial(this: { light: THREE.Light }): THREE.NodeMaterial }).getShadowMaterial.call(node);

const INST_CACHE_MS = 1000;
/** Slightly wider than `tan(HALF_ANGLE)` (~1.16) to keep wide meshes and shadows at the cone rim intact. */
const CONE_TAN = 1.25;
/** Margin around instance origins for vehicles, props, and character bounds when cone-culling. */
const CONE_MARGIN = 10;

interface InstCache { at: number; meshes: THREE.InstancedMesh[] }
const instCache = new WeakMap<THREE.Scene, InstCache>();

function shadowInstancedMeshes(scene: THREE.Scene): THREE.InstancedMesh[] {
  if (typeof scene?.traverse !== 'function') return [];
  const now = performance.now();
  let entry = instCache.get(scene);
  if (!entry) {
    entry = { at: -Infinity, meshes: [] };
    instCache.set(scene, entry);
  }
  if (now - entry.at > INST_CACHE_MS) {
    const list = entry.meshes;
    list.length = 0;
    scene.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh && im.castShadow && !im.frustumCulled) list.push(im);
    });
    entry.at = now;
  }
  return entry.meshes;
}

function anyInstanceInCone(
  im: THREE.InstancedMesh,
  ox: number, oy: number, oz: number,
  fx: number, fy: number, fz: number,
  reach: number,
): boolean {
  const n = im.count;
  if (n <= 0) return false;
  const arr = im.instanceMatrix?.array;
  if (!arr || arr.length < n * 16) return true;
  const mw = im.matrixWorld?.elements;
  const transformed = mw && (mw[0] !== 1 || mw[5] !== 1 || mw[10] !== 1 || mw[12] !== 0 || mw[13] !== 0 || mw[14] !== 0 || mw[1] !== 0 || mw[2] !== 0 || mw[4] !== 0 || mw[6] !== 0 || mw[8] !== 0 || mw[9] !== 0);
  const pad = Math.max(CONE_MARGIN, (im.geometry?.boundingSphere?.radius ?? 0) + 2);
  const minAlong = -Math.min(pad, 12);
  const maxAlong = reach + pad;
  for (let i = 0; i < n; i++) {
    const o = i * 16;
    const lx = arr[o + 12], ly = arr[o + 13], lz = arr[o + 14];
    const wx = transformed ? mw[0] * lx + mw[4] * ly + mw[8] * lz + mw[12] : lx;
    const wy = transformed ? mw[1] * lx + mw[5] * ly + mw[9] * lz + mw[13] : ly;
    const wz = transformed ? mw[2] * lx + mw[6] * ly + mw[10] * lz + mw[14] : lz;
    const dx = wx - ox, dy = wy - oy, dz = wz - oz;
    const along = dx * fx + dy * fy + dz * fz;
    if (along < minAlong || along > maxAlong) continue;
    const perp2 = dx * dx + dy * dy + dz * dz - along * along;
    const rad = Math.max(0, along) * CONE_TAN + pad;
    if (perp2 <= rad * rad) return true;
  }
  return false;
}

/** Three's own shadow map, drawn from inside a full-screen pass: of the game's scene, and only when it is on. */
class BeamShadowNode extends THREE.ShadowNode {
  private readonly hidden: THREE.InstancedMesh[] = [];
  constructor(private readonly owner: HeadlightShadow) {
    super(owner.light, owner.light.shadow);
  }
  /** Three keeps one shadow material a light, and builds every caster's shader again for each: the sun's has them all. */
  getShadowMaterial(): THREE.NodeMaterial {
    return shadowMaterialOf({ light: this.owner.programs() });
  }
  updateBefore(frame: THREE.NodeFrame): undefined {
    if (!this.owner.on) return undefined;
    // (The frame is the pass's, whose scene is one quad.)
    const f = frame as unknown as { scene: unknown; renderer: { _callDepth: number } };
    const quad = f.scene, depth = f.renderer._callDepth;
    const hidden = this.hidden;
    hidden.length = 0;
    const l = this.owner.light;
    const lp = l.position, tp = l.target.position;
    let fx = tp.x - lp.x, fy = tp.y - lp.y, fz = tp.z - lp.z;
    const fl = Math.hypot(fx, fy, fz);
    if (fl > 1e-4) {
      fx /= fl; fy /= fl; fz /= fl;
      for (const im of shadowInstancedMeshes(this.owner.scene)) {
        if (!im.visible) continue;
        if (!anyInstanceInCone(im, lp.x, lp.y, lp.z, fx, fy, fz, l.distance)) {
          im.visible = false;
          hidden.push(im);
        }
      }
    }
    f.scene = this.owner.scene;
    f.renderer._callDepth = SCENE_DEPTH;
    try {
      super.updateBefore(frame);
    } finally {
      for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
      hidden.length = 0;
      f.scene = quad;
      f.renderer._callDepth = depth;
    }
    return undefined;
  }
}

export class HeadlightShadow {
  /** Where it is drawn from. Never put in the scene. */
  readonly light = new THREE.SpotLight(0xffffff, 1, 40, HALF_ANGLE);
  private _on = false;
  private readonly active = uniform(0);
  /** Is it drawn at all? Off, everything ahead is lit as if nothing stood in between. */
  get on(): boolean { return this._on; }
  set on(v: boolean) {
    this._on = v;
    this.active.value = v ? 1 : 0;
  }
  private readonly node: BeamShadowNode;

  constructor(readonly scene: THREE.Scene, size = 512, reach = 40) {
    const { light } = this;
    light.name = 'headlights';
    light.castShadow = true;
    light.distance = reach;
    light.shadow.mapSize.set(size, size);
    light.shadow.camera.near = 0.5;
    light.shadow.camera.far = reach;
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.bias = -0.0012;
    light.shadow.normalBias = 0.04;
    light.shadow.autoUpdate = false;
    this.node = new BeamShadowNode(this);
  }

  /** The lamps are at (x, y, z), shining along the unit vector (fx, fy, fz). Draws the map again this frame. */
  aim(x: number, y: number, z: number, fx: number, fy: number, fz: number): void {
    const { light } = this;
    light.position.set(x, y, z);
    light.target.position.set(x + fx, y + fy, z + fz);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
    light.shadow.needsUpdate = true;
  }

  /** The light whose shadow already has a shader for every caster: the scene's sun (or its first cascade), else this one. */
  programs(): THREE.Light {
    for (const l of shadowLights(this.scene)) {
      if ((l as THREE.DirectionalLight).isDirectionalLight) return (l.shadow as Cascaded).shadowNode?.lights?.[0] ?? l;
    }
    return this.light;
  }

  /** 1 where the lamps reach the world point `wp`, 0 in the shadow of something. */
  at(wp: N): N {
    const sampled = (context as N)(this.node, { shadowPositionWorld: wp }).x;
    return select(this.active.greaterThan(0.5), sampled, float(1));
  }

  dispose(): void {
    this.on = false;
    this.node.dispose();
    this.light.dispose();
  }
}
