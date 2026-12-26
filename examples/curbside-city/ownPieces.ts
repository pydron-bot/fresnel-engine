/**
 * Street furniture that breaks into its own pieces when a car hits it: benches, café tables and beach loungers. Each is
 * broken while loading, in a few ways that differ in where it was hit, and the way nearest to the car is taken, so that
 * nothing is worked out in play. One draw for all pieces in the street, none while nothing is broken.
 */
import * as THREE from 'three/webgpu';
import type { QualityTier, Steps } from '../../src/index';
import { breakModel, type BrokenModel } from '../../src/experimental/fracture/broken';
import { BrokenPieces, brokenPiecesFor } from '../../src/experimental/fracture/brokenPieces';
import { meshArrays } from '../../src/experimental/fracture/meshArrays';
import type { PropInstancer } from '../../src/world/propInstancer';

/** What breaks, and how heavy it is, kg/m³. */
export const BREAKS: Readonly<Record<string, number>> = { bench: 600, cafe_table: 700, beach_lounger: 400 };
/** Where along its length it can be hit: at either end or in the middle, as a part of half of it. */
const PLACES = [-0.8, 0, 0.8];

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
  private readonly count: number;
  private readonly triangles: number;
  private readonly kinds = new Map<string, Broken>();
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private seed = 1;
  /** Things broken this session (tests). */
  total = 0;

  constructor(scene: THREE.Scene, tier: QualityTier, ground: (x: number, z: number) => number, look?: THREE.MeshStandardNodeMaterial) {
    // (A bench is nine boards: its pieces have more triangles than a crate's.)
    const limits = tier === 'phone' || tier === 'low' ? { objects: 2, pieces: 10, triangles: 1300, stay: 6, far: 35 } : brokenPiecesFor(tier);
    this.count = limits.pieces;
    this.triangles = limits.triangles;
    const material = look?.clone() ?? new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    // (The colours are the pieces' own.)
    material.vertexColors = false;
    this.pieces = new BrokenPieces({ ...limits, material, ground });
    this.pieces.mesh.name = 'curbside-own-pieces';
    // As the furniture itself: it casts none.
    this.pieces.mesh.castShadow = false;
    scene.add(this.pieces.mesh);
  }

  /** Breaks one of each kind the town has, a little at a time. */
  *prepare(props: PropInstancer): Steps<void> {
    for (const kind of Object.keys(BREAKS)) {
      const geometry = props.modelOf(kind), key = `${kind} ${this.count}`;
      if (!geometry) continue;
      let broken = known.get(key);
      if (!broken) {
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!.clone(), size = box.getSize(new THREE.Vector3()), long = size.x >= size.z ? 0 : 2, mesh = meshArrays(geometry), models: BrokenModel[] = [];
        yield `pieces: ${kind}`;
        for (const [i, place] of PLACES.entries()) {
          const impact = box.getCenter(new THREE.Vector3());
          impact.setComponent(long, impact.getComponent(long) + (place * size.getComponent(long)) / 2);
          // As many pieces as there are triangles for, so that none is left out.
          for (let pieces = this.count; ; pieces -= 2) {
            const model = yield* breakModel(mesh, { pieces, apart: false, seed: i + 1, impact: impact.toArray(), radius: size.getComponent(long) * 0.3, uvScale: 4 / 3 });
            if (model.inside.length > this.triangles && pieces > 4) continue;
            models.push(model);
            break;
          }
        }
        known.set(key, (broken = { models, long, box }));
      }
      this.kinds.set(kind, broken);
      yield `pieces: ${kind}`;
    }
  }

  /** A car at `car` hit the placed prop: true when its pieces fly now, and the prop has to go. */
  hit(props: PropInstancer, id: number, kind: string, car: { x: number; z: number; vx: number; vz: number }): boolean {
    const broken = this.kinds.get(kind);
    if (!broken || !props.placed(id, this.m)) return false;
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
  private readonly back = new THREE.Matrix4();

  dispose(): void {
    this.pieces.dispose();
  }
}
