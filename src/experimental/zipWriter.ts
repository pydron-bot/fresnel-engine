/** Shared by editable project archives and static games. Fixed timestamps and caller-defined order. */
export const LOCAL = 0x04034b50,
  CENTRAL = 0x02014b50,
  END = 0x06054b50;
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes: Uint8Array) {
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

export async function writeZip(
  files: readonly [path: string, load: () => Promise<ArrayBuffer | string>][],
  compress: boolean,
  onProgress?: (p: {done: number; total: number}) => void
) {
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  const chunks: Blob[] = [];
  let offset = 0,
    count = 0;
  const append = (path: string, raw: Uint8Array<ArrayBuffer>, packed: Uint8Array<ArrayBuffer>) => {
    const data = packed.length < raw.length ? packed : raw;
    const name = encoder.encode(path);
    const checksum = crc32(raw);
    /** What the two headers of a file share: version, flags (UTF-8 name), method, date, checksum, sizes, name length. */
    const shared = (v: DataView, at: number) => {
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, 0x800, true);
      v.setUint16(at + 4, data === raw ? 0 : 8, true);
      v.setUint32(at + 6, 0x00210000, true); // 1 January 1980, so the bytes depend on the project alone.
      v.setUint32(at + 10, checksum, true);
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
  };
  // Compress small documents while the next IndexedDB read is in flight.
  // Always append in path order. Keep large files sequential and never launch
  // hundreds of CompressionStreams at once on a phone.
  const pending: Promise<() => void>[] = [];
  const flush = async () => {
    for (const finish of await Promise.all(pending)) finish();
    pending.length = 0;
  };
  for (const [path, load] of files) {
    const loaded = await load();
    const raw = typeof loaded === 'string' ? encoder.encode(loaded) : new Uint8Array(loaded);
    if (!compress || !raw.length || raw.length > 128 * 1024) {
      if (pending.length) await flush();
      append(path, raw, compress && raw.length ? await deflate(raw) : raw);
    } else {
      pending.push(deflate(raw).then((packed) => () => append(path, raw, packed)));
      if (pending.length === 8) await flush();
    }
  }
  if (pending.length) await flush();
  const size = directory.reduce((n, d) => n + d.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, directory.length, true);
  end.setUint16(10, directory.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...parts, ...directory, end], { type: 'application/zip' });
}
