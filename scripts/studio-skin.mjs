// Bake a diffuse atlas from a flat-lit, registered portrait study.
// Work in linear light. Estimate illumination from a skin-weighted
// neighbourhood, excluding hair, eyes, lips and backdrop from the fit.
import { jpegjs } from 'playwright-core/lib/utilsBundle';
import { readFileSync, writeFileSync } from 'node:fs';
const image = jpegjs.decode(readFileSync('docs/benchmarks/studio-person/study.jpg'));
const { width: w, height: h, data } = image;
const stride = w + 1;
const energy = new Float64Array(stride * (h + 1)),
  area = energy.slice();
const linear = (v) => Math.pow(v / 255, 2.2);
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const skin = r > 120 && r > g + 20 && g > b + 4 && b > 53;
    const j = (y + 1) * stride + x + 1;
    const lum = 0.22 * linear(r) + 0.69 * linear(g) + 0.09 * linear(b);
    energy[j] = energy[j - stride] + energy[j - 1] - energy[j - stride - 1] + (skin ? lum : 0);
    area[j] = area[j - stride] + area[j - 1] - area[j - stride - 1] + Number(skin);
  }
}
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    let correction = 0;
    for (const size of [19, 37, 66]) {
      const l = Math.max(0, x - size),
        r = Math.min(w, x + size),
        a = Math.max(0, y - size) * stride,
        b = Math.min(h, y + size) * stride;
      const sum = (field) => field[b + r] + field[a + l] - field[b + l] - field[a + r];
      const weight = sum(area);
      correction += Math.log((0.386 * (weight + 180)) / (sum(energy) + 0.386 * 180)) / 3;
    }
    const gain = Math.exp(Math.min(0.68, Math.max(-0.43, correction)) / 2.2);
    for (let k = i; k < i + 3; k++) data[k] = Math.min(255, Math.round(data[k] * gain));
  }
}
writeFileSync('examples/studio-person/diffuse.jpg', jpegjs.encode(image, 94).data);
