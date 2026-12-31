/**
 * The environment light (a PMREM: the surroundings, filtered once for each roughness) baked over some frames instead
 * of in one. Its filter takes 256 samples for each of 100,000 pixels: in one frame that is a hitch every time the sun
 * has moved a little, longest on a phone.
 *
 * The passes are three's own (`PMREMGenerator`, r186), into the same target and with the same result; only when each
 * is drawn differs: one cube face of the scene, or about as many filtered pixels, per {@link EnvironmentBake.turn}.
 * Until the last one the target holds some of the new light and some of the old, so draw into one that isn't in use
 * (`core/checkedEnvironment.ts`).
 */
import * as THREE from 'three/webgpu';
import { gpuIdle } from '../core/gpuIdle';

const SIZE = 256;
const NEAR = 0.1;
const FAR = 5000;
/** At most this many filtered pixels a step (a face of the first filtered level; all the small ones together). */
const STEP_PIXELS = 17_000;
/** Each cube face: which way it looks, and what is up (three's order in the target, left to right, then the next row). */
const FACES: readonly { to: readonly [number, number, number]; up: readonly [number, number, number] }[] = [
  { to: [1, 0, 0], up: [0, 1, 0] },
  { to: [0, -1, 0], up: [0, 0, 1] },
  { to: [0, 0, 1], up: [0, 1, 0] },
  { to: [-1, 0, 0], up: [0, 1, 0] },
  { to: [0, 1, 0], up: [0, 0, -1] },
  { to: [0, 0, -1], up: [0, 1, 0] },
];

/** The parts of three's generator the steps are made of. */
interface Passes {
  _renderer: unknown;
  _cubeSize: number;
  _sizeLods: number[];
  _lodMeshes: THREE.Mesh[];
  _setSize(size: number): void;
  _allocateTarget(depth?: boolean): THREE.RenderTarget;
  _init?(target: THREE.RenderTarget): void;
  _setViewport(target: THREE.RenderTarget, x: number, y: number, w: number, h: number): void;
  _applyGGXFilter(target: THREE.RenderTarget, from: number, to: number): void;
  // r187+ native CubeRenderTarget PMREMGenerator internals.
  _getSourceTarget?(depthBuffer?: boolean): THREE.CubeRenderTarget;
  _applyPMREM?(target: THREE.CubeRenderTarget): void;
}

export class EnvironmentBake {
  /** Where the light is baked: into the same one again if no other is given. */
  target: THREE.RenderTarget | null = null;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly camera = new THREE.PerspectiveCamera(90, 1, NEAR, FAR);
  private left: (() => void)[] = [];

  private busy = false;

  /** `idle` resolves when the GPU is through with what it was given ({@link turn}). */
  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly idle: (r: THREE.WebGPURenderer) => Promise<void> = gpuIdle, private readonly size = SIZE) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  /** Steps still to go (0: the light is whole). */
  get pending(): number {
    return this.left.length;
  }

  /** A target of the size and kind the steps draw into. */
  allocate(): THREE.RenderTarget {
    const p = this.pmrem as unknown as Passes & { _allocateTarget(depth?: boolean): THREE.RenderTarget };
    p._setSize(this.size);
    return typeof p._init === 'function'
      ? p._allocateTarget(true)
      : p._allocateTarget();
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
    p._setSize(this.size);
    const target = (this.target = into ?? this.allocate());
    if (typeof p._init !== 'function') {
      // r187+ rebuilt PMREMGenerator onto native CubeRenderTargets without `_init` / `_lodMeshes`, and
      // `fromScene` ignores `options.renderTarget`. Capture into `_sourceTarget` and run `_applyPMREM` directly into
      // `target` so materials keep one stable CubeTexture reference across bakes.
      if (typeof p._getSourceTarget === 'function' && typeof p._applyPMREM === 'function') {
        const cubeTarget = target as THREE.CubeRenderTarget;
        const sourceTarget = p._getSourceTarget(true);
        this.left = [
          () => {
            const { renderer } = this;
            const prevStencil = renderer.autoClearStencil;
            const prevBg = scene.background;
            try {
              renderer.autoClear = true;
              renderer.autoClearColor = true;
              renderer.autoClearDepth = true;
              renderer.autoClearStencil = true;
              if (prevBg === null) scene.background = renderer.getClearColor(new THREE.Color());
              const cubeCamera = new THREE.CubeCamera(NEAR, FAR, sourceTarget);
              cubeCamera.update(renderer, scene);
            } finally {
              scene.background = prevBg;
              renderer.autoClearStencil = prevStencil;
            }
          },
          () => {
            p._applyPMREM!(cubeTarget);
          },
        ];
        return;
      }
      this.left = [() => {
        this.pmrem.fromScene(scene, 0, NEAR, FAR, { size: this.size });
      }];
      return;
    }
    p._init(target);
    this.left = FACES.map((_, i) => () => this.face(p, target, scene, i));
    // A level is filtered from the one before it, into a picture of its own, and then copied back. The copy looks a
    // pixel over the edge of each face: all six have to be there.
    let step: (() => void)[] = [];
    let pixels = 0;
    const close = () => {
      if (!step.length) return;
      const all = step;
      this.left.push(() => { for (const f of all) f(); });
      step = [];
      pixels = 0;
    };
    for (let lod = 1; lod < p._lodMeshes.length; lod++) {
      const face = p._sizeLods[lod] ** 2;
      const together = Math.max(1, Math.min(6, Math.floor(STEP_PIXELS / face)));
      for (let from = 0; from < 6; from += together) {
        const count = Math.min(together, 6 - from);
        if (pixels + count * face > STEP_PIXELS) close();
        step.push(() => this.filter(p, target, lod, 0, from, count));
        pixels += count * face;
      }
      step.push(() => this.filter(p, target, lod, 1, 0, 6));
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
    const { autoClear, autoClearColor, autoClearDepth } = renderer;
    try {
      next();
    } finally {
      renderer.autoClear = autoClear;
      renderer.autoClearColor = autoClearColor;
      renderer.autoClearDepth = autoClearDepth;
      renderer.setRenderTarget(target, face, mip);
    }
  }

  /** Draw one face of the scene: over what is there (the other faces and levels are in the same picture). */
  private face(p: Passes, target: THREE.RenderTarget, scene: THREE.Scene, i: number): void {
    const { renderer, camera } = this;
    const { to, up } = FACES[i];
    camera.up.set(...up);
    camera.lookAt(...to);
    renderer.autoClear = true;
    renderer.autoClearColor = false;
    renderer.autoClearDepth = true;
    const s = p._cubeSize;
    p._setViewport(target, (i % 3) * s, i > 2 ? s : 0, s, s);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    p._setViewport(target, 0, 0, target.width, target.height);
  }

  /** One of the two passes of a level's filter (0: filter, 1: copy back), for `count` of its faces. */
  private filter(p: Passes, target: THREE.RenderTarget, lod: number, pass: 0 | 1, from: number, count: number): void {
    const { renderer } = this;
    const { geometry } = p._lodMeshes[lod];
    renderer.autoClear = false;
    geometry.setDrawRange(from * 6, count * 6);
    let n = 0;
    p._renderer = {
      setRenderTarget: (t: THREE.RenderTarget) => renderer.setRenderTarget(t),
      render: (mesh: THREE.Mesh, camera: THREE.Camera) => void (n++ === pass && renderer.render(mesh, camera)),
    };
    try {
      p._applyGGXFilter(target, lod - 1, lod);
    } finally {
      p._renderer = renderer;
      geometry.setDrawRange(0, Infinity);
      p._setViewport(target, 0, 0, target.width, target.height);
    }
  }

  dispose(): void {
    this.left = [];
    this.target?.dispose();
    this.target = null;
    this.pmrem.dispose();
  }
}
