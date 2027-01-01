import * as T from 'three/webgpu';
import { target, type Break } from './replay';

// One reusable batch. Bright, thin segments separate horizontally around a
// shield. Heavy, uneven armour plates fall in two banks beside the target.
export class Fragments {
  readonly geometry = new T.BoxGeometry();
  readonly surface = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
  readonly mesh: T.InstancedMesh;
  readonly piece = new T.Object3D();
  readonly count: number;
  constructor(phone: boolean) {
    this.count = phone ? 18 : 36;
    this.mesh = new T.InstancedMesh(this.geometry, this.surface, this.count);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.visible = false;
  }
  update(age: number, kind: Break, enabled: boolean) {
    const shield = kind === 'shield';
    const u = age / (shield ? 0.65 : 0.82);
    this.mesh.visible = enabled && kind !== 'wall' && u >= 0 && u < 1;
    if (!this.mesh.visible) return;
    this.surface.color.set(shield ? 0x63f8ff : 0xffb160).multiplyScalar(2.6);
    this.surface.opacity = 1 - u * u;
    for (let i = 0; i < this.count; i++) {
      const p = this.piece;
      const a = (i * 2 * Math.PI) / this.count;
      if (shield) {
        const r = 0.72 + 0.74 * (1 - (1 - u) ** 3);
        p.position.set(target.x + 0.36, target.y + r * Math.cos(a), target.z + r * Math.sin(a));
        p.scale.set(0.032, 0.048, ((i % 3 === 0 ? 1.05 : 0.72) * r * 4.8) / this.count);
        p.rotation.set(a, 0, 0);
      } else {
        const side = i % 2 ? 1 : -1,
          k = ((i * 17) % 37) / 37;
        p.position.set(
          target.x + 0.34 + 0.38 * k * u,
          target.y + 0.42 * Math.cos(a) + u * (1.2 + k) - 3.7 * u * u,
          target.z + side * (0.44 + (0.62 + k) * u),
        );
        p.scale.set(0.05, 0.13 + k * 0.15, 0.09 + 0.06 * k);
        p.rotation.set(side * (0.25 + k + 4 * u), k * 3 * u, 1.1 * k);
      }
      p.updateMatrix();
      this.mesh.setMatrixAt(i, p.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.surface.dispose();
  }
}
