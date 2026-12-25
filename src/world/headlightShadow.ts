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
import { warming } from '../webgpu/core/warming';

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

/** How often the scene is looked through for batches, in ms. */
const LOOK_AGAIN_MS = 1000;
/** Metres a shader may move a corner away from where its instance puts it (wind, a walk, a wheel). */
const LOOSE = 4;

/** The scene's batches that cast shadows and that three never culls: one instance in reach, or a whole city of others. */
class Batches {
  private at = -Infinity;
  private readonly list: THREE.InstancedMesh[] = [];
  constructor(private readonly scene: THREE.Object3D) {}

  get(): readonly THREE.InstancedMesh[] {
    const now = performance.now();
    if (now - this.at > LOOK_AGAIN_MS) {
      this.at = now;
      this.list.length = 0;
      this.scene.traverse((o) => {
        const m = o as THREE.InstancedMesh;
        // (What hangs from a batch would be hidden with it.)
        if (m.isInstancedMesh && m.castShadow && !m.frustumCulled && !m.children.length) this.list.push(m);
      });
    }
    return this.list;
  }
}

const cone = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0, reach: 0 };
/** (The map is square, but its corners look at the sky and the bonnet, where no headlight shines.) */
const TAN = Math.tan(HALF_ANGLE), COS = Math.cos(HALF_ANGLE);

/** Can any instance of `m` throw a shadow in the lamps' cone? By the sphere round each one, at the size it is drawn. */
function reaches(m: THREE.InstancedMesh): boolean {
  const a = m.instanceMatrix.array, w = m.matrixWorld.elements;
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  const s = m.geometry.boundingSphere!, own = s.center.length() + s.radius;
  if (!Number.isFinite(own)) return true;
  const big = m.matrixWorld.getMaxScaleOnAxis();
  for (let i = 0, o = 0; i < m.count; i++, o += 16) {
    const x = a[o + 12], y = a[o + 13], z = a[o + 14];
    const dx = w[0] * x + w[4] * y + w[8] * z + w[12] - cone.x;
    const dy = w[1] * x + w[5] * y + w[9] * z + w[13] - cone.y;
    const dz = w[2] * x + w[6] * y + w[10] * z + w[14] - cone.z;
    const size = Math.max(a[o] ** 2 + a[o + 1] ** 2 + a[o + 2] ** 2, a[o + 4] ** 2 + a[o + 5] ** 2 + a[o + 6] ** 2, a[o + 8] ** 2 + a[o + 9] ** 2 + a[o + 10] ** 2);
    if (!size) continue;
    const r = own * Math.sqrt(size) * big + LOOSE;
    const along = dx * cone.fx + dy * cone.fy + dz * cone.fz;
    if (along < -r || along > cone.reach + r) continue;
    // From the cone's side: how far out it is there, and the sphere's share of that.
    const out = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
    if (out <= Math.max(0, along) * TAN + r / COS) return true;
  }
  return false;
}

/** Three's own shadow map, drawn from inside a full-screen pass: of the game's scene, and only when it is on. */
class BeamShadowNode extends THREE.ShadowNode {
  private readonly batches: Batches;
  private readonly hidden: THREE.InstancedMesh[] = [];
  constructor(private readonly owner: HeadlightShadow) {
    super(owner.light, owner.light.shadow);
    this.batches = new Batches(owner.scene);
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
    const { hidden, owner: { light } } = this;
    cone.x = light.position.x; cone.y = light.position.y; cone.z = light.position.z;
    cone.fx = light.target.position.x - cone.x; cone.fy = light.target.position.y - cone.y; cone.fz = light.target.position.z - cone.z;
    cone.reach = light.distance;
    // (All of them while a loading screen is up: then each is to have what drawing it takes.)
    if (light.shadow.needsUpdate && !warming.on) for (const m of this.batches.get()) {
      if (!m.visible || reaches(m)) continue;
      m.visible = false;
      hidden.push(m);
    }
    f.scene = this.owner.scene;
    f.renderer._callDepth = SCENE_DEPTH;
    try {
      super.updateBefore(frame);
    } finally {
      for (const m of hidden) m.visible = true;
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
