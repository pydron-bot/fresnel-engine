/**
 * What one car's headlights throw a shadow of (the player's): a depth map from between its lamps, read where the
 * headlights are worked out for the whole picture (`deferredHeadlightsNode`).
 *
 * It is no light of the scene, on purpose. A `SpotLight` that comes and goes changes the scene's lights, and every
 * lit material is compiled again for that; this only draws the scene's shadow casters once more, with the programs
 * the sun's shadow already has, and only while it is on.
 */
import * as THREE from 'three/webgpu';
import { context } from 'three/tsl';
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

/** Three's own shadow map, drawn from inside a full-screen pass: of the game's scene, and only when it is on. */
class BeamShadowNode extends THREE.ShadowNode {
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
    f.scene = this.owner.scene;
    f.renderer._callDepth = SCENE_DEPTH;
    try {
      super.updateBefore(frame);
    } finally {
      f.scene = quad;
      f.renderer._callDepth = depth;
    }
    return undefined;
  }
}

export class HeadlightShadow {
  /** Where it is drawn from. Never put in the scene. */
  readonly light = new THREE.SpotLight(0xffffff, 1, 40, HALF_ANGLE);
  /** Is it drawn at all? Off, everything ahead is lit as if nothing stood in between. */
  on = false;
  private readonly node: BeamShadowNode;

  constructor(readonly scene: THREE.Scene, size = 512, reach = 40) {
    const { light } = this;
    light.name = 'headlights';
    light.castShadow = true;
    light.distance = reach;
    light.shadow.mapSize.set(size, size);
    light.shadow.camera.near = 0.5;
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
    return (context as N)(this.node, { shadowPositionWorld: wp }).x;
  }

  dispose(): void {
    this.on = false;
    this.node.dispose();
    this.light.dispose();
  }
}
