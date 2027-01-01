/**
 * The environment light (a PMREM: the surroundings, filtered once for each roughness) baked over some frames instead
 * of in one. Its filter takes 256 samples or more for each of 130,000 pixels: in one frame that is a hitch every time
 * the sun has moved a little, longest on a phone, whose browser ends graphics work that goes on too long altogether.
 *
 * The passes are three's own (`PMREMGenerator`, r188), into a target of its own kind and with the same result; only when
 * each is drawn differs: one cube face of the scene, or about as many samples of the filter as one face of its finest
 * level takes, per {@link EnvironmentBake.turn}. The scene is drawn into the generator's own picture and filtered from
 * there. Until the last step the target holds some of the new light and some of the old, so draw into one that isn't in
 * use (`core/checkedEnvironment.ts`).
 */
import * as THREE from 'three/webgpu';
import { gpuIdle } from '../core/gpuIdle';

const SIZE = 256;
const NEAR = 0.1;
const FAR = 5000;
/** What the filter samples for one pixel (three's `GGX_SAMPLES`), and of its roughest levels (`ggxIntegration`: half of a 16 px cube, `INTEGRATION_LEVELS`). */
const SAMPLES = 256;
const ROUGH_SAMPLES = 3 * 16 * 16;
const ROUGH_LEVELS = 3;
/** At most this many samples a step: a face of the first filtered level. */
const STEP_SAMPLES = 128 * 128 * SAMPLES;

/** The parts of three's generator the steps are made of. */
interface Passes {
  /** Draws a material into the six faces of a level. */
  _cubeMapGenerator: { _boxMesh: THREE.Mesh; render(target: THREE.CubeRenderTarget, lod: number, material: THREE.Material): void };
  _setSize(size: number): void;
  _allocateTarget(): THREE.CubeRenderTarget;
  _getSourceTarget(depthBuffer: boolean): THREE.CubeRenderTarget;
  _sourceTarget: THREE.CubeRenderTarget | null;
  /** Every level, one after the other. */
  _applyPMREM(target: THREE.CubeRenderTarget): void;
}

export class EnvironmentBake {
  /** Where the light is baked: into the same one again if no other is given. */
  target: THREE.RenderTarget | null = null;
  private readonly pmrem: THREE.PMREMGenerator;
  /** Its six cameras; {@link face} draws with one. */
  private readonly eyes = new THREE.CubeCamera(NEAR, FAR, null as unknown as THREE.CubeRenderTarget);
  private left: (() => void)[] = [];

  private busy = false;
  private bakeSeq = 0;
  private disposed = false;

  /** `idle` resolves when the GPU is through with what it was given ({@link turn}). */
  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly idle: (r: THREE.WebGPURenderer) => Promise<void> = gpuIdle) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  /** Steps still to go (0: the light is whole). */
  get pending(): number {
    return this.left.length;
  }

  /** A target of the size and kind the steps draw into. */
  allocate(): THREE.RenderTarget {
    const p = this.pmrem as unknown as Passes;
    p._setSize(SIZE);
    return p._allocateTarget();
  }

  /** All of `scene`'s light, now: by the same steps, so that neither way ever compiles what the other hasn't. */
  bake(scene: THREE.Scene, into = this.target): THREE.RenderTarget {
    this.start(scene, into);
    while (this.left.length) this.step();
    return this.target!;
  }

  /** Begin again with `scene` as it is now: {@link step} does the work. */
  start(scene: THREE.Scene, into = this.target): void {
    const p = this.pmrem as unknown as Passes;
    this.bakeSeq++;
    p._setSize(SIZE);
    const target = (this.target = into ?? this.allocate()) as THREE.CubeRenderTarget;
    const source = p._getSourceTarget(true);
    this.left = [];
    for (let i = 0; i < 6; i++) this.left.push(() => this.capture(source, scene, i));
    let step: (() => void)[] = [];
    let samples = 0;
    const close = () => {
      const all = step;
      if (all.length) this.left.push(() => { for (const f of all) f(); });
      step = [];
      samples = 0;
    };
    const levels = target.texture.mipmaps!.length;
    for (let lod = 0; lod < levels; lod++) {
      // (The first level is as sharp as the scene: a copy.)
      const each = (SIZE >> lod) ** 2 * (lod === 0 ? 1 : lod < levels - ROUGH_LEVELS ? SAMPLES : ROUGH_SAMPLES);
      for (let i = 0; i < 6; i++) {
        if (samples + each > STEP_SAMPLES) close();
        step.push(() => this.filter(p, target, lod, i));
        samples += each;
      }
    }
    close();
  }

  /**
   * {@link step}, once the GPU has finished the last one; before that, nothing. For a call each frame: on a GPU slower
   * than the frames, steps would pile up in its queue and the picture would wait behind all of them.
   */
  turn(): void {
    if (this.busy || !this.left.length) return;
    this.step();
    this.busy = true;
    void this.idle(this.renderer).finally(() => (this.busy = false));
  }

  /** The next step, if one is left. */
  step(): void {
    const next = this.left.shift();
    if (!next) return;
    const { renderer } = this;
    const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const { autoClear, autoClearColor, autoClearDepth, autoClearStencil } = renderer;
    const xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.autoClear = renderer.autoClearColor = renderer.autoClearDepth = renderer.autoClearStencil = true;
    try {
      next();
    } finally {
      renderer.autoClear = autoClear;
      renderer.autoClearColor = autoClearColor;
      renderer.autoClearDepth = autoClearDepth;
      renderer.autoClearStencil = autoClearStencil;
      renderer.xr.enabled = xr;
      renderer.setRenderTarget(target, face, mip);
      if (!this.left.length) {
        const seq = this.bakeSeq;
        void this.idle(this.renderer).then(() => {
          if (seq === this.bakeSeq && !this.left.length && !this.disposed) this.releaseSource();
        }, () => undefined);
      }
    }
  }

  /** Free PMREMGenerator's scratch cubemap (+ depth buffer, ~8 MiB) once a bake finishes; compiled filter materials stay cached. */
  releaseSource(): void {
    const p = this.pmrem as unknown as Passes;
    if (p._sourceTarget) {
      p._sourceTarget.dispose();
      p._sourceTarget = null;
    }
  }

  /** `what` as one face of the cube sees it, into that face of a level (`CubeCamera.update` draws all six). */
  private face(target: THREE.CubeRenderTarget, lod: number, i: number, what: THREE.Object3D): void {
    const { renderer, eyes } = this;
    if (eyes.coordinateSystem !== renderer.coordinateSystem) {
      eyes.coordinateSystem = renderer.coordinateSystem;
      eyes.updateCoordinateSystem();
    }
    renderer.setRenderTarget(target, i, lod);
    renderer.render(what as THREE.Scene, eyes.children[i] as THREE.Camera);
  }

  /** One face of the scene, into the picture the filter reads: its smaller levels are made with the last one. */
  private capture(source: THREE.CubeRenderTarget, scene: THREE.Scene, i: number): void {
    const { background } = scene;
    const { texture } = source;
    const auto = texture.mipmapsAutoUpdate;
    texture.mipmapsAutoUpdate = auto && i === 5;
    if (background === null) scene.background = this.renderer.getClearColor(new THREE.Color());
    try {
      this.face(source, 0, i, scene);
    } finally {
      scene.background = background;
      texture.mipmapsAutoUpdate = auto;
    }
  }

  /** One face of one level: three goes through all of them, setting each one's roughness, and only this one is drawn. */
  private filter(p: Passes, target: THREE.CubeRenderTarget, level: number, i: number): void {
    const own = p._cubeMapGenerator;
    const box = own._boxMesh;
    p._cubeMapGenerator = {
      _boxMesh: box,
      render: (into, lod, material) => {
        if (lod !== level) return;
        box.material = material;
        this.face(into, lod, i, box);
      },
    };
    try {
      p._applyPMREM(target);
    } finally {
      p._cubeMapGenerator = own;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.left = [];
    this.target?.dispose();
    this.target = null;
    this.pmrem.dispose();
  }
}
