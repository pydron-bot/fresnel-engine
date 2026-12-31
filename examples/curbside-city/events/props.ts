/**
 * Everything events put in the street, in a handful of instanced draws: a kind costs nothing until one of it is out.
 * All the solid kinds share one material, made ready with the map (`meshes`, for `pipeline.registerPrewarm`), so
 * nothing compiles when an event starts. The two waters (a flood in the road, a waterspout) have their own.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { CASTS, MODEL_CAP, buildModel, type ModelKind } from './models';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { abs, attribute, cameraPosition, cos, dot, float, max, mix, normalize, positionGeometry, positionLocal, positionWorld, sin, smoothstep, uniform, uv, vec3, vec4 } = TSL as N;

/** One thing standing about: move it, turn it, and take it away with `gone`. */
export interface Thing {
  kind: ModelKind;
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number;
  /** Across, up, along. */
  w: number; h: number; l: number;
  color: number;
  gone: boolean;
}
/** Water over the road, or a waterspout, `size` m across. */
export interface Water { kind: 'flood' | 'spout'; x: number; y: number; z: number; size: number; strength: number; gone: boolean }

const FLOODS = 10, SPOUTS = 2;

export class EventProps {
  readonly things: Thing[] = [];
  readonly waters: Water[] = [];
  /** Every mesh, for the prewarm. */
  readonly meshes: THREE.InstancedMesh[] = [];
  private readonly byKind = new Map<ModelKind, THREE.InstancedMesh>();
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly flood: THREE.InstancedMesh;
  private readonly spout: THREE.InstancedMesh;
  /** How tall each column is, m (its sway goes with it). */
  private readonly tall = new THREE.InstancedBufferAttribute(new Float32Array(SPOUTS), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly time = uniform(0);
  private readonly at = new THREE.Object3D();
  private readonly tint = new THREE.Color();

  constructor(private readonly scene: THREE.Scene, models?: ReadonlyMap<ModelKind, THREE.BufferGeometry>) {
    this.material = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.72, metalness: 0.04 });
    this.material.name = 'event-props';
    for (const kind of Object.keys(MODEL_CAP) as ModelKind[]) {
      const m = this.add(new THREE.InstancedMesh(models?.get(kind) ?? buildModel(kind), this.material, MODEL_CAP[kind]), `event-${kind}`);
      m.castShadow = CASTS.has(kind);
      m.receiveShadow = true;
      this.byKind.set(kind, m);
    }
    this.flood = this.add(new THREE.InstancedMesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), this.floodMaterial(), FLOODS), 'event-flood');
    const column = new THREE.CylinderGeometry(1, 0.16, 1, 20, 14, true).translate(0, 0.5, 0);
    column.setAttribute('aTall', this.tall);
    this.spout = this.add(new THREE.InstancedMesh(column, this.spoutMaterial(), SPOUTS), 'event-spout');
    this.flood.renderOrder = this.spout.renderOrder = 2;
  }

  /** The see-through ones: they stay out of the depth pass. */
  get clear(): THREE.Object3D[] {
    return [this.flood, this.spout];
  }

  private add(m: THREE.InstancedMesh, name: string): THREE.InstancedMesh {
    m.name = name;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, this.tint.set(0xffffff));
    m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    m.visible = false;
    this.scene.add(m);
    this.meshes.push(m);
    return m;
  }

  /** Brown water running over the road: thin and ragged at the edge, rippling, bright where it turns to the sky. */
  private floodMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.34, metalness: 0 });
    m.name = 'event-flood';
    const p = positionWorld.xz as N, t = this.time as N;
    const ripple = sin(p.x.mul(2.3).add(t.mul(2.1))).mul(cos(p.y.mul(2.9).sub(t.mul(1.7)))).add(sin(p.x.add(p.y).mul(4.7).add(t.mul(3.3))).mul(0.5));
    const from = uv().sub(0.5).length().mul(2);
    const ragged = from.add(sin(p.x.mul(1.1).add(p.y.mul(0.7))).mul(0.07)).add(sin(p.y.mul(1.9)).mul(0.04));
    const body = float(1).sub(smoothstep(0.62, 0.97, ragged));
    const froth = smoothstep(0.66, 0.9, ragged).mul(smoothstep(0.5, 1.3, ripple.add(0.5)));
    m.colorNode = vec4(mix(vec3(0.05, 0.075, 0.08), vec3(0.34, 0.4, 0.42), max(froth, smoothstep(0.95, 1.4, ripple).mul(0.3))), body.mul(0.62).add(froth.mul(body).mul(0.15)));
    m.normalNode = TSL.transformNormalToView(vec3(ripple.mul(0.05), 1, ripple.mul(-0.04)).normalize()) as N;
    return m;
  }

  /** A column of water and cloud turning on itself: wide at the sky, narrow at the sea. */
  private spoutMaterial(): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    m.name = 'event-spout';
    // How far up it, 0 to 1. `positionLocal` already has the instance's size and place in it, so it bends in metres.
    const t = this.time as N, y = positionGeometry.y as N;
    const lean = y.mul(y).mul(attribute('aTall', 'float')).mul(0.07);
    const sway = vec3(sin(y.mul(5).add(t.mul(0.9))).mul(lean), 0, cos(y.mul(4.1).add(t.mul(0.7))).mul(lean));
    m.positionNode = positionLocal.add(sway);
    // Strands winding up it one way and down it the other, thin at the edges it shows us and lost in spray at its foot.
    // All of it is stretched along the way the water goes: rows across it would read as a net.
    const strand = (n: number, climb: number, speed: number): N => sin(uv().x.mul(n).add(y.mul(climb)).sub(t.mul(speed)).add(sin(uv().x.mul(Math.PI * 2 * 3).add(y.mul(4))).mul(0.12)).mul(Math.PI * 2)).mul(0.5).add(0.5);
    const water = strand(5, 1.6, 1.1).mul(0.5).add(strand(13, 2.4, 1.7).mul(0.32)).add(strand(8, -1.1, 0.8).mul(0.18));
    const toEye = normalize(cameraPosition.xz.sub(positionWorld.xz)), out = normalize(positionGeometry.xz);
    const body = smoothstep(0, 0.65, abs(dot(toEye, out)));
    const foot = smoothstep(0, 0.07, y), top = float(1).sub(smoothstep(0.8, 1, y));
    // A burst pipe is white water; what stands over the sea is as dark as the cloud it hangs from, and darker higher up.
    const storm = smoothstep(12, 30, attribute('aTall', 'float'));
    const deep = mix(vec3(0.33, 0.41, 0.48), vec3(0.07, 0.1, 0.14), storm), light = mix(vec3(0.9, 0.95, 0.98), mix(vec3(0.62, 0.7, 0.76), vec3(0.24, 0.29, 0.35), y), storm);
    const thick = mix(water.mul(0.6).add(0.3), water.mul(0.3).add(0.62), storm);
    m.colorNode = vec4(mix(deep, light, water), thick.mul(body).mul(foot).mul(top));
    return m;
  }

  put(kind: ModelKind, x: number, y: number, z: number, yaw = 0, color = 0xffffff): Thing {
    const t: Thing = { kind, x, y, z, yaw, pitch: 0, roll: 0, w: 1, h: 1, l: 1, color, gone: false };
    this.things.push(t);
    return t;
  }

  water(kind: Water['kind'], x: number, y: number, z: number, size: number): Water {
    const w: Water = { kind, x, y, z, size, strength: 1, gone: false };
    this.waters.push(w);
    return w;
  }

  /** Draw what is there now: once a frame, after everything has moved. */
  flush(time: number): void {
    if (this.things.length === 0 && this.waters.length === 0 && !this.drew) return;
    this.time.value = time % 1000;
    for (const m of this.meshes) m.count = 0;
    let n = 0;
    for (const t of this.things) {
      if (t.gone) continue;
      this.things[n++] = t;
      const m = this.byKind.get(t.kind)!;
      if (m.count >= MODEL_CAP[t.kind]) continue;
      this.at.position.set(t.x, t.y, t.z);
      this.at.rotation.set(t.pitch, t.yaw, t.roll, 'YXZ');
      this.at.scale.set(t.w, t.h, t.l);
      this.at.updateMatrix();
      m.setMatrixAt(m.count, this.at.matrix);
      m.setColorAt(m.count++, this.tint.set(t.color));
    }
    this.things.length = n;
    n = 0;
    for (const w of this.waters) {
      if (w.gone) continue;
      this.waters[n++] = w;
      const m = w.kind === 'flood' ? this.flood : this.spout;
      if (m.count >= m.instanceMatrix.count || w.size <= 0.05) continue;
      this.at.position.set(w.x, w.y, w.z);
      this.at.rotation.set(0, 0, 0);
      this.at.scale.set(w.size, w.kind === 'spout' ? w.strength : 1, w.size);
      this.at.updateMatrix();
      if (m === this.spout) { this.tall.setX(m.count, w.strength); this.tall.needsUpdate = true; }
      m.setMatrixAt(m.count++, this.at.matrix);
    }
    this.waters.length = n;
    this.drew = false;
    for (const m of this.meshes) {
      m.visible = m.count > 0;
      if (!m.visible) continue;
      this.drew = true;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
  }
  private drew = false;

  dispose(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
    (this.flood.material as THREE.Material).dispose();
    (this.spout.material as THREE.Material).dispose();
  }
}
