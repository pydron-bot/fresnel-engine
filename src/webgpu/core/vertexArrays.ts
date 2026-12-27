/**
 * WebGL 2: free a vertex array object once the buffers it reads are gone.
 *
 * three r186's WebGL backend makes one for every set of attributes it draws and keeps it for good (`vaoCache`), also
 * after the geometry is disposed. A deleted buffer stays in graphics memory for as long as a vertex array still names
 * it, so nothing a disposed geometry held was ever given back: a page that swaps geometry (an editor that builds its
 * town again on every edit, tiles that come and go) grew until the tab ran out. WebGPU has no such object.
 *
 * Here one goes when the last of its attributes does. Until then it stays, since another object may still be drawn with
 * it. Reaches into three r186's internals; what it doesn't find, it leaves alone. Install once per renderer.
 */
interface VertexArray { key: string; attributes: object[]; left: Set<object> }
interface Backend {
  gl: { deleteVertexArray(vao: object): void };
  vaoCache: Record<string, object>;
  get(o: object): { vaoGPU?: object };
  _getVaoKey(attributes: object[]): string;
  _createVao(attributes: object[]): object;
  destroyAttribute(attribute: object): void;
}

const installed = new WeakSet<object>();

export function installVertexArrayCleanup(backend: unknown): void {
  const be = backend as Backend;
  if (!be?.vaoCache || !be.gl || typeof be._createVao !== 'function' || typeof be._getVaoKey !== 'function' || installed.has(be)) return;
  installed.add(be);
  /** The vertex arrays that read an attribute. */
  const readers = new WeakMap<object, Map<object, VertexArray>>();
  const { _createVao, destroyAttribute } = be;
  be._createVao = function (attributes) {
    const vao = _createVao.call(this, attributes);
    const entry: VertexArray = { key: this._getVaoKey(attributes), attributes, left: new Set(attributes) };
    for (const a of entry.left) {
      let by = readers.get(a);
      if (!by) readers.set(a, (by = new Map()));
      by.set(vao, entry);
    }
    return vao;
  };
  be.destroyAttribute = function (attribute) {
    destroyAttribute.call(this, attribute);
    const by = readers.get(attribute);
    if (!by) return;
    readers.delete(attribute);
    for (const [vao, { key, attributes, left }] of by) {
      left.delete(attribute);
      if (left.size) continue;
      if (this.vaoCache[key] === vao) delete this.vaoCache[key];
      const drawn = this.get(attributes);
      if (drawn.vaoGPU === vao) drawn.vaoGPU = undefined;
      this.gl.deleteVertexArray(vao);
    }
  };
}
