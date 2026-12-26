import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { sendFilledRows } from '../src/webgpu/core/filledRows';

type Sent = { width?: number; height?: number; image?: { data?: unknown; width: number; height: number } };

function sending(texture: THREE.Texture): Sent[] {
  const sent: Sent[] = [];
  const renderer = { backend: { updateTexture: (_: unknown, o: Sent) => void sent.push(o) } };
  sendFilledRows(renderer as unknown as THREE.WebGPURenderer);
  const { image } = texture as THREE.DataTexture;
  renderer.backend.updateTexture(texture, { width: image.width, height: image.height, image: image as Sent['image'] });
  return sent;
}
const table = (rows?: number) => {
  const t = new THREE.DataTexture(new Float32Array(8 * 32 * 4), 8, 32, THREE.RGBAFormat, THREE.FloatType);
  if (rows !== undefined) t.userData.filledRows = rows;
  return t;
};

describe('a table filled from the top', () => {
  it('sends the rows in use and leaves the picture itself as it is', () => {
    const t = table(3), [o] = sending(t);
    expect([o.width, o.height, o.image?.width, o.image?.height]).toEqual([8, 3, 8, 3]);
    expect(o.image?.data).toBe(t.image.data);
    expect(t.image.height).toBe(32);
  });

  it('sends nothing for no rows, and everything for a picture that says nothing or is full', () => {
    expect(sending(table(0))).toHaveLength(0);
    expect(sending(table())[0].height).toBe(32);
    expect(sending(table(32))[0].height).toBe(32);
  });
});
