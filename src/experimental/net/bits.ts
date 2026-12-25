/** Numbers packed bit by bit, for messages that go out many times a second. */

const text = /* @__PURE__ */ new TextEncoder(), words = /* @__PURE__ */ new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export class BitWriter {
  private bytes: Uint8Array;
  /** Bits written. */
  length = 0;
  constructor(size = 256) {
    this.bytes = new Uint8Array(size);
  }

  /** The lowest `count` bits (0 … 32) of a whole number from 0. */
  bits(value: number, count: number): void {
    const need = (this.length + count + 7) >> 3;
    if (need > this.bytes.length) {
      const more = new Uint8Array(Math.max(need, this.bytes.length * 2));
      more.set(this.bytes);
      this.bytes = more;
    }
    for (let left = count; left > 0; ) {
      const at = this.length & 7, take = Math.min(8 - at, left), part = Math.floor(value / 2 ** (count - left)) & ((1 << take) - 1);
      this.bytes[this.length >> 3] |= part << at;
      this.length += take;
      left -= take;
    }
  }
  flag(value: boolean): void {
    this.bits(value ? 1 : 0, 1);
  }
  /** Any whole number from 0 to 2^32 − 1, shorter the smaller it is. */
  whole(value: number): void {
    let v = value;
    do {
      const low = v % 16;
      v = Math.floor(v / 16);
      this.bits(low, 4);
      this.flag(v > 0);
    } while (v > 0);
  }
  string(value: string): void {
    const b = text.encode(value);
    this.whole(b.length);
    for (const x of b) this.bits(x, 8);
  }
  /** What another writer holds, bit after bit. */
  append(other: BitWriter): void {
    for (let i = 0; i < other.length; i += 8) this.bits(other.bytes[i >> 3], Math.min(8, other.length - i));
  }
  done(): Uint8Array {
    return this.bytes.slice(0, (this.length + 7) >> 3);
  }
}

/** Reads what a {@link BitWriter} wrote. Throws at the end of the message: nothing from outside is believed. */
export class BitReader {
  private at = 0;
  constructor(private readonly bytes: Uint8Array) {}

  bits(count: number): number {
    if (this.at + count > this.bytes.length * 8) throw new Error('The message ends too soon.');
    let value = 0;
    for (let got = 0; got < count; ) {
      const off = this.at & 7, take = Math.min(8 - off, count - got);
      value += ((this.bytes[this.at >> 3] >> off) & ((1 << take) - 1)) * 2 ** got;
      this.at += take;
      got += take;
    }
    return value;
  }
  flag(): boolean {
    return this.bits(1) === 1;
  }
  whole(): number {
    let value = 0;
    for (let k = 0; k < 8; k++) {
      value += this.bits(4) * 16 ** k;
      if (!this.flag()) return value;
    }
    throw new Error('A number is too long.');
  }
  string(max: number): string {
    const n = this.whole();
    if (n > max) throw new Error('A text is too long.');
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = this.bits(8);
    return words.decode(b);
  }
}
