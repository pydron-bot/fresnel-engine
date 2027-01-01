/**
 * What a texture really holds on the GPU, without waiting for it: a small draw takes the mean of each of 32 × 32
 * blocks, and those 8 KB are read back some frames later. One NaN or infinite texel makes its block's mean the same,
 * and the numbers are judged here, not in a shader: a compiler may assume there is no NaN and drop the test for one.
 *
 * Every block carries a mark, another one each time. Without it this check itself never ran (Safari can drop GPU work
 * and say nothing), and what was read is nothing at all or the check before, which says nothing about the texture.
 */
import * as THREE from 'three/webgpu';
import { Fn, Loop, cubeTexture, float, int, ivec2, screenCoordinate, texture, uniform, vec3, vec4 } from 'three/tsl';

// biome-ignore lint: TSL nodes are untyped here
type N = any;
const SIDE = 32;
/** Marks start again after this many: half floats count to 2048. */
const MARKS = 1000;

/** `broken`: something in it is no number. `empty`: nothing but zeros. `unread`: no answer. */
export type Verdict = 'good' | 'broken' | 'empty' | 'unread';

/** Judge the RGBA half floats of a check, `fits` being a further demand on a block's red and green, `mark` the one this check drew. */
export function judge(halves: ArrayLike<number> | null, fits: (r: number, g: number) => boolean = () => true, mark = 1): Verdict {
  if (!halves || halves.length < SIDE * SIDE * 4) return 'unread';
  const half = THREE.DataUtils.fromHalfFloat;
  let broken = false;
  let light = 0;
  for (let i = 0; i < SIDE * SIDE * 4; i += 4) {
    if (half(halves[i + 3]) !== mark) return 'unread';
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
  private readonly cubeSource: N = cubeTexture(new THREE.CubeTexture());
  private readonly size: N = uniform(new THREE.Vector2(SIDE, SIDE));
  private readonly mark: N = uniform(0);
  private readonly quad: THREE.QuadMesh;
  private readonly cubeQuad: THREE.QuadMesh;
  private state = undefined as unknown as THREE.RendererUtils.RendererState;

  constructor(private readonly renderer: THREE.WebGPURenderer) {
    this.target.texture.name = 'texture check';
    const material = new THREE.NodeMaterial();
    material.name = 'texture check';
    material.depthTest = material.depthWrite = false;
    material.blending = THREE.NoBlending;
    // `fragmentNode`: three's own output ends in max(0), which would hide a NaN.
    material.fragmentNode = (Fn as N)(() => {
      // Rounded up, so that no column is left out where the size isn't a multiple of 32.
      const block = ivec2(this.size.div(SIDE).ceil()).toVar();
      const from = ivec2((screenCoordinate as N).xy.floor().mul(this.size).div(SIDE)).toVar();
      const sum = vec4(0).toVar();
      (Loop as N)({ start: int(0), end: block.y, type: 'int', name: 'y' }, ({ y }: N) => {
        (Loop as N)({ start: int(0), end: block.x, type: 'int', name: 'x' }, ({ x }: N) => {
          sum.addAssign(this.source.load(from.add(ivec2(x, y))));
        });
      });
      return vec4(sum.rgb.div(block.x.mul(block.y).toFloat()), this.mark);
    })();
    this.quad = new THREE.QuadMesh(material);

    // r187+ PMREMs are native `CubeTexture`s: `textureLoad` does not accept `texture_cube<f32>`, so sample all 6 faces
    // across mip 0 using `cubeTexture(...).sample(dir).level(0)`. NaN/Inf propagates identically through linear filtering.
    const cubeMat = new THREE.NodeMaterial();
    cubeMat.name = 'cube texture check';
    cubeMat.depthTest = cubeMat.depthWrite = false;
    cubeMat.blending = THREE.NoBlending;
    cubeMat.fragmentNode = (Fn as N)(() => {
      const faceSize = this.size.x.max(1.0);
      const block = ivec2(this.size.div(SIDE).ceil()).toVar();
      const from = ivec2((screenCoordinate as N).xy.floor().mul(this.size).div(SIDE)).toVar();
      const sum = vec4(0).toVar();
      (Loop as N)({ start: int(0), end: block.y, type: 'int', name: 'y' }, ({ y }: N) => {
        (Loop as N)({ start: int(0), end: block.x, type: 'int', name: 'x' }, ({ x }: N) => {
          const u = float(from.x.add(x)).add(0.5).div(faceSize).mul(2.0).sub(1.0);
          const v = float(from.y.add(y)).add(0.5).div(faceSize).mul(2.0).sub(1.0);
          sum.addAssign(this.cubeSource.sample(vec3(1.0, v, u.negate())).level(0));
          sum.addAssign(this.cubeSource.sample(vec3(-1.0, v, u)).level(0));
          sum.addAssign(this.cubeSource.sample(vec3(u, 1.0, v.negate())).level(0));
          sum.addAssign(this.cubeSource.sample(vec3(u, -1.0, v)).level(0));
          sum.addAssign(this.cubeSource.sample(vec3(u, v, 1.0)).level(0));
          sum.addAssign(this.cubeSource.sample(vec3(u.negate(), v, -1.0)).level(0));
        });
      });
      return vec4(sum.rgb.div(block.x.mul(block.y).toFloat().mul(6.0)), this.mark);
    })();
    this.cubeQuad = new THREE.QuadMesh(cubeMat);
  }

  async read(of: THREE.Texture, fits?: (r: number, g: number) => boolean): Promise<Verdict> {
    const isCube = (of as { isCubeTexture?: boolean }).isCubeTexture === true;
    const rawImg = of.image as { width?: number; height?: number } | Array<{ width?: number; height?: number }> | undefined;
    const w = isCube
      ? (of.mipmaps?.[0] as { width?: number } | undefined)?.width
        ?? (Array.isArray(rawImg) ? rawImg[0]?.width : rawImg?.width)
        ?? SIDE
      : (rawImg as { width: number }).width;
    const h = isCube ? w : (rawImg as { height: number }).height;
    if (isCube) this.cubeSource.value = of;
    else this.source.value = of;
    this.size.value.set(Math.max(1, w), Math.max(1, h));
    const mark = (this.mark.value = (this.mark.value % MARKS) + 1);
    this.state = THREE.RendererUtils.resetRendererState(this.renderer, this.state);
    try {
      this.renderer.setRenderTarget(this.target);
      (isCube ? this.cubeQuad : this.quad).render(this.renderer);
    } finally {
      THREE.RendererUtils.restoreRendererState(this.renderer, this.state);
    }
    return judge((await this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, SIDE, SIDE)) as ArrayLike<number>, fits, mark);
  }
}

const checks = new WeakMap<object, TextureCheck>();

/** Runs something in one task, with what it draws counted as somebody's (`GamePipeline.inWorld`). */
export type Within = <T>(draw: () => T) => T;

/**
 * Never throws. Costs one small draw, and the answer comes when the GPU has done it. `over`: the texture was let go.
 * `within`: whose draw it is, where a renderer has two worlds; else it is that of the one on screen by then.
 */
export async function checkTexture(
  renderer: THREE.WebGPURenderer, of: THREE.Texture, fits?: (r: number, g: number) => boolean, over: () => boolean = () => false,
  within: Within = (draw) => draw(),
): Promise<Verdict> {
  // After the frame that asks, not in the middle of it.
  await new Promise((done) => setTimeout(done, 0));
  if (over()) return 'unread'; // Drawing with it would make it again, for nobody to free.
  try {
    let check = checks.get(renderer);
    if (!check) checks.set(renderer, (check = new TextureCheck(renderer)));
    const { read } = check;
    return await within(() => read.call(check, of, fits));
  } catch {
    return 'unread';
  }
}
