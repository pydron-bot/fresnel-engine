// File URLs can load sibling classic scripts, even when file fetches are blocked.
export function script(src: string) {
  return new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => {
      el.remove();
      resolve();
    };
    el.onerror = () => reject(Error('Missing file ' + src));
    document.head.append(el);
  });
}
export function mount(paths: string[]) {
  const root = new URL('../assets/', location.href);
  const table = new Map(paths.map((path, i) => [new URL(path, root).href, i]));
  function find(src: string) {
    const url = new URL(src, location.href);
    url.search = '';
    url.hash = '';
    return table.get(url.href);
  }
  const data: string[] = [];
  Object.assign(window, { studioBytes: data });
  const pending = new Map<number, Promise<string>>();
  function load(i: number) {
    let task = pending.get(i);
    if (!task) {
      task = script('../data/' + i + '.js')
        .then(() => {
          const value = data[i];
          delete data[i];
          return value;
        })
        .finally(() => pending.delete(i));
      pending.set(i, task);
    }
    return task;
  }
  const native = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const i = find(input instanceof Request ? input.url : String(input));
    if (i === undefined) return native(input, init);
    const raw = atob(await load(i));
    const bytes = new Uint8Array(raw.length);
    for (let j = 0; j < bytes.length; j++) bytes[j] = raw.charCodeAt(j);
    const type = paths[i].endsWith('.json')
      ? 'application/json'
      : paths[i].endsWith('.wasm')
        ? 'application/wasm'
        : 'application/octet-stream';
    return new Response(bytes, { headers: { 'Content-Type': type, 'Content-Length': String(bytes.length) } });
  };
  const proto = HTMLImageElement.prototype,
    src = Object.getOwnPropertyDescriptor(proto, 'src')!;
  const requested = new WeakMap<HTMLImageElement, number | undefined>();
  Object.defineProperty(proto, 'src', {
    ...src,
    set(this: HTMLImageElement, path: string) {
      const i = find(path);
      requested.set(this, i);
      if (i === undefined) return src.set!.call(this, path);
      load(i).then(
        (data) => {
          if (requested.get(this) === i)
            src.set!.call(this, 'data:image/' + paths[i].split('.').at(-1) + ';base64,' + data);
        },
        () => this.dispatchEvent(new Event('error')),
      );
    },
  });
}
