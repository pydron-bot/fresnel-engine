import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { attributeUploadSkip, installAttributeUploadSkip } from '../src/webgpu/core/attributeUploads';

function backend() {
  const sent: unknown[] = [];
  const be = { updateAttribute: (a: unknown) => void sent.push(a) };
  installAttributeUploadSkip(be);
  installAttributeUploadSkip(be); // no double wrap
  return { be, sent };
}

describe('installAttributeUploadSkip', () => {
  it('sends a buffer once per version', () => {
    const { be, sent } = backend();
    const a = new THREE.InstancedBufferAttribute(new Float32Array(16), 4);
    be.updateAttribute(a);
    be.updateAttribute(a);
    expect(sent).toHaveLength(1);
    a.needsUpdate = true;
    be.updateAttribute(a);
    be.updateAttribute(a);
    expect(sent).toHaveLength(2);
  });

  it('sends pending update ranges even at the same version', () => {
    const { be, sent } = backend();
    const a = new THREE.BufferAttribute(new Float32Array(16), 4);
    be.updateAttribute(a);
    a.addUpdateRange(0, 4);
    be.updateAttribute(a);
    expect(sent).toHaveLength(2);
  });

  it('treats the attributes of one interleaved buffer as one buffer', () => {
    const { be, sent } = backend();
    const data = new THREE.InstancedInterleavedBuffer(new Float32Array(16), 16);
    const columns = [0, 4, 8, 12].map((o) => new THREE.InterleavedBufferAttribute(data, 4, o));
    for (const c of columns) be.updateAttribute(c);
    expect(sent).toHaveLength(1);
    data.needsUpdate = true;
    for (const c of columns) be.updateAttribute(c);
    expect(sent).toHaveLength(2);
  });

  it('uploads as three does when switched off', () => {
    const { be, sent } = backend();
    const a = new THREE.BufferAttribute(new Float32Array(4), 4);
    attributeUploadSkip.enabled = false;
    try {
      be.updateAttribute(a);
      be.updateAttribute(a);
    } finally {
      attributeUploadSkip.enabled = true;
    }
    expect(sent).toHaveLength(2);
  });
});
