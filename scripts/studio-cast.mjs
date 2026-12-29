// Register the two elevations against the UV ruler used by head.ts.
// Columns are crown, forehead, brow, pupil, nose, lip seam, chin and neck.
// Profile x runs from nose to orbit, ear and back of skull.
const ruler = [43, 228, 354, 425, 557, 659, 804, 959];
const studies = {
  brick: {
    rows: [13, 180, 293, 368, 486, 608, 799, 896],
    centre: [384, 386, 390, 396, 399, 398, 395, 388],
    scale: [1.22, 1.22, 1.18, 1.16, 1.38, 1.23, 1.32, 1.2],
    profile: [777, 932, 1284, 1525],
    light: 0.13,
  },
  sage: {
    rows: [5, 165, 282, 356, 516, 621, 760, 929],
    centre: [371, 371, 375, 380, 382, 384, 380, 380],
    scale: [1.08, 1.1, 1.11, 1.1, 1.03, 0.98, 1.05, 1.04],
    profile: [791, 948, 1288, 1519],
    light: 0.39,
  },
  indigo: {
    rows: [8, 178, 304, 373, 510, 615, 755, 917],
    centre: [389, 387, 388, 390, 395, 396, 400, 392],
    scale: [1.13, 1.13, 1.11, 1.06, 1.04, 0.94, 1.13, 1.07],
    profile: [812, 931, 1287, 1500],
    light: 0.29,
  },
};
function read(keys, values, n) {
  let i = 0;
  while (i + 2 < keys.length && n > keys[i + 1]) i++;
  const f = Math.min(1, Math.max(0, (n - keys[i]) / (keys[i + 1] - keys[i])));
  return values[i] + (values[i + 1] - values[i]) * f;
}
export function register(image, name) {
  const { width: w, height: h, data } = image;
  // jpegjs returns a Buffer, whose slice shares the destination.
  const sample = new Uint8Array(data);
  const ref = studies[name];
  if (!ref) throw Error('Unknown cast study');
  for (let y = 0; y < h; y++) {
    const v = read(ruler, ref.rows, y);
    const center = read(ruler, ref.centre, y);
    const scale = read(ruler, ref.scale, y);
    for (let x = 0; x < w; x++) {
      const u =
        x < 743
          ? Math.min(767, Math.max(0, center + (x - 350) * scale))
          : Math.max(768, read([764, 905, 1238, 1450], ref.profile, x));
      const i = 4 * (Math.floor(u) + Math.floor(v) * w);
      for (let c = 0; c < 3; c++) {
        const at = (j) => sample[j + c] + (u % 1) * (sample[j + c + 4] - sample[j + c]);
        data[(x + y * w) * 4 + c] = Math.round(at(i) * (1 - (v % 1)) + at(i + w * 4) * (v % 1));
      }
    }
  }
  return ref.light;
}
