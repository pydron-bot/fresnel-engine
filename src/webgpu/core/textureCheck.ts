/**
 * What a texture really holds on the GPU, without waiting for it: a small draw takes the mean of each of 32 × 32
 * blocks, and those 8 KB are read back some frames later. One NaN or infinite texel makes its block's mean the same,
 * and the numbers are judged here, not in a shader: a compiler may assume there is no NaN and drop the test for one.
 *
 * Every block carries a mark. Without it the check itself never ran (Safari can drop GPU work and say nothing), which
 * says nothing about the texture.
 */
import * as THREE from 'three/webgpu';
import { Fn, Loop, int, ivec2, screenCoordinate, texture, uniform, vec4 } from 'three/tsl';

// biome-ignore lint: TSL nodes are untyped here
type N = any;
const SIDE = 32;

/** `broken`: something in it is no number. `empty`: nothing but zeros. `unread`: no answer. */
export type Verdict = 'good' | 'broken' | 'empty' | 'unread';

/** Judge the RGBA half floats of a check, `fits` being a further demand on a block's red and green. */
export function judge(halves: ArrayLike<number> | null, fits: (r: number, g: number) => boolean = () => true): Verdict {
  if (!halves || halves.length < SIDE * SIDE * 4) return 'unread';
  const half = THREE.DataUtils.fromHalfFloat;
  let broken = false;
  let light = 0;
  for (let i = 0; i < SIDE * SIDE * 4; i += 4) {
    if (half(halves[i + 3]) !== 1) return 'unread';
    const r = half(halves[i]), g = half(halves[i + 1]), b = half(halves[i + 2]);
    if (!Number.isFinite(r + g + b) || !fits(r, g)) broken = true;
    if (r !== 0 || g !== 0 || b !== 0) light++;
  }
  return light === 0 ? 'empty' : broken ? 'broken' : 'good';
}

class TextureCheck {
  private readonly target = new THREE.RenderTarget(SIDE, SIDE, {
    type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
  });
  private readonly source: N = texture(new THREE.Texture());
  private readonly size: N = uniform(new THREE.Vector2(SIDE, SIDE));
  private readonly quad: THREE.QuadMesh;
  private state = undefined as unknown as THREE.RendererUtils.RendererState;

  constructor(private readonly renderer: THREE.WebGPURenderer) {
    this.target.texture.name = 'texture check';
    const material = new THREE.NodeMaterial();
    material.name = 'texture check';
    material.depthTest = material.depthWrite = false;
    material.blending = THREE.NoBlending;
    // `fragmentNode`: three's own output ends in max(0), which would hide a NaN.
    material.fragmentNode = (Fn as N)(() => {
      const block = ivec2(this.size.div(SIDE).max(1)).toVar();
      const from = ivec2((screenCoordinate as N).xy.floor().mul(this.size).div(SIDE)).toVar();
      const sum = vec4(0).toVar();
      (Loop as N)({ start: int(0), end: block.y, type: 'int', name: 'y' }, ({ y }: N) => {
        (Loop as N)({ start: int(0), end: block.x, type: 'int', name: 'x' }, ({ x }: N) => {
          sum.addAssign(this.source.load(from.add(ivec2(x, y))));
        });
      });
      return vec4(sum.rgb.div(block.x.mul(block.y).toFloat()), 1);
    })();
    this.quad = new THREE.QuadMesh(material);
  }

  async read(of: THREE.Texture): Promise<ArrayLike<number> | null> {
    const image = of.image as { width: number; height: number };
    this.source.value = of;
    this.size.value.set(image.width, image.height);
    this.state = THREE.RendererUtils.resetRendererState(this.renderer, this.state);
    try {
      this.renderer.setRenderTarget(this.target);
      this.quad.render(this.renderer);
    } finally {
      THREE.RendererUtils.restoreRendererState(this.renderer, this.state);
    }
    return (await this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, SIDE, SIDE)) as ArrayLike<number>;
  }
}

const checks = new WeakMap<object, TextureCheck>();

/** Never throws. Costs one small draw, and the answer comes when the GPU has done it. */
export async function checkTexture(renderer: THREE.WebGPURenderer, of: THREE.Texture, fits?: (r: number, g: number) => boolean): Promise<Verdict> {
  // After the frame that asks, not in the middle of it.
  await new Promise((done) => setTimeout(done, 0));
  try {
    let check = checks.get(renderer);
    if (!check) checks.set(renderer, (check = new TextureCheck(renderer)));
    return judge(await check.read(of), fits);
  } catch {
    return 'unread';
  }
}
