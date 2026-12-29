// Shared bounded ZIP reader for projects and material sets.
import { LOCAL, CENTRAL, END, crc32 } from './zipWriter';
import { PROJECT_LIMITS, ProjectError } from './projectManifest';
/** Folders and anything unlisted count towards this too. */
const ENTRIES = PROJECT_LIMITS.files * 2;
const bad = (message: string) => new ProjectError(message);

export interface Entry {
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

export async function readDirectory(blob: Blob): Promise<Entry[]> {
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
export async function unpack(blob: Blob, e: Entry, limit: number): Promise<ArrayBuffer> {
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
