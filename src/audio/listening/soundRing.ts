/**
 * A quiet ring on the screen that shows from where a sound comes, for those who do not hear it (`src/audio/listening/soundRing.ts`). Up is
 * ahead. What matters more is warmer in colour and longer; beside it a word, if the sound has one. One canvas over the page,
 * drawn only while there is something to show.
 */
import type { SoundSign } from './listeningMix';

export interface SoundRingOptions {
  /** Of the shorter side of the screen. Default 0.34. */
  radius?: number;
  /** Words beside the arcs. Default true. */
  words?: boolean;
  /** Most arcs at once. Default 7. */
  most?: number;
}

export class SoundRing {
  readonly canvas: HTMLCanvasElement;
  words: boolean;
  /** Where its middle is, as shares of the screen: beside a panel, say. */
  readonly middle = { x: 0.5, y: 0.5 };
  private readonly radius: number;
  private readonly most: number;
  private empty = true;

  constructor(parent: HTMLElement = document.body, options: SoundRingOptions = {}) {
    this.radius = options.radius ?? 0.34;
    this.words = options.words ?? true;
    this.most = options.most ?? 7;
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4';
    parent.appendChild(this.canvas);
  }

  draw(signs: readonly SoundSign[]): void {
    const { canvas } = this, n = Math.min(this.most, signs.length);
    if (!n && this.empty) return;
    const k = Math.min(2, devicePixelRatio || 1), w = Math.round(innerWidth * k), h = Math.round(innerHeight * k), g = canvas.getContext('2d')!;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } else g.clearRect(0, 0, w, h);
    this.empty = !n;
    const cx = w * this.middle.x, cy = h * this.middle.y, r = Math.min(w, h) * this.radius, size = Math.max(11, Math.min(15, innerWidth / 70)) * k, taken: number[] = [];
    g.lineCap = 'round';
    g.font = `600 ${size}px system-ui, sans-serif`;
    g.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const s = signs[i], a = s.angle - Math.PI / 2, wide = 0.05 + 0.16 * s.matters * (0.4 + 0.6 * s.strength), see = Math.min(1, 0.25 + 0.75 * s.strength) * (0.45 + 0.55 * s.matters), hot = Math.min(1, Math.max(0, (s.matters - 0.4) / 0.5));
      const colour = `${255},${Math.round(255 - 80 * hot)},${Math.round(255 - 185 * hot)}`;
      // Dark under light: it is seen before the sky as well.
      for (const [line, col] of [[(5 + 5 * s.strength) * k, `rgba(10,14,20,${0.45 * see})`], [(2 + 3.5 * s.strength) * k, `rgba(${colour},${see})`]] as const) { g.beginPath(); g.lineWidth = line; g.strokeStyle = col; g.arc(cx, cy, r, a - wide, a + wide); g.stroke(); }
      if (!this.words || !s.about) continue;
      const right = Math.cos(a) > -0.05;
      let y = cy + Math.sin(a) * (r + 16 * k);
      // Words don't lie on each other.
      for (let t = 0; t < 6 && taken.some((o) => Math.abs(o - y) < size * 1.15); t++) y += size * 1.15 * (Math.sin(a) < 0 ? -1 : 1);
      taken.push(y);
      g.textAlign = right ? 'left' : 'right';
      const x = cx + Math.cos(a) * (r + 16 * k);
      g.lineWidth = 3 * k;
      g.strokeStyle = `rgba(10,14,20,${0.6 * see})`;
      g.strokeText(s.about, x, y);
      g.fillStyle = `rgba(${colour},${see})`;
      g.fillText(s.about, x, y);
    }
  }

  dispose(): void { this.canvas.remove(); }
}
