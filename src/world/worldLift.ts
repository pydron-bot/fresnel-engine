/**
 * Hills under a flat world (9.0).
 *
 * A town simulation (traffic, crowds, physics, routes) is easiest and cheapest on a plane. This draws that plane as
 * land in relief: every vertex of a scene is raised by the height of the land at its own x and z, relative to the land
 * under whoever the camera follows. Nothing in the simulation changes, cars and people ride the slopes by themselves,
 * and near the player the drawn world and the simulated one are the same.
 *
 *   const lift = new WorldLift({ minX, minZ, cell: 4, cols, rows, heights });
 *   lift.install(scene, renderer);        // before anything in the scene is compiled
 *   lift.release(camera);                 // each frame, before the game moves its camera
 *   lift.focus(player.x, player.z);       // and before it is drawn, with lift.carry(camera)
 *   lift.at(x, z);                        // where something drawn at (x, z) stands now, for labels and marks on screen
 *   lift.height(x, z); lift.slope(x, z, dx, dz);   // the land itself, for physics
 *
 * How it works: node materials all pass through `NodeMaterial.setupPosition`, shadow maps' too. In a scene with a lift
 * it adds the height after the material's own movement, so instances, skins, wind and particles need nothing of their
 * own. A material opts out with `userData.unlifted` (a sky dome). Motion vectors get last frame's land. Culling reads
 * the same field: `Frustum.intersectsSphere` and `intersectsBox` test where a thing is drawn while its scene renders.
 *
 * Where a road crosses a gorge the land it is carried on and the land below it differ: give the grid `ground` as well.
 * Everything stands on `heights`; the ground, and any material with `userData.onGround` (the river), lies on `ground`.
 *
 * Its limits: big flat triangles only follow the land at their corners (cut the ground up: `liftedGroundGeometry`), a
 * box on a slope leans with it (level the land under it), and two roads can't cross one over the other.
 */
import * as THREE from 'three/webgpu';
import { attribute, cameraViewMatrix, float, floor, Fn, min, modelWorldMatrix, modelWorldMatrixInverse, normalize, positionGeometry, positionLocal, positionPrevious, positionWorld, step, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { allAtOnce } from '../core/steps';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Heights in metres on a grid: sample (c, r) stands at (minX + c * cell, minZ + r * cell). */
export interface LiftGrid {
  minX: number;
  minZ: number;
  cell: number;
  cols: number;
  rows: number;
  /** What things stand on. */
  heights: Float32Array;
  /** The bare ground, where it isn't what things stand on (below a bridge). Default: the same. */
  ground?: Float32Array;
}

/** Samples along each side of the blocks whose lowest and highest are kept, for culling. */
const BLOCK = 16;
/** Land that falls away faster than this from a bridge is its edge, m a metre. */
const EDGE = 0.3;
const KEY = 0x1f7;
const _dir = new THREE.Vector3(), _aim = new THREE.Vector3();

interface NodeManagerLike { getCacheKey(scene: THREE.Scene, lights: unknown): number; liftKeys?: true }
interface BuilderLike { scene?: THREE.Scene | null; renderer: { getMRT(): { has(name: string): boolean } | null } }

/** The grid as the shaders read it, and the lowest and highest land of each block. */
interface Encoded { texture: THREE.DataTexture; low: Float32Array; high: Float32Array; blockCols: number }

export class WorldLift {
  readonly grid: LiftGrid;
  readonly texture: THREE.DataTexture;
  /** The land's height under the focus: drawn at 0. */
  base = 0;
  private below = false;
  /** They stand on something well over the ground: a bridge, a pier. */
  private onDeck = false;
  /** How much higher everything was drawn on the last frame, m: the land under the focus has risen by it. */
  get risen(): number { return this.base - this.uBefore.value; }
  private readonly uBase = uniform(0);
  private readonly uBefore = uniform(0);
  private readonly uFocus = uniform(new THREE.Vector2());
  /** The grid, for the shaders: its first corner; a cell's side, columns and rows. Uniforms, so that two towns' land is one shader. */
  private readonly uFrom = uniform(new THREE.Vector2());
  private readonly uGrid = uniform(new THREE.Vector3());
  private readonly low: Float32Array;
  private readonly high: Float32Array;
  private readonly blockCols: number;
  private scene: THREE.Scene | null = null;
  private carried: { from: THREE.Vector3; facing: THREE.Quaternion; to: THREE.Vector3 } | null = null;

  constructor(grid: LiftGrid);
  constructor(grid: LiftGrid, encoded?: Encoded) {
    this.grid = grid;
    this.uFrom.value.set(grid.minX, grid.minZ);
    this.uGrid.value.set(grid.cell, grid.cols, grid.rows);
    const { texture, low, high, blockCols } = encoded ?? allAtOnce(WorldLift.encode(grid, Infinity));
    this.texture = texture;
    this.low = low;
    this.high = high;
    this.blockCols = blockCols;
  }

  /** The constructor in steps of about `sliceMs` ms, so that a large grid doesn't hold up a running frame. */
  static *buildSteps(grid: LiftGrid, sliceMs = 4): Generator<string, WorldLift, void> {
    const encoded = yield* WorldLift.encode(grid, sliceMs);
    return new (WorldLift as unknown as new (grid: LiftGrid, encoded: Encoded) => WorldLift)(grid, encoded);
  }

  private static *encode(grid: LiftGrid, sliceMs: number): Generator<string, Encoded, void> {
    if (grid.cols < 2 || grid.rows < 2 || grid.heights.length !== grid.cols * grid.rows || (grid.ground && grid.ground.length !== grid.heights.length)) throw Error('A WorldLift needs cols × rows heights, two of each at least.');
    const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
    let since = now();
    const { cols, rows, heights, ground = heights } = grid;
    // Two halves of each height, whole metres and the rest: a half float alone steps 6 cm at 100 m.
    const data = new Uint16Array(cols * rows * 4);
    const put = (at: number, h: number) => {
      const whole = Math.round(h);
      data[at] = THREE.DataUtils.toHalfFloat(whole);
      data[at + 1] = THREE.DataUtils.toHalfFloat(h - whole);
    };
    for (let i = 0; i < heights.length; i++) {
      put(i * 4, heights[i]);
      put(i * 4 + 2, ground[i]);
      if ((i & 4095) === 4095 && now() - since >= sliceMs) { yield 'hills: lift'; since = now(); }
    }
    const texture = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.name = 'world-lift';
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    const blockCols = Math.ceil((cols - 1) / BLOCK);
    const blockRows = Math.ceil((rows - 1) / BLOCK);
    const low = new Float32Array(blockCols * blockRows).fill(Infinity);
    const high = new Float32Array(blockCols * blockRows).fill(-Infinity);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const h = heights[r * cols + c];
        // A sample on a block's edge belongs to both sides.
        for (const br of r % BLOCK === 0 ? [r / BLOCK - 1, r / BLOCK] : [Math.floor(r / BLOCK)]) {
          for (const bc of c % BLOCK === 0 ? [c / BLOCK - 1, c / BLOCK] : [Math.floor(c / BLOCK)]) {
            if (br < 0 || bc < 0 || br >= blockRows || bc >= blockCols) continue;
            const b = br * blockCols + bc;
            low[b] = Math.min(low[b], h, ground[r * cols + c]);
            high[b] = Math.max(high[b], h, ground[r * cols + c]);
          }
        }
      }
      if ((r & 15) === 15 && now() - since >= sliceMs) { yield 'hills: lift'; since = now(); }
    }
    return { texture, low, high, blockCols };
  }

  /** The land's height at (x, z), m, as the shaders read it: between the samples in straight lines. */
  height(x: number, z: number): number {
    return this.read(this.grid.heights, x, z);
  }

  /** The bare ground's, m: lower than {@link height} below a bridge. */
  ground(x: number, z: number): number {
    return this.read(this.grid.ground ?? this.grid.heights, x, z);
  }

  private read(heights: Float32Array, x: number, z: number): number {
    const { minX, minZ, cell, cols, rows } = this.grid;
    const fx = Math.min(cols - 1, Math.max(0, (x - minX) / cell)), fz = Math.min(rows - 1, Math.max(0, (z - minZ) / cell));
    const c = Math.min(cols - 2, Math.floor(fx)), r = Math.min(rows - 2, Math.floor(fz));
    const tx = fx - c, tz = fz - r, i = r * cols + c;
    const a = heights[i] + (heights[i + 1] - heights[i]) * tx;
    const b = heights[i + cols] + (heights[i + cols + 1] - heights[i + cols]) * tx;
    return a + (b - a) * tz;
  }

  /** Where the land at (x, z) is drawn now, m: 0 under the focus. */
  at(x: number, z: number): number {
    return this.height(x, z) - this.base;
  }

  /** How steeply the land rises at (x, z) going along (dx, dz), metres a metre, over a car's length. */
  slope(x: number, z: number, dx: number, dz: number, span = 2.4): number {
    const l = Math.hypot(dx, dz) || 1, ux = (dx / l) * span * 0.5, uz = (dz / l) * span * 0.5;
    return (this.height(x + ux, z + uz) - this.height(x - ux, z - uz)) / span;
  }

  /**
   * A flat, indexed geometry in world space, its triangles cut until they follow the land to within `off` m: only
   * corners are raised, so a long one would cut through rises and hang over dips. Order, groups and attributes stay.
   */
  drape(geometry: THREE.BufferGeometry, off = 0.03): THREE.BufferGeometry {
    return allAtOnce(this.drapeSteps(geometry, off, Infinity));
  }

  /**
   * Sliced version of {@link drape}, yielding between chunks once `sliceMs` elapses so large coastal/mountain paving
   * meshes build smoothly beside a running frame.
   */
  *drapeSteps(geometry: THREE.BufferGeometry, off = 0.03, sliceMs = 4): Generator<string, THREE.BufferGeometry, void> {
    const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
    let since = now();
    const names = Object.keys(geometry.attributes), sources = names.map((n) => geometry.attributes[n]);
    const data: number[][] = [];
    for (let s = 0; s < sources.length; s++) {
      const a = sources[s], len = a.count * a.itemSize, out = new Array<number>(len);
      for (let i = 0; i < len; i++) {
        out[i] = a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize);
        if ((i & 4095) === 4095 && now() - since >= sliceMs) { yield 'the paving: its mesh'; since = now(); }
      }
      data.push(out);
    }
    const p = data[names.indexOf('position')], size = sources.map((a) => a.itemSize), { cell } = this.grid;
    const key = (a: number, b: number) => Math.min(a, b) * 0x4000000 + Math.max(a, b);
    const across = (a: number, b: number) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 2] - p[b * 3 + 2]);
    // An edge is off by what lies under it alone, so the triangles on both its sides cut it alike and no crack opens.
    const known = new Map<number, boolean>();
    const strays = (a: number, b: number): boolean => {
      const k = key(a, b), was = known.get(k);
      if (was !== undefined) return was;
      const long = across(a, b), n = Math.ceil(long / (cell / 2)), ax = p[a * 3], az = p[a * 3 + 2], dx = p[b * 3] - ax, dz = p[b * 3 + 2] - az;
      const h0 = this.height(ax, az), h1 = this.height(ax + dx, az + dz);
      let yes = false;
      for (let i = 1; i < n && !yes; i++) yes = Math.abs(h0 + ((h1 - h0) * i) / n - this.height(ax + (dx * i) / n, az + (dz * i) / n)) > off;
      known.set(k, yes);
      return yes;
    };
    const middles = new Map<number, number>();
    const middle = (a: number, b: number): number => {
      const k = key(a, b);
      let m = middles.get(k);
      if (m === undefined) {
        middles.set(k, m = p.length / 3);
        data.forEach((d, i) => { for (let j = 0; j < size[i]; j++) d.push((d[a * size[i] + j] + d[b * size[i] + j]) / 2); });
      }
      return m;
    };
    /** The triangle turned so that its longest edge comes first. */
    const turned = (t: number[], i: number): [number, number, number] => {
      const [a, b, c] = [t[i], t[i + 1], t[i + 2]], ab = across(a, b), bc = across(b, c), ca = across(c, a);
      return ab >= bc && ab >= ca ? [a, b, c] : bc >= ca ? [b, c, a] : [c, a, b];
    };
    // In rounds: a triangle with an edge to cut is cut across its longest first, which keeps the pieces well shaped.
    const follow = function* (from: number[]): Generator<string, number[], void> {
      for (let t = from; ;) {
        const cuts = new Set<number>();
        for (let i = 0; i < t.length; i += 3) {
          for (let k = 0; k < 3; k++) { const u = t[i + k], v = t[i + ((k + 1) % 3)]; if (strays(u, v)) cuts.add(key(u, v)); }
          if ((i & 1023) === 0 && i > 0 && now() - since >= sliceMs) { yield 'the paving: its mesh'; since = now(); }
        }
        if (!cuts.size) return t;
        for (let was = -1; was !== cuts.size;) {
          was = cuts.size;
          for (let i = 0; i < t.length; i += 3) {
            const [a, b, c] = turned(t, i);
            if (cuts.has(key(b, c)) || cuts.has(key(c, a))) cuts.add(key(a, b));
            if ((i & 2047) === 0 && i > 0 && now() - since >= sliceMs) { yield 'the paving: its mesh'; since = now(); }
          }
        }
        const next: number[] = [];
        for (let i = 0; i < t.length; i += 3) {
          const [a, b, c] = turned(t, i);
          if (!cuts.has(key(a, b))) { next.push(a, b, c); continue; }
          const m = middle(a, b);
          for (const [u, v, w] of [[b, c, m], [c, a, m]]) {
            if (cuts.has(key(u, v))) { const n = middle(u, v); next.push(u, n, w, n, v, w); } else next.push(u, v, w);
          }
          if ((i & 1023) === 0 && i > 0 && now() - since >= sliceMs) { yield 'the paving: its mesh'; since = now(); }
        }
        t = next;
      }
    };
    const from = Array.from(geometry.index!.array), out: number[] = [];
    const g = new THREE.BufferGeometry();
    if (!geometry.groups.length) for (const i of yield* follow(from)) out.push(i);
    // Group by group, in the order they paint over each other.
    for (const { start, count, materialIndex } of geometry.groups) {
      const part = yield* follow(from.slice(start, start + count));
      g.addGroup(out.length, part.length, materialIndex);
      for (const i of part) out.push(i);
    }
    for (let k = 0; k < names.length; k++) {
      g.setAttribute(names[k], new THREE.BufferAttribute(new Float32Array(data[k]), size[k]));
      if (now() - since >= sliceMs) { yield 'the paving: its mesh'; since = now(); }
    }
    g.setIndex(p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(out, 1) : new THREE.Uint16BufferAttribute(out, 1));
    g.computeBoundingSphere();
    return g;
  }

  /** The lowest and highest land within `reach` m of (x, z), a little wide. */
  range(x: number, z: number, reach: number, out: { low: number; high: number }): { low: number; high: number } {
    const { minX, minZ, cell } = this.grid, side = cell * BLOCK, blockRows = this.low.length / this.blockCols;
    if (reach < cell) {
      const h = this.height(x, z);
      // Taken as no steeper than this within a cell.
      const slack = 1.5 * reach;
      out.low = h - slack;
      out.high = h + slack;
      return out;
    }
    const clampTo = (v: number, most: number) => Math.min(most, Math.max(0, Math.floor(v)));
    const c0 = clampTo((x - reach - minX) / side, this.blockCols - 1), c1 = clampTo((x + reach - minX) / side, this.blockCols - 1);
    const r0 = clampTo((z - reach - minZ) / side, blockRows - 1), r1 = clampTo((z + reach - minZ) / side, blockRows - 1);
    let low = Infinity, high = -Infinity;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const b = r * this.blockCols + c;
        if (this.low[b] < low) low = this.low[b];
        if (this.high[b] > high) high = this.high[b];
      }
    }
    out.low = low;
    out.high = high;
    return out;
  }

  /**
   * Draw the land under (x, z) at 0 from now on. Once a frame, before the frame is drawn. `bare`: they are on the ground
   * below whatever stands there (a boat under a bridge), and {@link carry} keeps the camera down there with them.
   */
  focus(x: number, z: number, bare = false): void {
    this.uBefore.value = this.base;
    const ground = this.ground(x, z);
    this.base = bare ? ground : this.height(x, z);
    this.below = bare;
    this.onDeck = !bare && this.base - ground > 0.5;
    this.uBase.value = this.base;
    this.uFocus.value.set(x, z);
  }

  /**
   * Set a camera placed in the flat world on the land: raised by the land under it, and looking at what it looked at,
   * `ahead` m away, where that is drawn. Never closer to the ground than `clear` m. After the game placed it, each time.
   * With somebody on a bridge or a pier it goes down no steeper than a road does, and doesn't drop over the edge.
   */
  carry(camera: THREE.Camera, ahead = 10, clear = 0.5): void {
    const p = camera.position;
    // Nobody placed it again since (a paused game): from where it was placed, or it would climb.
    this.release(camera);
    const carried = (this.carried ??= { from: new THREE.Vector3(), facing: new THREE.Quaternion(), to: new THREE.Vector3() });
    carried.from.copy(p);
    carried.facing.copy(camera.quaternion);
    camera.getWorldDirection(_dir);
    const run = Math.hypot(_dir.x, _dir.z), far = run < 0.05 ? 0 : ahead;
    _aim.copy(p).addScaledVector(_dir, ahead);
    if (far) _aim.y += this.under(_aim.x, _aim.z);
    const land = this.under(p.x, p.z);
    p.y = Math.max(p.y + land, Math.max(land, this.ground(p.x, p.z) - this.base) + clear);
    if (far) camera.lookAt(_aim);
    carried.to.copy(p);
    camera.updateMatrixWorld();
  }

  /**
   * Put the camera back where the game placed it before {@link carry}. Ahead of a camera that goes on from where it was
   * last frame (`GameCameraRig`): it would add the land up again each frame, and end on the road uphill and in the sky
   * downhill.
   */
  release(camera: THREE.Camera): void {
    if (!this.carried || !camera.position.equals(this.carried.to)) return;
    camera.position.copy(this.carried.from);
    camera.quaternion.copy(this.carried.facing);
    camera.updateMatrixWorld();
  }

  /** The land the camera goes by at (x, z), from the one in focus, m. */
  private under(x: number, z: number): number {
    if (this.below) return this.ground(x, z) - this.base;
    const { x: fx, y: fz } = this.uFocus.value;
    return this.onDeck ? Math.max(this.at(x, z), -EDGE * Math.hypot(x - fx, z - fz)) : this.at(x, z);
  }

  // ---- Shaders

  /** The land's own height at a node's x and z, m: what things stand on, or the bare ground. */
  heightNode(xz: N, bare = false): N {
    const grid: N = this.uGrid;
    const at = xz.sub(this.uFrom).div(grid.x).add(0.5).div(grid.yz);
    const h = (texture(this.texture, at) as N).level(0);
    return bare ? h.b.add(h.a) : h.r.add(h.g);
  }

  /** How far a vertex at `xz` is raised now, m. */
  liftNode(xz: N, bare = false): N {
    return this.heightNode(xz, bare).sub(this.uBase);
  }

  /** The way the land faces at `xz`, world space, even across the grid's cells. For the ground and what lies on it. */
  normalNode(xz: N, bare = false): N {
    const d: N = (this.uGrid as N).x.mul(0.75), far = d.mul(2);
    const gx = this.heightNode(xz.add(vec2(d, 0)), bare).sub(this.heightNode(xz.sub(vec2(d, 0)), bare)).div(far);
    const gz = this.heightNode(xz.add(vec2(0, d)), bare).sub(this.heightNode(xz.sub(vec2(0, d)), bare)).div(far);
    return normalize(vec3(gx.negate(), 1, gz.negate()));
  }

  /** Lay a flat material on the land: lit as the land faces. */
  layOn(material: THREE.NodeMaterial): void {
    material.normalNode = normalize((cameraViewMatrix as N).mul(vec4(this.normalNode(positionWorld.xz, !!material.userData.onGround), 0)).xyz);
  }

  /**
   * The land itself: a material for {@link liftedGroundGeometry}, laid on the bare ground. Each ring steps along with
   * the focus by its own cells, so its corners stay put on the land. Wide cells cut across hollows: they take the
   * lowest land about them, or a sunken road would vanish under them in the distance. `under`: how far the ground lies
   * below what is laid on it, m.
   */
  asGround(material: THREE.NodeMaterial, under = 0.05): void {
    const side: N = attribute('aCell', 'float'), cell: N = (this.uGrid as N).x;
    const here = floor((this.uFocus as N).div(side)).mul(side).add(positionGeometry.xz);
    const h = (o: N): N => this.heightNode(here.add(o), true), reach = side.mul(0.3);
    const least = min(min(h(vec2(reach, 0)), h(vec2(reach.negate(), 0))), min(h(vec2(0, reach)), h(vec2(0, reach.negate()))));
    const land = h(vec2(0));
    const sunk = land.sub(min(land, least)).mul(step(cell.mul(1.5), side)).add(float(under).mul(side.div(cell)));
    material.positionNode = vec3(here.x, sunk.negate(), here.y);
    material.userData.onGround = true;
    this.layOn(material);
  }

  /**
   * Raise what the material has placed. Called as each shader is built. `placed`: by its own `positionNode`, which
   * leaves nothing of last frame behind: it counts as where it is now, so only the camera and the land move it.
   * `foot`: the x and z of the spot each thing in it stands on (the material's `userData.standsAt`). It goes up whole,
   * where otherwise each corner goes up by the land under it and a tree on a steep bank would be drawn out down it.
   */
  raise(builder: BuilderLike, bare = false, placed = false, foot: N = null): void {
    const up = (modelWorldMatrixInverse as N).mul(vec4(0, 1, 0, 0)).xyz;
    const spot = foot ?? (modelWorldMatrix as N).mul(vec4(positionLocal, 1)).xz;
    if (builder.renderer.getMRT()?.has('velocity')) {
      if (placed) (positionPrevious as N).assign(positionLocal);
      const before = foot ?? (modelWorldMatrix as N).mul(vec4(positionPrevious, 1)).xz;
      (positionPrevious as N).addAssign(up.mul(this.heightNode(before, bare).sub(this.uBefore)));
    }
    (positionLocal as N).addAssign(up.mul(this.liftNode(spot, bare)));
  }

  // ---- The scene

  /** Everything in `scene` stands on this land from now on. Before its materials are compiled. */
  install(scene: THREE.Scene, renderer: THREE.WebGPURenderer): void {
    patchMaterials();
    patchCulling();
    keyByLift(renderer);
    drawByLift(renderer);
    this.scene = scene;
    scene.userData.worldLift = this;
  }

  /**
   * `scene` is flat, but its shaders are to be the ones of a scene on hills: they read a land that is 0 everywhere, and
   * draw what they drew. A game whose towns are some flat and some hilly then compiles one set of shaders and not two.
   * Nothing else knows of it ({@link liftOf} is null). Before its materials are compiled.
   */
  static level(scene: THREE.Scene): void {
    patchMaterials();
    scene.userData.levelLift = levelLand ??= new WorldLift({ minX: -1, minZ: -1, cell: 2, cols: 2, rows: 2, heights: new Float32Array(4) });
  }

  dispose(): void {
    if (this.scene?.userData.worldLift === this) delete this.scene.userData.worldLift;
    this.scene = null;
    if (drawing === this) drawing = null;
    this.texture.dispose();
  }
}

/** The lift of a scene, if it has one. */
export const liftOf = (scene: THREE.Object3D | null | undefined): WorldLift | null => (scene?.userData.worldLift as WorldLift | undefined) ?? null;

/** The land of every {@link WorldLift.level} scene. */
let levelLand: WorldLift | null = null;

/** The land a scene's shaders read. */
const landOf = (scene: THREE.Object3D | null | undefined): WorldLift | null => liftOf(scene) ?? (scene?.userData.levelLift as WorldLift | undefined) ?? null;

/** Are things in `scene` raised by the shader, if only by 0? What isn't to be says so (`userData.unlifted`). */
export const isLifted = (scene: THREE.Object3D | null | undefined): boolean => landOf(scene) !== null;

/** Where a surface stands in the simulation's flat world: `positionWorld` without the land under it. For shaders that compare heights or read places. */
export const standingPosition: N = /* @__PURE__ */ (Fn as N)((builder: N) => {
  const lift = landOf((builder as BuilderLike).scene);
  if (!lift) return positionWorld;
  const rise: N = varying(lift.liftNode((modelWorldMatrix as N).mul(vec4(positionLocal, 1)).xz), 'vWorldLift');
  return (positionWorld as N).sub(vec3(0, rise, 0));
}, 'vec3').once()();

// --- three's side ----------------------------------------------------------------------------------------------------

/** The lift of the scene being drawn or culled for. */
let drawing: WorldLift | null = null;

/** Cull for `scene` outside a render (a batch chosen by hand before the frame). Returns how to stop. */
export function cullOn(lift: WorldLift | null): () => void {
  const was = drawing;
  drawing = lift;
  return () => { drawing = was; };
}

let materialsPatched = false;
function patchMaterials(): void {
  if (materialsPatched) return;
  materialsPatched = true;
  const node = THREE.NodeMaterial.prototype as unknown as { setupPosition(b: BuilderLike): unknown };
  const { setupPosition } = node;
  node.setupPosition = function (this: THREE.NodeMaterial, builder) {
    const out = setupPosition.call(this, builder);
    const lift = landOf(builder.scene);
    if (lift && !this.userData.unlifted) lift.raise(builder, !!this.userData.onGround, !!this.positionNode, this.userData.standsAt as N);
    return out;
  };
  // Sprites and points place themselves in the view, past `positionLocal`.
  const sprite = THREE.SpriteNodeMaterial.prototype as unknown as { setupPositionView(b: BuilderLike): N };
  const { setupPositionView } = sprite;
  sprite.setupPositionView = function (this: THREE.SpriteNodeMaterial, builder) {
    const out = setupPositionView.call(this, builder);
    const lift = landOf(builder.scene);
    if (!lift || this.userData.unlifted) return out;
    const at = (modelWorldMatrix as N).mul(vec4(vec3((this.positionNode ?? 0) as N), 1)).xz;
    return vec4(out.xyz.add((cameraViewMatrix as N).mul(vec4(0, lift.liftNode(at), 0, 0)).xyz), out.w);
  };
}

let cullingPatched = false;
const span = { low: 0, high: 0 };
function patchCulling(): void {
  if (cullingPatched) return;
  cullingPatched = true;
  const proto = THREE.Frustum.prototype;
  const { intersectsSphere, intersectsBox } = proto;
  proto.intersectsSphere = function (this: THREE.Frustum, sphere) {
    if (!drawing) return intersectsSphere.call(this, sphere);
    const { center: c, radius } = sphere, lift = drawing;
    lift.range(c.x, c.z, radius, span);
    const low = span.low - lift.base, high = span.high - lift.base;
    for (const p of this.planes) {
      const n = p.normal;
      if (n.x * c.x + n.y * c.y + n.z * c.z + p.constant + Math.max(n.y * low, n.y * high) < -radius) return false;
    }
    return true;
  };
  proto.intersectsBox = function (this: THREE.Frustum, box) {
    if (!drawing) return intersectsBox.call(this, box);
    const lift = drawing, { min, max } = box;
    lift.range((min.x + max.x) / 2, (min.z + max.z) / 2, Math.max(max.x - min.x, max.z - min.z) / 2, span);
    const y0 = min.y + span.low - lift.base, y1 = max.y + span.high - lift.base;
    for (const p of this.planes) {
      const n = p.normal;
      if (n.x * (n.x > 0 ? max.x : min.x) + n.y * (n.y > 0 ? y1 : y0) + n.z * (n.z > 0 ? max.z : min.z) + p.constant < 0) return false;
    }
    return true;
  };
}

/** Two scenes may draw the same material, one on hills and one flat: three keeps shaders by this key. */
function keyByLift(renderer: THREE.WebGPURenderer): void {
  const nodes = (renderer as unknown as { _nodes?: NodeManagerLike })._nodes;
  if (!nodes || nodes.liftKeys) return;
  const { getCacheKey } = nodes;
  nodes.getCacheKey = function (scene, lights) {
    const key = getCacheKey.call(this, scene, lights), lift = liftOf(scene);
    return lift ? key ^ (KEY + lift.texture.id * 7919) : key;
  };
  nodes.liftKeys = true;
}

const drawsByLift = new WeakSet<object>();
/**
 * While `renderer` draws or compiles a scene, it culls for that scene's lift, and for none in any other. Draws nest: a
 * full-screen pass within a frame has a quad at (0, 0), which is not under the hill there.
 */
function drawByLift(renderer: THREE.WebGPURenderer): void {
  if (drawsByLift.has(renderer)) return;
  drawsByLift.add(renderer);
  type Draws = (scene: THREE.Object3D, camera: THREE.Camera, ...rest: unknown[]) => unknown;
  const r = renderer as unknown as { _renderScene?: Draws; compileAsync?: Draws; _initialized?: boolean; init(): Promise<unknown> };
  const { _renderScene: draw, compileAsync: compile } = r;
  const under = (lift: WorldLift | null, run: () => unknown): unknown => {
    const stop = cullOn(lift);
    try { return run(); } finally { stop(); }
  };
  if (draw) r._renderScene = function (scene, ...rest) { return under(liftOf(scene), () => draw.call(this, scene, ...rest)); };
  // Culls before its first wait, once the renderer has started.
  if (compile) r.compileAsync = async function (scene, camera, target, ...rest) {
    if (!this._initialized) await this.init();
    return under(liftOf(scene) ?? liftOf(target as THREE.Object3D | null), () => compile.call(this, scene, camera, target, ...rest));
  };
}

// --- Ground ----------------------------------------------------------------------------------------------------------

export interface LiftedGroundOptions {
  /** The finest cells' side, m, and how many of them across the middle square (a multiple of 4). */
  cell?: number;
  across?: number;
  /** Rings round it, each of cells twice as wide. */
  rings?: number;
}

/**
 * Ground for a lifted scene: a square of small cells round the focus, and rings of ever wider ones out to the horizon.
 * For a material given to {@link WorldLift.asGround}, on a mesh that isn't frustum culled.
 */
export function liftedGroundGeometry(o: LiftedGroundOptions = {}): THREE.BufferGeometry {
  const cell = o.cell ?? 4, across = o.across ?? 64, rings = o.rings ?? 5;
  if (across % 4) throw Error('liftedGroundGeometry: `across` must be a multiple of 4.');
  const position: number[] = [], index: number[] = [], sides: number[] = [];
  for (let k = 0; k <= rings; k++) {
    const side = cell * 2 ** k, half = across / 2, start = position.length / 3;
    const ids = new Map<number, number>();
    const vertex = (c: number, r: number): number => {
      const key = (r + half) * (across + 1) + c + half;
      let i = ids.get(key);
      if (i === undefined) {
        i = start + ids.size;
        ids.set(key, i);
        position.push(c * side, 0, r * side);
        sides.push(side);
      }
      return i;
    };
    // The hole is a cell narrower than what fills it: each ring steps by its own cells, so they never quite line up.
    const hole = k === 0 ? 0 : across / 4 - 1;
    for (let r = -half; r < half; r++) {
      for (let c = -half; c < half; c++) {
        if (c >= -hole && c < hole && r >= -hole && r < hole) continue;
        const a = vertex(c, r), b = vertex(c + 1, r), d = vertex(c, r + 1), e = vertex(c + 1, r + 1);
        // Diagonals turn from cell to cell: no grain across the slopes.
        if ((c + r) & 1) index.push(a, d, b, b, d, e);
        else index.push(a, d, e, a, e, b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('aCell', new THREE.Float32BufferAttribute(sides, 1));
  geometry.setIndex(index);
  return geometry;
}
