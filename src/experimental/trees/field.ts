import type { Camera, Scene, WebGPURenderer } from 'three/webgpu';
import { FoliageField, type FoliageFieldOptions, type FoliagePlant } from '../../webgpu/foliage/foliageField';
import type { DesignedTree } from './grow';
import { grove, treeMaps, type Plant } from './grove';

type Placement = Pick<FoliagePlant, 'x' | 'y' | 'z' | 'turn' | 'scale'> & { kind: DesignedTree };
type MixedField = Omit<FoliageFieldOptions, 'plants'> & { plants: readonly (FoliagePlant | Placement)[] };

/** A FoliageField that also accepts a DesignedTree as a plant kind. Use one object for
 * every copy of a design. Metres, radians about Y, positive uniform scale. Caller owns
 * the trees and wind. Use warm before play, update after advancing wind, dispose at exit.
 * Stock plants keep the field budget and stats. Designed trees have a separate grove
 * and treeStats. Ground cover, wetness and snow remain stock-only. Designed trees cast no shadows, while the
 * stock trees beside them do from the medium budget up. */
export class DesignedFoliageField extends FoliageField {
  readonly designed: ReturnType<typeof grove>;
  private readonly maps: ReturnType<typeof treeMaps>;
  private readonly colour: number;
  private readonly breeze: FoliageFieldOptions['wind'];
  private previousTime = 0;
  private ended = false;
  treeStats = { draws: 0, triangles: 0, counts: [0, 0, 0, 0] };

  constructor(options: MixedField) {
    const plants: FoliagePlant[] = [];
    const groups = new Map<DesignedTree, Plant[]>();
    for (const p of options.plants) {
      if ('seed' in p && typeof p.kind === 'string') {
        plants.push(p);
        continue;
      }
      const { kind, x, y, z, turn, scale } = p;
      if (typeof kind === 'string' || ![x, y, z, turn, scale].every(Number.isFinite) || scale <= 0)
        throw Error('Invalid designed plant.');
      if (!groups.has(kind)) groups.set(kind, []);
      groups.get(kind)!.push({ x, y, z, yaw: turn, scale });
    }
    super({ ...options, plants });
    this.maps = treeMaps(options.budget.relief);
    this.breeze = options.wind;
    this.colour = ['spring', 'summer', 'autumn', 'winter'].indexOf(options.season ?? 'summer');
    this.designed = grove(
      Array.from(groups, ([tree, plants]) => ({ tree, plants })),
      this.maps,
      true,
      options.wind,
    );
    this.group.add(this.designed.group);
  }

  /** With group in scene, bake both sets of pictures. Pass true after restoring a device. */
  async warm(renderer: WebGPURenderer, scene: Scene, camera: Camera, force = false) {
    for (const step of this.prepareSteps(renderer)) {
      if (this.ended) return;
      await step();
    }
    await this.designed.warm(renderer, scene, camera, force);
  }

  /** Pixels as for FoliageField. Wind time in seconds drives the cross-fade. */
  override update(camera: Camera, pixels: number) {
    super.update(camera, pixels);
    const now = Number(this.breeze.uTime.value);
    const dt = Math.max(0, now - this.previousTime);
    this.previousTime = now;
    this.treeStats = this.designed.update(camera, dt, 0, this.colour);
  }

  override dispose() {
    this.ended = true;
    this.designed.dispose();
    this.maps.dispose();
    super.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}
