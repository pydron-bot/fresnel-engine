import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import type { MusicDef } from '../../src/audio/musicTypes';

const WINDMILL = 'examples/public/studio-samples/trail-windmill.glb';
/** A real Blender model, or the same one with its first node called something else. */
export function windmill(name?: string): ArrayBuffer {
  const bytes = new Uint8Array(readFileSync(WINDMILL));
  if (name) {
    const text = Buffer.from(bytes).toString('latin1');
    const m = /"name":"([^"]+)"/.exec(text)!;
    bytes.set(Buffer.from(name.padEnd(m[1].length, '_').slice(0, m[1].length), 'latin1'), m.index + 8);
  }
  return bytes.slice().buffer;
}
export const score = (name: string): MusicDef => ({ ...(JSON.parse(readFileSync('tests/fixtures/formats/music-score-v1.json', 'utf8')) as MusicDef), name });

// ---- archives made by hand, so a test can lie in them -----------------------------------------
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc32 = (b: Uint8Array) => (b.reduce((c, x) => crcTable[(c ^ x) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
interface Lie {
  /** Already packed data, with a size of its own choosing. */
  raw?: Uint8Array;
  size?: number;
  method?: number;
  flags?: number;
  mode?: number;
  offset?: number;
}
export function zip(files: Record<string, string | Uint8Array>, lies: Record<string, Lie> = {}): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [],
    directory: Buffer[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const lie = lies[path] ?? {};
    const plain = Buffer.from(content as string);
    const data = Buffer.from(lie.raw ?? plain);
    const name = Buffer.from(path);
    const shared = Buffer.alloc(24);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(lie.flags ?? 0x800, 2);
    shared.writeUInt16LE(lie.method ?? 0, 4);
    shared.writeUInt32LE(crc32(plain), 10);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(lie.size ?? plain.length, 18);
    shared.writeUInt16LE(name.length, 22);
    const head = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), shared, Buffer.alloc(2), name, data]);
    const tail = Buffer.alloc(16);
    tail.writeUInt32LE(((lie.mode ?? 0o100644) << 16) >>> 0, 8);
    tail.writeUInt32LE(lie.offset ?? offset, 12);
    directory.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 3]), shared, tail, name]));
    parts.push(head);
    offset += head.length;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length, 8);
  end.writeUInt16LE(directory.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...directory, end]));
}
/** The files of a valid archive, without its folders. */
export function unzip(b: Buffer): Record<string, string | Uint8Array> {
  const files: Record<string, string | Uint8Array> = {};
  let p = b.readUInt32LE(b.length - 6);
  for (let n = b.readUInt16LE(b.length - 12); n > 0; n--) {
    const nameLength = b.readUInt16LE(p + 28);
    const path = b.toString('utf8', p + 46, p + 46 + nameLength);
    const at = b.readUInt32LE(p + 42);
    const start = at + 30 + b.readUInt16LE(at + 26);
    const data = b.subarray(start, start + b.readUInt32LE(p + 20));
    const plain = b.readUInt16LE(p + 10) ? inflateRawSync(data) : data;
    if (!path.endsWith('/')) files[path] = path.endsWith('.glb') ? new Uint8Array(plain) : plain.toString();
    p += 46 + nameLength + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return files;
}

// ---- a folder a page may write to -------------------------------------------------------------
type Tree = { [name: string]: Tree | Uint8Array<ArrayBuffer> };
export function fakeFolder(name: string, files: Record<string, string> = {}, ignoreCase = false) {
  const tree: Tree = {};
  const control = {
    /** Writing this file fails, as when a drive is pulled out. */
    failOn: undefined as string | undefined,
    handle: undefined as unknown as FileSystemDirectoryHandle,
    write(path: string, data: string | ArrayBuffer) {
      const parts = path.split('/');
      let at = tree;
      for (const p of parts.slice(0, -1)) at = (at[p] ??= {}) as Tree;
      at[parts.at(-1)!] = new Uint8Array(typeof data === 'string' ? Buffer.from(data) : data);
    },
    remove(path: string) {
      const parts = path.split('/');
      let at = tree;
      for (const p of parts.slice(0, -1)) at = at[p] as Tree;
      delete at[parts.at(-1)!];
    },
    /** Every file under a folder, by path. */
    at: (path: string) => () => {
      const out: Record<string, string> = {};
      const walk = (t: Tree, base: string) => {
        for (const [k, v] of Object.entries(t)) v instanceof Uint8Array ? (out[base + k] = Buffer.from(v).toString(k.endsWith('.glb') ? 'latin1' : 'utf8')) : walk(v, base + k + '/');
      };
      walk(path ? (tree[path] as Tree) : tree, '');
      return out;
    },
  };
  const missing = () => Object.assign(Error('Not found'), { name: 'NotFoundError' });
  const file = (folder: Tree, fileName: string) => ({
    kind: 'file',
    name: fileName,
    getFile: async () => new File([folder[fileName] as Uint8Array<ArrayBuffer>], fileName),
    async createWritable() {
      let next: Uint8Array<ArrayBuffer>;
      return {
        async write(data: string | ArrayBuffer) {
          if (fileName === control.failOn) throw Error('Unplugged');
          next = new Uint8Array(typeof data === 'string' ? Buffer.from(data) : data);
        },
        async close() {
          folder[fileName] = next;
        },
        async abort() {},
      };
    },
  });
  /** The name a child has on the disk, which on a Mac or on Windows may differ in case. */
  const real = (t: Tree, child: string) => (ignoreCase && Object.keys(t).find((k) => k.toLowerCase() === child.toLowerCase())) || child;
  const directory = (t: Tree, dirName: string): unknown => ({
    kind: 'directory',
    name: dirName,
    async getDirectoryHandle(name: string, { create = false } = {}) {
      const child = real(t, name);
      if (!t[child] && create) t[child] = {};
      if (!t[child]) throw missing();
      return directory(t[child] as Tree, child);
    },
    async getFileHandle(name: string, { create = false } = {}) {
      const child = real(t, name);
      if (!t[child] && create) t[child] = new Uint8Array();
      if (!t[child]) throw missing();
      return file(t, child);
    },
    async removeEntry(name: string) {
      const child = real(t, name);
      if (!t[child]) throw missing();
      delete t[child];
    },
    async *values() {
      for (const [k, v] of Object.entries(t)) yield v instanceof Uint8Array ? file(t, k) : directory(v, k);
    },
  });
  control.handle = directory(tree, name) as FileSystemDirectoryHandle;
  for (const [p, text] of Object.entries(files)) control.write(p, text);
  return control;
}
