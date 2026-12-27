/** How a hunter hunts: from far up it folds its wings, goes through the thick of the flock and swings up again. */
import * as THREE from 'three/webgpu';
import type { Flock } from 'fresnel-engine/experimental';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export class Hunt {
  private t = -1;
  private side = 1;
  private readonly at = new THREE.Vector3();
  private readonly next = new THREE.Vector3();
  private readonly curve = new THREE.CubicBezierCurve3();

  /** `size`: how far round the flock its way goes, m; `takes`: how long, s; `reach`: how far off they flee, m. */
  constructor(private readonly flock: Flock, private readonly hunter: THREE.Mesh, private readonly size: number, private readonly takes: number, private readonly reach: number, private readonly steep = 1) {
    // Its place is told from the thick of the flock, which only the graphics chip knows.
    const m = hunter.material as THREE.MeshBasicNodeMaterial;
    m.positionNode = flock.beside((m.positionNode as N) ?? (THREE.TSL as N).positionGeometry);
    hunter.frustumCulled = false;
    hunter.visible = false;
  }
  get on(): boolean { return this.t >= 0; }
  start(): void {
    if (this.on) return;
    this.t = 0;
    this.side = -this.side;
    const { size: s, side: d, steep: k } = this, { v0, v1, v2, v3 } = this.curve;
    v0.set(s * 1.7 * d, s * 1.05 * k, -s * 0.25);
    v1.set(s * 0.7 * d, s * 0.42 * k, -s * 0.05);
    v2.set(-s * 0.75 * d, -s * 0.9 * k, s * 0.05);
    v3.set(-s * 2 * d, s * 0.75 * k, s * 0.2);
  }
  stop(): void {
    this.t = -1;
    this.hunter.visible = false;
    this.flock.hunt(null);
  }
  update(dt: number): void {
    if (!this.on) return;
    this.t += dt / this.takes;
    if (this.t >= 1) return this.stop();
    // Ever faster on the way down, slower again as it climbs.
    const k = this.t + Math.sin(this.t * Math.PI * 2 - Math.PI) * 0.09;
    this.curve.getPoint(k, this.at);
    this.curve.getPoint(Math.min(1, k + 0.01), this.next);
    this.hunter.visible = true;
    this.hunter.position.copy(this.at);
    if (k < 0.99) this.hunter.lookAt(this.next);
    this.flock.hunt(this.at, this.reach);
  }
}
