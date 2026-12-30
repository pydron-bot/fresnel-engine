/** WebGL 2: a vertex array object goes with the last buffer it reads, and not before. */
import { describe, expect, it } from 'vitest';
import { installVertexArrayCleanup } from '../src/webgpu/core/vertexArrays';

/** three's WebGL 2 backend, as far as its vertex arrays go. */
class Backend {
  live = new Set<object>();
  gl = { deleteVertexArray: (vao: object) => void this.live.delete(vao) };
  vaoCache: Record<string, object> = {};
  data = new WeakMap<object, { id?: number; vaoGPU?: object }>();
  ids = 0;
  get(o: object) {
    let d = this.data.get(o);
    if (!d) this.data.set(o, (d = {}));
    return d;
  }
  upload(...attributes: object[]) { for (const a of attributes) this.data.set(a, { id: this.ids++ }); }
  destroyAttribute(a: object) { this.data.delete(a); }
  _getVaoKey(attributes: object[]) { return attributes.map((a) => ':' + this.get(a).id).join(''); }
  _createVao(_attributes: object[]): object {
    const vao = {};
    this.live.add(vao);
    return vao;
  }
  /** As `draw` finds the vertex array of a render object. */
  draw(attributes: object[]) {
    const own = this.get(attributes);
    if (own.vaoGPU) return own.vaoGPU;
    const key = this._getVaoKey(attributes);
    return (this.vaoCache[key] ??= own.vaoGPU = this._createVao(attributes));
  }
}
const start = () => {
  const backend = new Backend();
  installVertexArrayCleanup(backend);
  installVertexArrayCleanup(backend);
  return backend;
};

describe('installVertexArrayCleanup', () => {
  it('keeps nothing of geometries that come and go', () => {
    const backend = start();
    for (let i = 0; i < 20; i++) {
      const position = {}, normal = {};
      backend.upload(position, normal);
      backend.draw([position, normal]);
      backend.draw([position]); // its shadow
      for (const a of [position, normal]) backend.destroyAttribute(a);
    }
    expect(backend.live.size).toBe(0);
    expect(Object.keys(backend.vaoCache)).toEqual([]);
  });

  it('keeps one that still has a living attribute, and lets it go with that', () => {
    const backend = start();
    const shared = {}, own = {};
    backend.upload(shared, own);
    const vao = backend.draw([shared, own]);
    backend.destroyAttribute(shared);
    expect(backend.live.has(vao)).toBe(true);
    backend.destroyAttribute(own);
    expect(backend.live.size).toBe(0);
  });

  it('makes a new one when the same attributes are uploaded again', () => {
    const backend = start();
    const position = {}, drawn = [position];
    backend.upload(position);
    const old = backend.draw(drawn);
    backend.destroyAttribute(position);
    backend.upload(position);
    const next = backend.draw(drawn);
    expect(next).not.toBe(old);
    expect([...backend.live]).toEqual([next]);
  });

  it('leaves a backend without them alone', () => {
    const webgpu = { destroyAttribute() {} };
    const { destroyAttribute } = webgpu;
    installVertexArrayCleanup(webgpu);
    expect(webgpu.destroyAttribute).toBe(destroyAttribute);
  });
});
