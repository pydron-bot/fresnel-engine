/**
 * Fresnel Engine — 1:1 5×7 Pixel Font (`src/world/pixelFont.ts`, ported from Original Curbside `src/render/pixelFont.ts`):
 *
 * Capitals `A–Z`, `&`, and `'` as 5×7 bitmaps (leftmost pixel in bit 4), used for shopfront awning
 * lettering (`CAFE`, `VIDEO`, `RECORDS`, `BAKERY`, …) and road-surface legends (`STOP`, `SLOW`,
 * `BUS`, `ONLY`, `XING`).
 */

/** Rows top to bottom, '#' = ink. */
const GLYPHS: Record<string, readonly string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
};

export const PIXEL_FONT_ORDER: readonly string[] = Object.keys(GLYPHS);
export const PIXEL_FONT_CHARS: ReadonlySet<string> = new Set([...PIXEL_FONT_ORDER, ' ']);

/** A glyph's 7 rows as 5-bit masks, leftmost pixel in bit 4 (1:1 with Original Curbside `glyphRows`). */
export function pixelGlyphRows(ch: string): number[] {
  const rows = GLYPHS[ch.toUpperCase()];
  if (!rows) return [0, 0, 0, 0, 0, 0, 0];
  return rows.map((row) => [...row].reduce((m, c, i) => m | (c === '#' ? 1 << (4 - i) : 0), 0));
}

/** Flat 196-entry font bitmap table (`28 × 7` 5-bit row masks), matching Original Curbside `T_FONT[196]`. */
export const PIXEL_FONT_TABLE: readonly number[] = PIXEL_FONT_ORDER.flatMap(pixelGlyphRows);

/** Draw crisp 5×7 pixel-font text centered at `(cx, cy)` onto a 2D canvas context. */
export function drawPixelFontText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  pixelW: number,
  pixelH: number,
  color: string,
): void {
  const upper = text.toUpperCase();
  if (upper.length === 0) return;
  const totalCols = upper.length * 6 - 1;
  const x0 = cx - (totalCols * pixelW) * 0.5;
  const y0 = cy - (7 * pixelH) * 0.5;
  ctx.fillStyle = color;
  for (let i = 0; i < upper.length; i++) {
    const ch = upper[i];
    if (ch === ' ') continue;
    const rows = pixelGlyphRows(ch);
    const gx = x0 + i * 6 * pixelW;
    for (let r = 0; r < 7; r++) {
      const mask = rows[r];
      if (mask === 0) continue;
      for (let bit = 0; bit < 5; bit++) {
        if ((mask >> (4 - bit)) & 1) {
          ctx.fillRect(
            Math.round(gx + bit * pixelW),
            Math.round(y0 + r * pixelH),
            Math.max(1, Math.ceil(pixelW)),
            Math.max(1, Math.ceil(pixelH)),
          );
        }
      }
    }
  }
}

/**
 * Build a crisp 3D road-surface geometry (`PlaneGeometry` quads merged in local XZ) for a road legend word
 * (`STOP`, `SLOW`, `BUS`, `ONLY`, `XING`) using the exact 5×7 pixel font (`CW = 0.17 m`, `CH = 0.36 m`).
 */
export function buildPixelWordQuads(
  word: string,
  cellW = 0.17,
  cellH = 0.36,
): Array<{ x: number; z: number; w: number; h: number }> {
  const upper = word.toUpperCase();
  const totalCols = upper.length * 6 - 1;
  const x0 = -(totalCols * cellW) * 0.5;
  const z0 = -(7 * cellH) * 0.5;
  const out: Array<{ x: number; z: number; w: number; h: number }> = [];
  for (let i = 0; i < upper.length; i++) {
    const rows = pixelGlyphRows(upper[i]);
    const gx = x0 + i * 6 * cellW;
    for (let r = 0; r < 7; r++) {
      const mask = rows[r];
      if (!mask) continue;
      // Merge contiguous horizontal runs of inked pixels to minimize triangle count!
      let b = 0;
      while (b < 5) {
        if (!((mask >> (4 - b)) & 1)) { b++; continue; }
        let end = b;
        while (end + 1 < 5 && ((mask >> (4 - (end + 1))) & 1)) end++;
        const runCols = end - b + 1;
        out.push({
          x: gx + (b + runCols * 0.5) * cellW,
          z: z0 + (r + 0.5) * cellH,
          w: runCols * cellW,
          h: cellH,
        });
        b = end + 1;
      }
    }
  }
  return out;
}
