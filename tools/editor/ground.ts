import * as T from 'three/webgpu';
import { TerrainSystem } from '../../src/world/terrain';
import { flatPatch, groundAt, span, segments, type Landscape } from '../../src/experimental/landscape';
/** Keep the height query and visible geometry on the same patch during live strokes. */
export class Ground {
  readonly terrain: TerrainSystem;
  private base: T.BufferAttribute;
  private patch = flatPatch();
  constructor(scene: T.Scene) {
    this.terrain = new TerrainSystem(scene, {
      size: span,
      segments,
      waterLevel: -4,
      heightAt: (x, z) => groundAt(this.patch, x, z),
    });
    this.base = this.terrain.mesh.geometry.getAttribute('color').clone() as T.BufferAttribute;
  }
  sync(t: Landscape) {
    this.patch = t;
    const g = this.terrain.mesh.geometry,
      pos = g.attributes.position,
      color = g.attributes.color;
    const tint = new T.Color();
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, t.heights[i]);
      if (t.paint[i] === -1) color.setXYZ(i, this.base.getX(i), this.base.getY(i), this.base.getZ(i));
      else {
        tint.setHex(t.paint[i]);
        color.setXYZ(i, tint.r, tint.g, tint.b);
      }
    }
    pos.needsUpdate = color.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  dispose() {
    this.terrain.dispose();
  }
}
