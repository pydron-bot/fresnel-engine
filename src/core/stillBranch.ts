/**
 * Branches of the scene that stand still, left out of the walk three.js makes through every object before each picture
 * (`Object3D.updateMatrixWorld`). `freezeStaticTransforms` saves the sums of a still object; this saves the visit.
 *
 *   const streets = keepStill(city.group, { moves: (o) => o.name.startsWith('door') });
 *   lamp.rotation.z = 1.2;
 *   thisMoved(lamp);        // without it the lamp stays as it was drawn before
 *
 * What moves by itself (cameras, lights, skinned meshes and bones, anything with `userData.dynamic`, and what `moves`
 * names) is walked as before, with all it carries; so is an object added later, until the branch is asked to keep it.
 * Instances of an `InstancedMesh` are no objects: they may move as they like. `visible` works as always.
 * `stray()` finds what was moved without a word, for a test or a look from the console.
 */
import * as THREE from 'three/webgpu';

export interface StillOptions {
  /** True for an object that moves by itself: it and all below it are walked every time. */
  moves?: (o: THREE.Object3D) => boolean;
}

/** The branch each still object is kept in. */
const branchOf = new WeakMap<THREE.Object3D, StillBranch>();

type Kinds = THREE.Object3D & { isCamera?: boolean; isLight?: boolean; isSkinnedMesh?: boolean; isBone?: boolean };
const movesItself = (o: Kinds): boolean => !!(o.isCamera || o.isLight || o.isSkinnedMesh || o.isBone || o.userData.dynamic === true);

export class StillBranch {
  private readonly moving = new Set<THREE.Object3D>();
  private readonly due = new Set<THREE.Object3D>();
  private readonly still = new Set<THREE.Object3D>();
  private readonly walkAll: (force?: boolean) => void;
  /** Where what the branch hangs on was, last time. */
  private readonly under = new THREE.Matrix4();
  private readonly added = (e: { child: THREE.Object3D }): void => void this.moving.add(e.child);
  private readonly removed = (e: { child: THREE.Object3D }): void => {
    this.moving.delete(e.child);
    this.due.delete(e.child);
    if (this.still.has(e.child)) this.forget(e.child);
  };

  constructor(readonly root: THREE.Object3D, private readonly options: StillOptions = {}) {
    if (branchOf.has(root)) throw new Error('keepStill: this branch is kept already');
    root.updateWorldMatrix(true, true);
    if (root.parent) this.under.copy(root.parent.matrixWorld);
    this.keep(root);
    // (The method of its class, or of whoever replaced it on this object before.)
    this.walkAll = root.updateMatrixWorld;
    root.updateMatrixWorld = (force) => this.walk(force);
  }

  /** How many objects are left out of the walk, and how many at its tops are not. */
  get counts(): { still: number; moving: number } {
    return { still: this.still.size, moving: this.moving.size };
  }

  /** `o`, or something it hangs on, was moved, turned or scaled: bring it and all below it up to date before the next picture. */
  moved(o: THREE.Object3D): void {
    this.due.add(o);
  }

  /** Objects that are not where they would be drawn: somebody moved them and didn't say so. */
  stray(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [], local = new THREE.Matrix4(), world = new THREE.Matrix4();
    for (const o of this.still) {
      if (this.due.has(o)) continue;
      if (o.matrixAutoUpdate) local.compose(o.position, o.quaternion, o.scale);
      else local.copy(o.matrix);
      if (o.matrixWorldAutoUpdate) world.multiplyMatrices(o.parent?.matrixWorld ?? world.identity(), local);
      else world.copy(o.matrixWorld);
      if (!near(local, o.matrix) || !near(world, o.matrixWorld)) out.push(o);
    }
    return out;
  }

  /** The branch is walked like any other again. */
  release(): void {
    if (!this.still.size) return;
    this.forget(this.root);
    delete (this.root as { updateMatrixWorld?: unknown }).updateMatrixWorld;
    if (this.root.updateMatrixWorld !== this.walkAll) this.root.updateMatrixWorld = this.walkAll;
  }

  private walk(force?: boolean): void {
    // (`force` says nothing: an object that makes its own matrix, as a scene does, sets it for all below it every time.)
    const under = this.root.parent?.matrixWorld;
    if (this.root.matrixWorldNeedsUpdate || this.due.has(this.root) || (force && under && !under.equals(this.under))) {
      this.due.clear();
      if (under) this.under.copy(under);
      this.walkAll.call(this.root, true);
      return;
    }
    if (this.due.size) {
      for (const o of this.due) o.updateMatrixWorld(true);
      this.due.clear();
    }
    for (const o of this.moving) o.updateMatrixWorld();
  }

  private keep(o: THREE.Object3D): void {
    if (o !== this.root && (movesItself(o) || branchOf.has(o) || this.options.moves?.(o))) {
      this.moving.add(o);
      return;
    }
    this.still.add(o);
    branchOf.set(o, this);
    o.addEventListener('childadded', this.added);
    o.addEventListener('childremoved', this.removed);
    for (const child of o.children) this.keep(child);
  }

  private forget(o: THREE.Object3D): void {
    if (!this.still.delete(o)) return void this.moving.delete(o);
    branchOf.delete(o);
    o.removeEventListener('childadded', this.added);
    o.removeEventListener('childremoved', this.removed);
    for (const child of o.children) this.forget(child);
  }
}

const near = (a: THREE.Matrix4, b: THREE.Matrix4): boolean => a.elements.every((v, i) => Math.abs(v - b.elements[i]) <= 1e-5 * Math.max(1, Math.abs(v)));

/** Leave everything below `root` that stands still out of the walk before each picture: see {@link StillBranch}. */
export function keepStill(root: THREE.Object3D, options?: StillOptions): StillBranch {
  return new StillBranch(root, options);
}

/**
 * Say that `o` was moved, turned or scaled. Needed for an object in a branch under {@link keepStill}, and free of charge
 * for any other, so code that moves a thing now and then can always say it.
 */
export function thisMoved(o: THREE.Object3D): void {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    const branch = branchOf.get(p);
    if (branch) return branch.moved(o);
  }
}
