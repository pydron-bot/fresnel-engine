/**
 * What `curbside-counts.mjs` and `game-counts.mjs` share: names for what is sent to the GPU, and the browser's samples of
 * allocations read as bytes by function. `nameUploads` runs in the page and may use nothing from this file.
 */

/**
 * On average one allocation in this many bytes is looked at. Of each the browser says how many bytes it stands for:
 * its size, times how many like it there are for each one seen. At this rate no other size gives what a boxed number does.
 */
export const SAMPLE = 4032;
const standsFor = (size) => size * Math.floor(1 / (1 - Math.exp(-size / SAMPLE)) + 0.5);
/**
 * A fraction handed from one function to another or kept in a closure is a small object of its own in Chrome's engine
 * (12 bytes), and only there: Safari's keeps it in the value itself. Counted apart, as nothing a phone's Safari collects.
 */
const BOXED = standsFor(12);

/** In the page: name what three sends to the GPU, and count the page's writes that change nothing. */
export function nameUploads() {
  const { pipeline, scene } = window.__countOf?.() ?? window.curbsideDemo, { backend } = pipeline.renderer, B = window.__beach;
  // Nothing of another town in these counts.
  Object.defineProperty(pipeline, 'canFork', { get: () => false });
  const sent = (window.__sent = { by: new Map(), idle: new Map(), now: '' });
  const names = new WeakMap();
  const look = () => {
    const seen = new Set();
    (scene ?? pipeline.scene).traverse((o) => {
      const of = [o.material].flat().map((m) => m?.name).filter(Boolean)[0], who = `${o.name || o.type}${of ? ` (${of})` : ''}`;
      const put = (a, key) => { if (!a) return; const it = a.isInterleavedBufferAttribute ? a.data : a; if (!names.has(it)) names.set(it, `${who} ${key}`); };
      if (o.geometry && !seen.has(o.geometry)) {
        seen.add(o.geometry);
        for (const [k, a] of Object.entries(o.geometry.attributes)) put(a, k);
        put(o.geometry.index, 'index');
      }
      put(o.instanceMatrix, 'instanceMatrix');
      put(o.instanceColor, 'instanceColor');
      for (const k of ['_matricesTexture', '_indirectTexture', '_colorsTexture', 'morphTexture', 'boneTexture']) if (o[k]) names.set(o[k], `${who} ${k}`);
      if (o.skeleton?.boneTexture) names.set(o.skeleton.boneTexture, `${who} bones`);
    });
  };
  look();
  let looked = 0;
  const nameOf = (x) => {
    const it = x.isInterleavedBufferAttribute ? x.data : x;
    if (!names.has(it)) {
      if (looked++ < 200) look();
      if (!names.has(it)) {
        const { image, array } = it, size = image ? `${image.width}x${image.height}${image.depth > 1 ? `x${image.depth}` : ''}` : `${array?.constructor.name ?? ''} ${array?.length ?? ''}`;
        names.set(it, `${it.name || it.constructor.name} ${size}`);
      }
    }
    return names.get(it);
  };
  const wrap = (method, name) => {
    const f = backend[method];
    if (typeof f !== 'function') return;
    backend[method] = function (...a) {
      const was = sent.now;
      sent.now = name(a[0]);
      try { return f.apply(this, a); } finally { sent.now = was; }
    };
  };
  for (const m of ['createIndexAttribute', 'createAttribute', 'createStorageAttribute']) wrap(m, (x) => `NEW ${nameOf(x)}`);
  // (three r186 sends what is marked DynamicDrawUsage again whenever its object is looked at, changed or not.)
  const versions = new WeakMap();
  wrap('updateAttribute', (x) => {
    const it = x.isInterleavedBufferAttribute ? x.data : x, again = versions.get(it) === it.version;
    versions.set(it, it.version);
    return `${again ? 'UNCHANGED ' : ''}${nameOf(x)}`;
  });
  wrap('createTexture', (x) => `NEW picture ${nameOf(x)}`);
  wrap('updateTexture', (x) => `picture ${nameOf(x)}`);
  wrap('updateBinding', (x) => `uniforms: ${x.name}`);
  B.sent = (bytes, kind) => {
    const k = sent.now || `not three's: ${kind}`, e = sent.by.get(k) ?? sent.by.set(k, { bytes: 0, times: 0, most: 0 }).get(k);
    e.bytes += bytes;
    e.times++;
    e.most = Math.max(e.most, bytes);
  };
  // Whatever is changed on the page, by the element (the browser works its styles out again for each frame with one).
  const touched = (sent.touched = new Map());
  new MutationObserver((list) => {
    for (const m of list) {
      const e = m.target.nodeType === 1 ? m.target : m.target.parentElement, near = e?.id ? e : e?.closest('[id]');
      const k = `${near ? `#${near.id}` : ''}${near !== e && e ? ` ${e.localName}.${[...e.classList].join('.')}` : ''} ${m.type === 'attributes' ? m.attributeName : 'text'}`;
      touched.set(k, (touched.get(k) ?? 0) + 1);
    }
  }).observe(document.documentElement, { attributes: true, childList: true, characterData: true, subtree: true });
  const same = (proto, key, now) => {
    const d = Object.getOwnPropertyDescriptor(proto, key);
    if (d?.set) Object.defineProperty(proto, key, { ...d, set(v) { if (now(this, d) === String(v)) sent.idle.set(key, (sent.idle.get(key) ?? 0) + 1); d.set.call(this, v); } });
  };
  same(Node.prototype, 'textContent', (e, d) => d.get.call(e));
  same(HTMLElement.prototype, 'innerText', (e) => e.textContent);
  same(Element.prototype, 'innerHTML', (e, d) => d.get.call(e));
  same(Element.prototype, 'className', (e, d) => d.get.call(e));
  const { setAttribute } = Element.prototype, { setProperty } = CSSStyleDeclaration.prototype;
  Element.prototype.setAttribute = function (k, v) { if (this.getAttribute(k) === String(v)) sent.idle.set(`attribute ${k}`, (sent.idle.get(`attribute ${k}`) ?? 0) + 1); return setAttribute.call(this, k, v); };
  CSSStyleDeclaration.prototype.setProperty = function (k, v, ...r) { if (this.getPropertyValue(k) === String(v)) sent.idle.set(`style ${k}`, (sent.idle.get(`style ${k}`) ?? 0) + 1); return setProperty.call(this, k, v, ...r); };
}

/** Bytes by the function and line that made them, and by every function above it. */
export function readSamples({ head, samples }, frames) {
  const made = new Map();
  let boxed = 0;
  for (const { nodeId, size } of samples) {
    if (size === BOXED) boxed += size;
    else made.set(nodeId, (made.get(nodeId) ?? 0) + size);
  }
  const self = new Map(), total = new Map();
  let all = 0;
  const walk = (node, above) => {
    // What the browser's own functions make (`push`, `sort`, an iterator's `next`) is said with who called them, and what
    // this script's own hooks make is not counted: they have a line, but no script's file.
    const { functionName, lineNumber, url } = node.callFrame, name = functionName || '(anonymous)', own = !/\.m?js$/.test(url) && lineNumber >= 0;
    const at = url || own || !above.length ? `${name}  ${url.split('/').pop()}:${lineNumber + 1}` : `${name} < ${above.at(-1)}`;
    const mine = above.includes(at) ? above : [...above, at], bytes = own ? 0 : made.get(node.id);
    if (bytes) {
      all += bytes;
      self.set(at, (self.get(at) ?? 0) + bytes);
      for (const a of mine) total.set(a, (total.get(a) ?? 0) + bytes);
    }
    for (const c of node.children) walk(c, mine);
  };
  walk(head, []);
  const rows = (m) => [...m].map(([what, b]) => ({ what, bytes: b / frames })).sort((a, b) => b.bytes - a.bytes);
  return { bytes: all / frames, boxed: boxed / frames, self: rows(self), total: rows(total) };
}

export const show = (x) => (x >= 100 ? x.toFixed(0) : x.toFixed(x < 1 ? 3 : 1));
