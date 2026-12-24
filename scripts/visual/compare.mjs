/**
 * How different two pictures look. Two runs of the same scene are never the same to the last bit (a software rasteriser
 * rounds edges differently from one processor to the next, and the approved picture is a compressed one), so counting
 * unequal pixels says nothing. This asks what a person would: is something here that wasn't, or the wrong colour?
 *
 *  1. Both pictures go to Oklab, where equal distances look equally different, and are blurred a little. That removes
 *     grain, dither and compression.
 *  2. Each pixel is compared with the closest of its neighbours in the other picture, so an edge that moved by one
 *     pixel costs nothing. What is left over `NOTICE` is a changed pixel.
 *  3. The picture fails when too much of it changed, or when one block of it changed solidly: a missing lamp is a small
 *     part of the picture, but all of its own block. Grain is spread thin and fills no block.
 */

/** Oklab distance from which a difference counts. About twice the smallest one you see side by side. */
export const NOTICE = 0.045;
/** The side of a block, in pixels. */
export const BLOCK = 12;
/** What passes unless a scene says otherwise: the changed share of the picture, and of its worst block. */
export const LIMITS = { area: 0.012, block: 0.6 };

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** RGBA bytes to three Oklab planes. */
function toOklab({ data, width, height }) {
  const n = width * height;
  const out = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const r = LINEAR[data[i * 4]];
    const g = LINEAR[data[i * 4 + 1]];
    const b = LINEAR[data[i * 4 + 2]];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    out[0][i] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    out[1][i] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    out[2][i] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }
  return out;
}

/** A 1-2-1 blur, across and down, edges repeated. */
function blur(plane, width, height) {
  const across = new Float32Array(plane.length);
  const out = new Float32Array(plane.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const row = y * width;
      across[row + x] = (plane[row + Math.max(0, x - 1)] + 2 * plane[row + x] + plane[row + Math.min(width - 1, x + 1)]) / 4;
    }
  for (let y = 0; y < height; y++) {
    const up = Math.max(0, y - 1) * width;
    const down = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x++) out[y * width + x] = (across[up + x] + 2 * across[y * width + x] + across[down + x]) / 4;
  }
  return out;
}

const prepare = (picture) => toOklab(picture).map((p) => blur(blur(p, picture.width, picture.height), picture.width, picture.height));

/**
 * Compare two pictures of the same size (`{ data, width, height }`, RGBA bytes).
 * `area` is the share of the picture that changed, `block` the share of its most changed block (at `at`), and
 * `difference` a picture of where: grey is the same, the brighter the red the further off.
 */
export function compare(expected, actual, limits = {}) {
  const { width, height } = expected;
  if (actual.width !== width || actual.height !== height)
    throw new Error(`the pictures are ${width}×${height} and ${actual.width}×${actual.height}`);
  const [a, b] = [prepare(expected), prepare(actual)];
  const distance = (p, i, q, j) => Math.hypot(p[0][i] - q[0][j], p[1][i] - q[1][j], p[2][i] - q[2][j]);
  /** How far pixel (x, y) of `p` is from the nearest it could have come from in `q`. */
  const nearest = (p, q, x, y) => {
    let best = Infinity;
    for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++)
      for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) best = Math.min(best, distance(p, y * width + x, q, v * width + u));
    return best;
  };
  const difference = { data: new Uint8ClampedArray(width * height * 4), width, height };
  const columns = Math.ceil(width / BLOCK);
  const blocks = new Float64Array(columns * Math.ceil(height / BLOCK));
  let changed = 0;
  let mean = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // Both ways: something gone from the new picture, and something new in it.
      const d = Math.max(nearest(a, b, x, y), nearest(b, a, x, y));
      mean += d;
      const over = d > NOTICE;
      if (over) {
        changed++;
        blocks[Math.floor(y / BLOCK) * columns + Math.floor(x / BLOCK)]++;
      }
      const grey = 40 + 90 * a[0][i];
      difference.data.set(over ? [Math.min(255, 130 + 700 * d), grey * 0.35, grey * 0.35, 255] : [grey, grey, grey, 255], i * 4);
    }
  let worst = 0;
  for (let i = 1; i < blocks.length; i++) if (blocks[i] > blocks[worst]) worst = i;
  const at = { x: (worst % columns) * BLOCK, y: Math.floor(worst / columns) * BLOCK };
  // Blocks cut off by the edge have fewer pixels to change.
  const size = Math.min(BLOCK, width - at.x) * Math.min(BLOCK, height - at.y);
  const area = changed / (width * height);
  const block = blocks[worst] / size;
  const { area: maxArea, block: maxBlock } = { ...LIMITS, ...limits };
  return { same: area <= maxArea && block <= maxBlock, area, block, at, mean: mean / (width * height), difference };
}

/** The share of the picture that has to stand out from its average for there to be something in it. */
const SOMETHING = 0.02;

/** A picture of nothing: one colour all over, or a black canvas. Never one to approve. */
export function blank(picture) {
  const planes = prepare(picture);
  const n = picture.width * picture.height;
  const mean = planes.map((p) => p.reduce((sum, v) => sum + v, 0) / n);
  let apart = 0;
  for (let i = 0; i < n; i++) if (Math.hypot(...planes.map((p, k) => p[i] - mean[k])) > NOTICE) apart++;
  return apart / n < SOMETHING;
}
