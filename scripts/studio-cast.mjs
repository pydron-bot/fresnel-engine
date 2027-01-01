// Register the two elevations against the UV ruler used by head.ts.
// Columns are crown, forehead, brow, pupil, nose, lip seam, chin and neck.
// Profile x runs from nose to orbit, ear and back of skull.
const ruler = [43, 228, 354, 425, 557, 659, 804, 959];
const studies = {
  sienna: {
    rows: [6, 182, 290, 367, 488, 609, 825, 962],
    centre: [377, 380, 381, 382, 385, 388, 389, 382],
    scale: [1.2, 1.22, 1.2, 1.16, 1.32, 1.23, 1.27, 1.16],
    profile: [792, 932, 1302, 1521],
    light: 0.128,
  },
  petrol: {
    rows: [7, 194, 306, 382, 525, 633, 801, 955],
    centre: [384, 384, 385, 386, 390, 390, 387, 379],
    scale: [1.2, 1.25, 1.15, 1.09, 1.15, 1.09, 1.22, 1.18],
    profile: [805, 924, 1297, 1518],
    light: 0.41,
  },
  cornflower: {
    rows: [4, 172, 293, 364, 523, 615, 769, 948],
    centre: [379, 379, 381, 383, 387, 389, 390, 381],
    scale: [1.14, 1.12, 1.09, 1.06, 1.03, 1.02, 1.13, 1.05],
    profile: [791, 943, 1294, 1514],
    light: 0.287,
  },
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
