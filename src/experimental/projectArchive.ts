/**
 * A whole project as one file: an ordinary ZIP that holds the project's folder, so it can also be opened by hand.
 * Written the same way every time: the same project gives the same bytes. Read with suspicion, before anything is kept.
 */
import { readProjectFiles } from './projectFiles';
import type { ProjectKinds } from './projectKinds';
import { fileNameFor, pathKey, pathProblem, PROJECT_CACHE_FOLDER, PROJECT_FILE, PROJECT_FOLDERS, PROJECT_LIMITS, ProjectError, writeProjectManifest } from './projectManifest';
import type { ProjectContents } from './projectStore';

export const PROJECT_ARCHIVE_EXTENSION = '.fresnel.zip';
/** Which versions of each file came before the one here. Lets a project that travels between devices tell older from newer. */
const HISTORY = `${PROJECT_CACHE_FOLDER}/history.json`;
const LOCAL = 0x04034b50,
  CENTRAL = 0x02014b50,
  END = 0x06054b50;
/** Folders and anything unlisted count towards this too. */
const ENTRIES = PROJECT_LIMITS.files * 2;
const bad = (message: string) => new ProjectError(message);

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  } catch {
    return bytes; // An older browser: stored as it is.
  }
}

export interface ProjectArchiveProgress {
  done: number;
  total: number;
}
export async function writeProjectArchive(contents: ProjectContents, onProgress?: (p: ProjectArchiveProgress) => void): Promise<{ blob: Blob; fileName: string }> {
  const { manifest } = contents;
  const encoder = new TextEncoder();
  const files: [path: string, load: () => Promise<ArrayBuffer | string>][] = [
    ...Object.entries(manifest.documents).map(([id, d]): [string, () => Promise<string>] => [d.path, () => contents.text(id)]),
    ...Object.entries(manifest.assets).map(([id, a]): [string, () => Promise<ArrayBuffer>] => [a.path, () => contents.asset(id)]),
    ...PROJECT_FOLDERS.map((f): [string, () => Promise<string>] => [f + '/', async () => '']),
  ];
  files.sort(([a], [b]) => (a < b ? -1 : 1));
  files.unshift([PROJECT_FILE, async () => writeProjectManifest(manifest)]);
  if (contents.earlier) files.push([HISTORY, async () => JSON.stringify(contents.earlier)]);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  const chunks: Blob[] = [];
  let offset = 0,
    count = 0;
  for (const [path, load] of files) {
    const loaded = await load();
    const raw = typeof loaded === 'string' ? encoder.encode(loaded) : new Uint8Array(loaded);
    const packed = raw.length ? await deflate(raw) : raw;
    const data = packed.length < raw.length ? packed : raw;
    const name = encoder.encode(path);
    /** What the two headers of a file share: version, flags (UTF-8 name), method, date, checksum, sizes, name length. */
    const shared = (v: DataView, at: number) => {
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, 0x800, true);
      v.setUint16(at + 4, data === raw ? 0 : 8, true);
      v.setUint32(at + 6, 0x00210000, true); // 1 January 1980, so the bytes depend on the project alone.
      v.setUint32(at + 10, crc32(raw), true);
      v.setUint32(at + 14, data.length, true);
      v.setUint32(at + 18, raw.length, true);
      v.setUint16(at + 22, name.length, true);
    };
    const head = new Uint8Array(30 + name.length);
    const h = new DataView(head.buffer);
    h.setUint32(0, LOCAL, true);
    shared(h, 4);
    head.set(name, 30);
    const entry = new Uint8Array(46 + name.length);
    const c = new DataView(entry.buffer);
    c.setUint32(0, CENTRAL, true);
    c.setUint16(4, 20, true);
    shared(c, 6);
    c.setUint32(38, path.endsWith('/') ? 16 : 0, true);
    c.setUint32(42, offset, true);
    entry.set(name, 46);
    directory.push(entry);
    parts.push(head, data);
    offset += head.length + data.length;
    // Hand finished files to a Blob, so a large project need not be in memory whole.
    if (data.length > 1 << 20) chunks.push(new Blob(parts.splice(0)));
    onProgress?.({ done: ++count, total: files.length });
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, directory.length, true);
  end.setUint16(10, directory.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return { blob: new Blob([...chunks, ...parts, ...directory, end], { type: 'application/zip' }), fileName: fileNameFor(manifest.name) + PROJECT_ARCHIVE_EXTENSION };
}

interface Entry {
  path: string;
  method: number;
  crc: number;
  packed: number;
  size: number;
  /** Where its data starts. */
  data: number;
}
const view = async (blob: Blob, from: number, to: number) => new DataView(await blob.slice(from, to).arrayBuffer());
const damaged = () => bad('The file is damaged or incomplete. Export or download it again.');

async function readDirectory(blob: Blob): Promise<Entry[]> {
  if (blob.size < 22) throw bad('This is not a project file.');
  const tail = await view(blob, Math.max(0, blob.size - 65_557), blob.size);
  let at = tail.byteLength - 22;
  while (at >= 0 && (tail.getUint32(at, true) !== END || at + 22 + tail.getUint16(at + 20, true) !== tail.byteLength)) at--;
  if (at < 0) {
    const head = await view(blob, 0, 4);
    throw head.getUint32(0, true) === LOCAL ? damaged() : bad('This is not a project file. Choose one that ends in .fresnel.zip.');
  }
  const count = tail.getUint16(at + 10, true),
    size = tail.getUint32(at + 12, true),
    start = tail.getUint32(at + 16, true);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff || count > ENTRIES) throw bad(`The file holds more than a project may: at most ${PROJECT_LIMITS.files} files.`);
  if (start + size > blob.size || size > count * 2048) throw damaged();
  const d = await view(blob, start, start + size);
  const entries: Entry[] = [];
  const offsets: number[] = [];
  for (let i = 0, p = 0; i < count; i++) {
    if (p + 46 > d.byteLength || d.getUint32(p, true) !== CENTRAL) throw damaged();
    const flags = d.getUint16(p + 8, true),
      name = d.getUint16(p + 28, true),
      extra = d.getUint16(p + 30, true),
      comment = d.getUint16(p + 32, true);
    if (p + 46 + name > d.byteLength) throw damaged();
    let path: string;
    try {
      path = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(d.buffer, p + 46, name)).normalize('NFC');
    } catch {
      throw bad('A file name in it is not in Unicode. Export the project from Studio.');
    }
    // Checked for every file, wanted or not: one that reaches outside says enough about the rest.
    const clean = path.replace(/\/$/, '');
    if (/^[/\\]|^[A-Za-z]:|\\|\0/.test(clean) || clean.split('/').includes('..')) throw bad(`The file was refused: “${path.slice(0, 80)}” in it points outside the project.`);
    if ((d.getUint32(p + 38, true) >>> 28) === 0xa) throw bad(`The file was refused: “${path.slice(0, 80)}” in it is a link, not a file.`);
    if (flags & 1) throw bad('The file is protected with a password. Remove that and try again.');
    const method = d.getUint16(p + 10, true);
    if (method !== 0 && method !== 8) throw bad('The file is packed in a way Studio can’t read. Use ordinary ZIP compression.');
    entries.push({ path, method, crc: d.getUint32(p + 16, true), packed: d.getUint32(p + 20, true), size: d.getUint32(p + 24, true), data: 0 });
    offsets.push(d.getUint32(p + 42, true));
    p += 46 + name + extra + comment;
  }
  // A small archive can claim a great deal by letting its files share the same bytes.
  const order = entries.map((_, i) => i).sort((a, b) => offsets[a] - offsets[b]);
  let end = 0;
  for (const i of order) {
    if (offsets[i] < end) throw bad('The file was refused: parts of it overlap.');
    const h = await view(blob, offsets[i], offsets[i] + 30);
    if (h.byteLength < 30 || h.getUint32(0, true) !== LOCAL) throw damaged();
    entries[i].data = offsets[i] + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    end = entries[i].data + entries[i].packed;
    if (end > start) throw damaged();
  }
  return entries;
}
async function unpack(blob: Blob, e: Entry, limit: number): Promise<ArrayBuffer> {
  if (e.size > limit) throw bad(`“${e.path}” unpacks to ${Math.ceil(e.size / (1 << 20))} MB. The most is ${limit >> 20} MB.`);
  const part = blob.slice(e.data, e.data + e.packed);
  let out: Uint8Array<ArrayBuffer>;
  if (e.method === 0) out = new Uint8Array(await part.arrayBuffer());
  else {
    // Stops at the size the file claims, however much more there is.
    out = new Uint8Array(e.size);
    let at = 0;
    const reader = (part.stream() as ReadableStream<Uint8Array<ArrayBuffer>>).pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (at + value.length > e.size) throw bad(`The file was refused: “${e.path}” unpacks to more than it says.`);
        out.set(value, at);
        at += value.length;
      }
    } catch (error) {
      throw error instanceof ProjectError ? error : damaged();
    } finally {
      reader.cancel().catch(() => {});
    }
    if (at !== e.size) throw damaged();
  }
  if (out.length !== e.size || crc32(out) !== e.crc) throw bad(`“${e.path}” is damaged. Export or download the project again.`);
  return out.buffer;
}

/** Read and check a whole project file. Throws a {@link ProjectError} that says what is wrong; nothing is kept then. */
export async function readProjectArchive(blob: Blob, options: { kinds?: ProjectKinds } = {}): Promise<ProjectContents> {
  const all = await readDirectory(blob);
  const hidden = (path: string) => path.split('/').some((s) => s.startsWith('.') || s === '__MACOSX' || /^(thumbs\.db|desktop\.ini)$/i.test(s));
  let files = all.filter((e) => !e.path.endsWith('/') && !hidden(e.path));
  // Packed by hand, a project is often inside one folder.
  let root = '';
  if (!files.some((e) => e.path === PROJECT_FILE)) {
    const inside = files.filter((e) => e.path.endsWith('/' + PROJECT_FILE)).map((e) => e.path.slice(0, -PROJECT_FILE.length));
    if (inside.length !== 1 || !files.every((e) => e.path.startsWith(inside[0]))) {
      if (inside.length > 1) throw bad('There is more than one project in this file. Unpack it and choose one.');
      throw bad(`There is no project in this file: it has no “${PROJECT_FILE}”.`);
    }
    root = inside[0];
    files = files.map((e) => ({ ...e, path: e.path.slice(root.length) }));
  }
  const at = new Map<string, Entry>();
  let total = 0;
  for (const e of files) {
    const problem = pathProblem(e.path);
    if (problem) throw bad(`The file was refused: “${e.path.slice(0, 80)}” in it can’t be used, because ${problem}.`);
    if (at.has(pathKey(e.path))) throw bad(`The file was refused: “${e.path}” is in it twice.`);
    at.set(pathKey(e.path), e);
    total += e.size;
  }
  if (total > PROJECT_LIMITS.totalBytes) throw bad('The project unpacks to more than 1 GB, the most one can be.');
  const contents = await readProjectFiles({ paths: files.map((e) => e.path), bytes: (path, limit) => unpack(blob, at.get(pathKey(path))!, limit) }, { ...options, strict: true });
  const history = all.find((e) => e.path === root + HISTORY);
  if (history) {
    try {
      const earlier = JSON.parse(new TextDecoder().decode(await unpack(blob, history, PROJECT_LIMITS.manifestBytes))) as Record<string, string[]>;
      if (Object.entries(earlier).every(([id, h]) => /^([ad]-[a-z0-9]{16}|project)$/.test(id) && Array.isArray(h) && h.every((x) => /^[0-9a-f]{64}$/.test(x)))) contents.earlier = earlier;
    } catch {
      // Only a help for telling versions apart. The project is whole without it.
    }
  }
  return contents;
}
