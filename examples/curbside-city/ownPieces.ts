/**
 * Street furniture that breaks into its own pieces when a car hits it: benches, café tables and beach loungers. Each is
 * broken while loading, in a few ways that differ in where it was hit, and the way nearest to the car is taken, so that
 * nothing is worked out in play. One draw for all pieces in the street, none while nothing is broken.
 */
import * as THREE from 'three/webgpu';
import type { QualityTier, Steps } from '../../src/index';
import { breakModel, type BrokenModel } from '../../src/experimental/fracture/broken';
import { BrokenPieces } from '../../src/experimental/fracture/brokenPieces';
import { meshArrays } from '../../src/experimental/fracture/meshArrays';
import type { PropInstancer } from '../../src/world/propInstancer';

/** What breaks, and how heavy it is, kg/m³. */
export const BREAKS: Readonly<Record<string, number>> = { bench: 600, cafe_table: 700, beach_lounger: 400 };
/** Where along its length it can be hit: at either end or in the middle, as a part of half of it. */
const PLACES = [-0.8, 0, 0.8];
/** How fast pieces fall, m/s²: as everything else that is knocked over here (`FLY_GRAVITY`). */
const GRAVITY = 22;
/**
 * Things at once, most pieces and triangles of each, seconds they stay, and how far off they are drawn, m. A phone has
 * many places for few pieces: a row of loungers is hit three a second.
 */
export const LIMITS: Readonly<Record<QualityTier, { objects: number; pieces: number; triangles: number; stay: number; far: number }>> = {
  phone: { objects: 5, pieces: 7, triangles: 800, stay: 6, far: 35 },
  low: { objects: 5, pieces: 7, triangles: 800, stay: 6, far: 35 },
  medium: { objects: 4, pieces: 24, triangles: 2000, stay: 12, far: 60 },
  high: { objects: 6, pieces: 36, triangles: 4000, stay: 16, far: 80 },
  ultra: { objects: 8, pieces: 48, triangles: 8000, stay: 20, far: 100 },
};
/** Pieces lie at least so long, s: with no free place before that, the next thing flies off whole. */
const LEAST = 1.5;
/** Further from the viewer than this part of `far` a thing flies off whole: its pieces would soon be out of reach. */
const NEAR = 0.8;
/** So many frames of each kind's fall are done unseen, so that the first crash finds the code warm. */
const TRIAL = 20;

/** One kind, broken once in each of the {@link PLACES}: plain data, the same in every town, so kept for the page. */
interface Broken {
  models: BrokenModel[];
  /** Its box: along which axis it is long, and where its middle is. */
  long: 0 | 2;
  box: THREE.Box3;
}
const known = new Map<string, Broken>();

export class StreetPieces {
  readonly pieces: BrokenPieces;
  private readonly far: number;
  private readonly kinds = new Map<string, Broken>();
  private readonly m = new THREE.Matrix4();
  private readonly back = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private seed = 1;
  /** Things broken this session (tests). */
  total = 0;

  constructor(scene: THREE.Scene, readonly tier: QualityTier, ground: (x: number, z: number) => number, look?: THREE.MeshStandardNodeMaterial) {
    const limits = LIMITS[tier], material = look?.clone() ?? new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    this.far = limits.far;
    // (The colours are the pieces' own.)
    material.vertexColors = false;
    this.pieces = new BrokenPieces({ ...limits, material, ground, gravity: GRAVITY });
    this.pieces.mesh.name = 'curbside-own-pieces';
    // As the furniture itself: it casts none.
    this.pieces.mesh.castShadow = false;
    scene.add(this.pieces.mesh);
  }

  /** Breaks one of each kind the town has, a little at a time. */
  *prepare(props: PropInstancer): Steps<void> {
    const { pieces, triangles } = this.pieces.limits;
    for (const kind of Object.keys(BREAKS)) {
      const geometry = props.modelOf(kind), key = `${kind} ${pieces} ${triangles}`;
      if (!geometry) continue;
      let broken = known.get(key);
      if (!broken) {
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!.clone(), size = box.getSize(new THREE.Vector3()), long = size.x >= size.z ? 0 : 2, mesh = meshArrays(geometry), models: BrokenModel[] = [];
        yield `pieces: ${kind}`;
        for (const [i, place] of PLACES.entries()) {
          const impact = box.getCenter(new THREE.Vector3());
          impact.setComponent(long, impact.getComponent(long) + (place * size.getComponent(long)) / 2);
          models.push(yield* breakModel(mesh, { pieces, triangles, apart: false, seed: i + 1, impact: impact.toArray(), radius: size.getComponent(long) * 0.3, uvScale: 4 / 3 }));
        }
        known.set(key, (broken = { models, long, box }));
      }
      this.kinds.set(kind, broken);
      yield `pieces: ${kind}`;
      this.pieces.add(broken.models[0], this.m.identity(), { velocity: [0, 1, 6] });
      this.pieces.mesh.visible = false;
      for (let i = 1; i <= TRIAL; i++) {
        this.pieces.update(1 / 60);
        if (i % 5 === 0) yield `pieces: ${kind}, tried`;
      }
      this.pieces.clear();
    }
    // (Nothing of the trials is left to send to the GPU piece by piece.)
    for (const a of Object.values(this.pieces.mesh.geometry.attributes)) (a as THREE.BufferAttribute).clearUpdateRanges();
  }

  /**
   * A car at `car` hit the placed prop: true when its pieces fly now, and the prop has to go. False where it has to fly off
   * whole: too far from the `viewer`, or all places taken by things broken a moment ago.
   */
  hit(props: PropInstancer, id: number, kind: string, car: { x: number; z: number; vx: number; vz: number }, viewer?: { x: number; z: number }): boolean {
    const broken = this.kinds.get(kind);
    if (!broken || this.pieces.room < LEAST || !props.placed(id, this.m)) return false;
    if (viewer && Math.hypot(this.m.elements[12] - viewer.x, this.m.elements[14] - viewer.z) > this.far * NEAR) return false;
    const { box, long, models } = broken, at = this.at.set(car.x, 0, car.z).setY(this.m.elements[13]).applyMatrix4(this.back.copy(this.m).invert());
    // The spot of the thing nearest to the car, bumper high.
    box.clampPoint(at.setY(0.45), at);
    const middle = box.getCenter(new THREE.Vector3()).getComponent(long), half = (box.max.getComponent(long) - box.min.getComponent(long)) / 2;
    const along = (at.getComponent(long) - middle) / half, nearest = PLACES.reduce((best, p, i) => (Math.abs(p - along) < Math.abs(PLACES[best] - along) ? i : best), 0);
    const speed = Math.hypot(car.vx, car.vz);
    this.total++;
    return this.pieces.add(models[nearest], this.m, {
      impact: at.applyMatrix4(this.m).toArray(), push: 1.5 + Math.min(4, speed * 0.16), velocity: [car.vx * 0.55, 1.5 + Math.min(4, speed * 0.15), car.vz * 0.55], density: BREAKS[kind], seed: this.seed++,
    }) > 0;
  }

  dispose(): void {
    this.pieces.dispose();
  }
}
