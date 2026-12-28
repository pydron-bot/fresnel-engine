/**
 * What the traffic says with its lamps: brakes, indicators, hazards, high beams. Glows on top of the head and tail
 * lamps that `light/trafficLights.ts` draws; three draws in all, however many are lit.
 */
import * as THREE from 'three/webgpu';
import { uniform, uv, vec2 } from 'three/tsl';
import { uExposure } from '../light/units';

function glow(color: THREE.Color, most: number): THREE.InstancedMesh {
  const mat = new THREE.MeshBasicNodeMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });
  const d = uv().sub(vec2(0.5)).length().mul(2).oneMinus().max(0);
  const core = d.mul(d).mul(d);
  mat.colorNode = uniform(color).mul(core).mul(uExposure) as never;
  mat.opacityNode = core as never;
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, most);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

export type LampColor = 'red' | 'amber' | 'white';

export class SignalLamps {
  readonly group = new THREE.Group();
  private readonly meshes: Record<LampColor, THREE.InstancedMesh>;
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  constructor(most: number) {
    this.group.name = 'night-drive-signal-lamps';
    this.meshes = {
      red: glow(new THREE.Color(420, 12, 6), most * 3),
      amber: glow(new THREE.Color(330, 130, 8), most * 2),
      white: glow(new THREE.Color(620, 640, 680), most * 2),
    };
    this.group.add(this.meshes.red, this.meshes.amber, this.meshes.white);
  }

  begin(facing: THREE.Quaternion): void {
    this.turn.copy(facing);
    for (const k of ['red', 'amber', 'white'] as const) this.meshes[k].count = 0;
  }

  add(color: LampColor, x: number, y: number, z: number, size: number): void {
    const mesh = this.meshes[color];
    if (mesh.count >= mesh.instanceMatrix.count) return;
    this.m.compose(this.at.set(x, y, z), this.turn, this.size.set(size, size, 1));
    mesh.setMatrixAt(mesh.count++, this.m);
  }

  end(): void {
    for (const k of ['red', 'amber', 'white'] as const) this.meshes[k].instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const k of ['red', 'amber', 'white'] as const) {
      this.meshes[k].geometry.dispose();
      (this.meshes[k].material as THREE.Material).dispose();
      this.meshes[k].dispose();
    }
  }
}
