import { BufferAttribute, BufferGeometry } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export interface Buffers {
  positions: Float32Array<ArrayBuffer>;
  index?: Uint32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>;
}

// All input buffers are private snapshots. The renderer keeps ownership of its live attributes.
self.onmessage = ({ data }: MessageEvent<Buffers>) => {
  const copy = new BufferGeometry();
  copy.setAttribute('position', new BufferAttribute(data.positions, 3));
  if (data.index) copy.setIndex(new BufferAttribute(data.index, 1));
  try {
    const bvh = new MeshBVH(copy, { indirect: true, setBoundingBox: false });
    const result = MeshBVH.serialize(bvh, { cloneBuffers: false });
    result.index = null;
    self.postMessage(result, { transfer: [...result.roots, result.indirectBuffer!.buffer] });
  } catch {
    self.postMessage(null);
  }
};
