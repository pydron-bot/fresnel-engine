/**
 * 6.21.0: SMAA whose third stage (neighbourhood blending) runs inline in the pass that samples it, instead of in a
 * full-screen pass of its own whose texture the output pass then copies to the canvas. Edges and weights are drawn as
 * in three's `SMAANode`; the blend is the same shader (Jimenez et al., "SMAA: Enhanced Subpixel Morphological
 * Antialiasing", 2012, `SMAANeighborhoodBlendingPS`), returned as the node's value at the sampling pass's own UV.
 * On High at 1280×720 on a P1000 that pass was ~0.24 ms of a ~0.48 ms SMAA (`scripts/post-pass-probe.mjs`).
 *
 * Only where nothing after SMAA needs its result as a texture (the lens pass and FSR read it at offsets): `post.ts`
 * picks three's node there.
 */
import * as THREE from 'three/webgpu';
import { abs, Fn, If, mix, sign, uv, vec2, vec4, dot } from 'three/tsl';
import * as smaaModule from 'three/examples/jsm/tsl/display/SMAANode.js';

/** three's SMAANode class (its JS default export; the type declarations only declare `smaa()`). */
const SMAANode = (smaaModule as unknown as { default: new (textureNode: N) => THREE.TempNode<'vec4'> }).default;

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** three's SMAANode internals this class reaches into (all set in its constructor). */
interface SmaaInternals {
  textureNode: N;
  _invSize: { value: THREE.Vector2 };
  _weightsTextureUniform: N;
  _renderTargetEdges: THREE.RenderTarget;
  _renderTargetWeights: THREE.RenderTarget;
  _renderTargetBlend: THREE.RenderTarget;
  _materialEdges: THREE.NodeMaterial;
  _materialWeights: THREE.NodeMaterial;
}

const quad = new THREE.QuadMesh(new THREE.NodeMaterial());
let state = undefined as unknown as THREE.RendererUtils.RendererState;
const size = new THREE.Vector2();

export class InlineSmaaNode extends SMAANode {
  static get type(): string { return 'InlineSmaaNode'; }
  readonly isInlineSmaa = true;

  private get i(): SmaaInternals { return this as unknown as SmaaInternals; }

  /**
   * `clearWeights` false (an immediate-mode GPU, `post.ts` `immediateModeGpu`): the weights pass, which writes every
   * pixel, doesn't clear its target first. The edges pass discards edgeless pixels, so it always clears.
   */
  constructor(textureNode: N, private readonly clearWeights = true) {
    super(textureNode);
    // The blend target is never drawn: keep it a pixel.
    this.i._renderTargetBlend.setSize(1, 1);
    // Edges and weights in 8 bits, as the reference implementation stores them (three uses half floats): half the
    // bandwidth of the two passes. Set before the targets are first drawn.
    this.i._renderTargetEdges.texture.type = THREE.UnsignedByteType;
    this.i._renderTargetWeights.texture.type = THREE.UnsignedByteType;
  }

  setSize(width: number, height: number): void {
    this.i._invSize.value.set(1 / width, 1 / height);
    this.i._renderTargetEdges.setSize(width, height);
    this.i._renderTargetWeights.setSize(width, height);
  }

  /** Edges and weights; the blend is this node's value, evaluated where it is sampled. */
  updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer as THREE.Renderer;
    state = THREE.RendererUtils.resetRendererState(renderer, state);
    renderer.getDrawingBufferSize(size);
    this.setSize(size.x, size.y);
    renderer.setRenderTarget(this.i._renderTargetEdges);
    quad.material = this.i._materialEdges;
    quad.render(renderer);
    renderer.setRenderTarget(this.i._renderTargetWeights);
    quad.material = this.i._materialWeights;
    renderer.autoClear = this.clearWeights;
    quad.render(renderer);
    THREE.RendererUtils.restoreRendererState(renderer, state);
    return undefined;
  }

  setup(builder: THREE.NodeBuilder): N {
    // three's setup builds the edge and weight materials (and a blend material, never drawn).
    (SMAANode.prototype as unknown as { setup(b: THREE.NodeBuilder): N }).setup.call(this, builder);
    const src = this.i.textureNode, weights = this.i._weightsTextureUniform, invSize = this.i._invSize as N;
    // The sampling pass's UV: a full-screen quad's, as three's blend pass uses.
    const uvNode = src.uvNode || uv();
    return Fn(() => {
      const off1 = vec4(uvNode.xy, uvNode.xy).add(vec4(invSize.xy, invSize.xy).mul(vec4(1.0, 0.0, 0.0, 1.0)));
      const result = vec4().toVar();
      const a = vec4().toVar();
      a.xz = weights.sample(uvNode).xz;
      a.y = weights.sample(off1.zw).g;
      a.w = weights.sample(off1.xy).a;
      If(dot(a, vec4(1.0)).lessThan(1e-5), () => {
        result.assign(src.sample(uvNode));
      }).Else(() => {
        const offset = vec2().toVar();
        offset.x = a.a.greaterThan(a.b).select(a.a, a.b.negate());
        offset.y = a.g.greaterThan(a.r).select(a.g, a.r.negate());
        If(abs(offset.x).greaterThan(abs(offset.y)), () => {
          offset.y.assign(0);
        }).Else(() => {
          offset.x.assign(0);
        });
        const C = src.sample(uvNode).toVar();
        const tc = vec2(uvNode).toVar();
        tc.addAssign(sign(offset).mul(invSize));
        const Cop = src.sample(tc).toVar();
        const s = abs(offset.x).greaterThan(abs(offset.y)).select(abs(offset.x), abs(offset.y)).toVar();
        result.assign(mix(C, Cop, s));
      });
      return result;
    })();
  }
}
