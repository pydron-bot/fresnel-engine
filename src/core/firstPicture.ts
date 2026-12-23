/**
 * The first picture after a canvas is uncovered (`src/core/firstPicture.ts`).
 *
 * A phone can show the page's HTML and nothing on the GPU canvas under it: iOS Safari keeps presenting an empty
 * surface when the canvas was sized while an opaque menu covered it, until something changes its size (the player
 * turns the phone). No error is raised and every frame reports success. So after the canvas is uncovered this
 *  - changes the drawing buffer's size by two pixels and back over the first frames, which allocates the surface again
 *    as a rotation does (at once with `refresh: 'always'`, or only after a blank reading);
 *  - then reads the canvas back, small, until it holds a picture. Still flat after three readings, it says so once.
 *
 * It never changes the CSS size or the game. Call {@link start} when the canvas is uncovered, {@link beforeFrame} and
 * {@link afterFrame} around each frame's drawing (in the same task: a presented WebGL canvas reads back empty).
 */
export interface FirstPictureOptions {
  /** The canvas drawn to now (it may be replaced: a renderer built again gets a new one). */
  canvas(): HTMLCanvasElement;
  /** `'always'`: allocate the surface again before looking (iOS). `'if-blank'`: only after a blank reading. */
  refresh: 'always' | 'if-blank';
  /** Nothing on the canvas after everything here was tried. */
  onBlank(): void;
  /** Test hook: read the canvas as `w` × `h` RGBA; null when the browser doesn't allow it. */
  read?: (canvas: HTMLCanvasElement, w: number, h: number) => ArrayLike<number> | null;
}

const W = 16;
const H = 12;
/** A picture has this much between its darkest and brightest sample (0–255). A night scene has; a cleared canvas not. */
const CONTRAST = 4;
/** Frames settle this long before the first reading, then between readings, ms. */
const FIRST_LOOK = 700;
const NEXT_LOOK = 850;
const LOOKS = 3;

/** True when RGBA samples hold no picture: transparent, or one colour all over. */
export function looksFlat(rgba: ArrayLike<number>): boolean {
  let opaque = false;
  let range = 0;
  // Each channel by itself: one flat blue differs between channels and still shows nothing.
  for (let c = 0; c < 3; c++) {
    let lo = 255;
    let hi = 0;
    for (let i = c; i < rgba.length; i += 4) {
      const v = rgba[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      if (rgba[i - c + 3] > 0) opaque = true;
    }
    range = Math.max(range, hi - lo);
  }
  return !opaque || range < CONTRAST;
}

export class FirstPicture {
  private phase: 'idle' | 'first' | 'shrink' | 'restore' | 'look' = 'idle';
  private next = 0;
  private misses = 0;
  private refreshed = false;
  private sample: CanvasRenderingContext2D | null = null;

  constructor(private readonly o: FirstPictureOptions) {}

  /** The canvas was just uncovered (or its renderer replaced). */
  start(): void {
    this.misses = 0;
    this.refreshed = false;
    this.phase = 'first';
  }

  stop(): void {
    this.phase = 'idle';
  }

  /** Looking for a picture still. */
  get active(): boolean {
    return this.phase !== 'idle';
  }

  /** Before drawing a frame of `width` × `height`; `resize` sets the drawing buffer's size. */
  beforeFrame(width: number, height: number, resize: (width: number, height: number) => void): void {
    if (this.phase === 'idle' || this.phase === 'look' || document.hidden || width < 4 || height < 4) return;
    if (this.phase === 'first') {
      // The first frame is drawn as it is: on most devices it is the picture.
      if (this.o.refresh === 'always') this.phase = 'shrink';
      else this.look();
    } else if (this.phase === 'shrink') {
      resize(width - 2, height);
      this.refreshed = true;
      this.phase = 'restore';
    } else {
      resize(width, height);
      this.look();
    }
  }

  private look(): void {
    this.phase = 'look';
    this.next = performance.now() + FIRST_LOOK;
  }

  /** After drawing it, in the same task. */
  afterFrame(now: number): void {
    if (this.phase !== 'look' || now < this.next || document.hidden) return;
    let rgba: ArrayLike<number> | null = null;
    try {
      rgba = (this.o.read ?? ((c, w, h) => this.read(c, w, h)))(this.o.canvas(), W, H);
    } catch {
      // Reading back can be turned off (a browser's fingerprinting guard): nothing to judge by.
    }
    if (!rgba || !looksFlat(rgba)) {
      this.phase = 'idle';
      return;
    }
    if (++this.misses < LOOKS) {
      this.next = now + NEXT_LOOK;
      return;
    }
    if (!this.refreshed) {
      this.misses = 0;
      this.phase = 'shrink';
      return;
    }
    this.phase = 'idle';
    this.o.onBlank();
  }

  private read(canvas: HTMLCanvasElement, w: number, h: number): Uint8ClampedArray | null {
    if (!this.sample) {
      const probe = document.createElement('canvas');
      probe.width = w;
      probe.height = h;
      this.sample = probe.getContext('2d', { willReadFrequently: true });
    }
    const ctx = this.sample;
    if (!ctx) return null;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(canvas, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  }
}
