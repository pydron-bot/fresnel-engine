import * as THREE from 'three/webgpu';
import { mrt, positionView, vec4, velocity } from 'three/tsl';

/**
 * v6.6.2: a transparent effect material (smoke, glows, rain streaks …) writes no motion: in the scene pass's velocity
 * target (`sceneVelocityOutput`) it outputs zero at zero alpha, which its own (normal or additive) blending turns into
 * "leave what is there". Motion blur and TAA then move what is behind it with its own motion instead of smearing it
 * with the quad's. Its colour is untouched, and passes without a velocity target are not affected.
 */
export function keepSceneVelocity(material: THREE.Material): void {
  material.userData.keepSceneVelocity = true;
}

/** The scene pass's velocity output for the material being built: its motion, or nothing for `keepSceneVelocity`. */
class SceneVelocityNode extends THREE.Node {
  constructor() {
    super('vec4');
  }

  setup(builder: THREE.NodeBuilder): THREE.Node {
    const keep = (builder.material as THREE.Material | null)?.userData?.keepSceneVelocity === true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return keep ? vec4(0, 0, 0, 0) : vec4(velocity as any, 0, 1);
  }
}

/** The velocity MRT output (with the target's blend mode set to the material's: see `keepSceneVelocity`). */
export function sceneVelocityOutput(): THREE.Node {
  return new SceneVelocityNode();
}

const size = new THREE.Vector2();
let state = {} as ReturnType<typeof THREE.RendererUtils.resetRendererState>;

/**
 * The screen motion of what moves by itself (`PostOutputOptions.movers`), drawn with its own materials into a target of
 * its own: `.xy` as {@link sceneVelocityOutput} has it, `.z` how far in front of the camera it is, m (0: nothing here).
 * Only on frames where it is {@link due}: with nothing blurred, nothing is drawn.
 */
export class MoverVelocity {
  private readonly target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  /** Three asks for a scene. The movers stay where they are in theirs: they are only listed here. */
  private readonly scene = new THREE.Scene();
  private readonly out: THREE.MRTNode;
  /** Draw it this frame. */
  due = false;
  /** It was drawn on the last frame, so what it calls the last frame is. */
  fresh = false;

  constructor(private readonly from: THREE.Scene, private readonly camera: THREE.Camera, private readonly movers: () => readonly THREE.Object3D[], private readonly unlit: () => THREE.Lighting) {
    this.target.texture.name = 'velocity';
    this.target.texture.generateMipmaps = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.out = mrt({ velocity: vec4(velocity as any, positionView.z.negate(), 1) });
    (this.out as unknown as { userData: object }).userData = { slimPrePass: true, needAlbedo: false };
    this.scene.name = 'movers';
    this.scene.matrixAutoUpdate = this.scene.matrixWorldAutoUpdate = false;
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  /** @param placed the frame's matrices are worked out already */
  render(renderer: THREE.Renderer, placed: boolean): void {
    if (!this.due) {
      this.fresh = false;
      return;
    }
    if (!placed) this.from.updateMatrixWorld();
    const lighting = this.unlit();
    state = THREE.RendererUtils.resetRendererState(renderer, state);
    const r = renderer as THREE.Renderer & { lighting: THREE.Lighting; transparent: boolean; _nodes: { nodeFrame: { frameId: number } } };
    const { lighting: lit, transparent } = r;
    // Which half of a culled batch is drawn is decided there (`InstanceCuller`).
    renderer.setRenderObjectFunction(state.renderObjectFunction as Parameters<THREE.Renderer['setRenderObjectFunction']>[0]);
    // Three only takes the camera down when something is drawn, and there may have been no mover in the last picture.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (velocity as any).update({ frameId: r._nodes.nodeFrame.frameId, camera: this.camera, object: this.scene });
    try {
      renderer.getDrawingBufferSize(size);
      this.target.setSize(size.x, size.y);
      // The land they stand on is their own scene's (`WorldLift`).
      this.scene.userData.worldLift = this.from.userData.worldLift;
      this.scene.children = this.movers() as THREE.Object3D[];
      renderer.setRenderTarget(this.target);
      renderer.setMRT(this.out);
      r.lighting = lighting;
      r.transparent = false;
      renderer.render(this.scene, this.camera);
    } finally {
      this.scene.children = [];
      r.lighting = lit;
      r.transparent = transparent;
      THREE.RendererUtils.restoreRendererState(renderer, state);
    }
    this.fresh = true;
  }

  dispose(): void {
    this.target.dispose();
  }
}
