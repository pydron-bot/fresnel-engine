import * as T from 'three/webgpu';
import { attribute, sin, uniform, vec3 } from 'three/tsl';
import { fx } from '../webgpu/core/shaderfx';

const plants = new Set([
  'tree_tall',
  'tree_round',
  'palm',
  'flame_tree',
  'planter',
  'potted_plant',
  'hedge',
  'shrub',
  'shrub_flower',
]);

/** Horizontal displacement in metres at peak gust. Keep planters and trunks rigid at ground level. */
export function canopyFlex(kind: string, y: number, height: number) {
  const base = kind === 'planter' ? 0.84 : kind === 'potted_plant' ? 0.58 : height * 0.15;
  const t = Math.min(1, Math.max(0, (y - base) / Math.max(0.01, height - base)));
  return t * t * Math.min(1.2, height * (kind === 'palm' ? 0.16 : 0.108));
}

/** Animate PropInstancer's vegetation in the vertex pass. Call attach before shader prewarm.
 * The prop batch owns its geometry and materials. Non-plant props can share their original paint.
 */
export class CanopyWind {
  private readonly field = uniform(new T.Vector3());
  private readonly materials = new Map<T.MeshStandardNodeMaterial, T.MeshStandardNodeMaterial>();
  private batches = 0;

  attach(group: T.Group) {
    for (const child of group.children) {
      if (!(child instanceof T.InstancedMesh) || !(child.material instanceof T.MeshStandardNodeMaterial)) continue;
      const kind = child.userData.propKind;
      const geo = child.geometry as T.BufferGeometry;
      if (!plants.has(kind) || geo.hasAttribute('canopyFlex')) continue;
      const pos = geo.getAttribute('position');
      geo.computeBoundingBox();
      const height = geo.boundingBox!.max.y;
      const weights = new Float32Array(pos.count);
      for (let i = 0; i < weights.length; i++) weights[i] = canopyFlex(kind, pos.getY(i), height);
      geo.setAttribute('canopyFlex', new T.BufferAttribute(weights, 1));
      let material = this.materials.get(child.material);
      if (!material) {
        const paint: T.MeshStandardNodeMaterial = child.material;
        material = paint.clone();
        // Three applies the instance matrix before positionNode. Wind therefore stays
        // aligned across different planting angles and culling/reordering of instances.
        const field = this.field;
        fx(material).add({
          id: 'canopy-wind',
          slots: {
            position: (p) => {
              const phase = p.x.mul(0.16).add(p.z.mul(0.12)).sub(field.z.mul(2.15));
              const flutter = sin(phase.mul(2.73).add(p.y.mul(2.1))).mul(0.09);
              const bend = sin(phase).mul(0.28).add(0.62).add(flutter).mul(attribute('canopyFlex', 'float'));
              return p.add(vec3(field.x, 0, field.y).mul(bend));
            },
          },
        });
        this.materials.set(paint, material);
      }
      child.material = material;
      this.batches++;
    }
  }

  /** Time in simulation seconds, wind in m/s. The response saturates during violent storms. */
  update(time: number, windX: number, windZ: number) {
    const speed = Math.hypot(windX, windZ);
    const strength = speed > 0 ? Math.tanh(speed / 10) / speed : 0;
    this.field.value.set(windX * strength, windZ * strength, time);
  }

  get stats() {
    const { x, z, y } = this.field.value;
    return { batches: this.batches, x, z: y, time: z };
  }
}
