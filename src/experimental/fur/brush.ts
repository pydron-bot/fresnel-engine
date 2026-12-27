import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';

/**
 * What a finger left in the fur: for each point of the skin which way it was pushed and how hard, and when. The shader works
 * out how much of that is left from the time alone, so a coat that nobody touches costs no upload and no step.
 */
export class BrushField {
  readonly texture: DataTexture;
  readonly width: number;
  /** Seconds a stroke stays, and seconds it takes to rise. */
  hold = 3.2;
  rise = 2.6;
  /** Bytes sent to the GPU for the last stroke. */
  sent = 0;
  private readonly data: Float32Array;

  constructor(readonly points: number) {
    this.width = Math.max(1, Math.ceil(Math.sqrt(points)));
    const height = Math.max(1, Math.ceil(points / this.width));
    this.data = new Float32Array(this.width * height * 4);
    // Long ago.
    for (let i = 3; i < this.data.length; i += 4) this.data[i] = -1e4;
    this.texture = new DataTexture(this.data, this.width, height, RGBAFormat, FloatType);
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  /** How much of a stroke is left after `age` seconds: 1, then falling to 0. */
  left(age: number): number {
    const t = Math.min(1, Math.max(0, (age - this.hold) / this.rise));
    return 1 - t * t * (3 - 2 * t);
  }

  /** What is left at a point, as x, y, z. */
  read(point: number, now: number, out: [number, number, number]): [number, number, number] {
    const o = point * 4, k = this.left(now - this.data[o + 3]);
    for (let i = 0; i < 3; i++) out[i] = this.data[o + i] * k;
    return out;
  }

  /**
   * Pushes a point along (x, y, z), a unit vector on the skin, with a strength of 0 to 1. What is still there gives way.
   * Call {@link send} after the last point of a stroke.
   */
  push(point: number, x: number, y: number, z: number, strength: number, now: number): void {
    const o = point * 4, k = this.left(now - this.data[o + 3]), keep = k * (1 - strength);
    // A second stroke along the first presses further; one across it turns the hairs.
    const px = this.data[o] * keep + x * strength, py = this.data[o + 1] * keep + y * strength, pz = this.data[o + 2] * keep + z * strength, l = Math.hypot(px, py, pz);
    const s = l > 1 ? 1 / l : 1;
    // Lightly touched fur keeps its own age, or the edge of a stroke would never rise.
    const age = k <= 0.001 ? 0 : (now - this.data[o + 3]) * (1 - strength);
    this.data[o] = px * s;
    this.data[o + 1] = py * s;
    this.data[o + 2] = pz * s;
    this.data[o + 3] = now - age;
  }

  /** All of it stands up again at once. */
  clear(): void {
    this.data.fill(0);
    for (let i = 3; i < this.data.length; i += 4) this.data[i] = -1e4;
    this.send();
  }

  send(): void {
    this.texture.needsUpdate = true;
    this.sent = this.data.byteLength;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
