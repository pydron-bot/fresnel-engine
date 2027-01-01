// Bake a diffuse atlas from a flat-lit, registered portrait study.
// Work in linear light. Estimate illumination from a skin-weighted
// neighbourhood, excluding hair, eyes, lips and backdrop from the fit.
import { jpegjs } from 'playwright-core/lib/utilsBundle';
import { readFileSync, writeFileSync } from 'node:fs';
import { register } from './studio-cast.mjs';
const name = process.argv[2];
const image = jpegjs.decode(
  readFileSync('docs/benchmarks/studio-person/' + (name ? 'cast/' + name : 'roots/study') + '.jpg'),
);
const { width: w, height: h, data } = image;
// The new study matches the existing portrait atlas at the pupils
// (249,425), (452,425), profile nose (764,543) and chin (350,804).
// Extend each UV island beyond the silhouette for the jaw, back of the
// skull and mip filtering. Never use the backdrop or neckline as skin.
if (w !== 1536 || h !== 1024) throw Error('The portrait needs its registered 1536 × 1024 pair.');
const light = name ? register(image, name) : 0.386;
const source = name ? new Uint8Array(data) : data.slice();
function skinPixel(x, y) {
  const i = (x + y * w) * 4;
  if (name) return source[i] > 55 && source[i] > source[i + 1] + 10 && source[i] > source[i + 2] + 15;
  return source[i] > 120 && source[i] - source[i + 1] > 22 && source[i + 1] > source[i + 2] + 6;
}
for (const [left, right, centre] of [
  [0, 743, 350],
  [743, w, 1160],
]) {
  for (let y = 0; y < h; y++) {
    const row = Math.max(40, Math.min(left ? 870 : 925, y));
    let lo = left,
      hi = right - 1;
    while (lo < centre && !skinPixel(lo, row)) lo++;
    while (hi > centre && !skinPixel(hi, row)) hi--;
    lo += 6;
    hi -= 6;
    for (let x = left; x < right; x++) {
      // Background can also show through *inside* a row between ear
      // and temple or between jaw and neck. Leave eyes and lips alone.
      let sample = Math.max(lo, Math.min(hi, x));
      // In a wide jaw the final UV columns can run past the cheek.
      // Mirror nearby skin into the padding instead of pulling a stripe.
      if (name && !left && row > 500 && row < 796) {
        if (x > hi) sample = hi - Math.min(55, x - hi);
        if (x < lo) sample = lo + Math.min(55, lo - x);
      }
      // Continue the visible skin past the profile by reflection. Keep
      // the sample between the back of the ear and the silhouette.
      if (left && hi > 1330 && x > hi) {
        const span = hi - 1324;
        sample = 1324 + Math.abs(((x - hi) % (2 * span)) - span);
      }
      const gap = left ? row > 756 && sample < 1080 : Math.abs(sample - centre) > 196;
      if (gap) {
        while (sample !== centre && !skinPixel(sample, row)) sample += Math.sign(centre - sample);
      }
      const idx = 4 * (row * w + sample);
      data.set(source.subarray(idx, idx + 4), 4 * (y * w + x));
    }
  }
}
// Soften pigment on the scalp under a part, wherever the cut puts it.
// Blend out well above the brow line. Keep the face and its freckles intact.
const padded = data.slice();
for (let y = 0; y < 215; y++) {
  const weight = 0.94 * Math.min(1, (215 - y) / 40);
  for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    for (let channel = 0; channel < 3; channel++) {
      let sum = 0;
      for (let dy = -6; dy <= 6; dy += 2) {
        const row = Math.max(0, y + dy) * w;
        for (let dx = -6; dx <= 6; dx += 2) {
          sum += padded[4 * (row + Math.min(w - 1, Math.max(0, x + dx))) + channel];
        }
      }
      data[i + channel] = Math.round(data[i + channel] * (1 - weight) + (sum / 49) * weight);
    }
  }
}
const stride = w + 1;
const energy = new Float64Array(stride * (h + 1)),
  area = energy.slice();
const linear = (v) => Math.pow(v / 255, 2.2);
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const skin = name ? r > 64 && r > g + 12 && g > b + 3 : r > 120 && r > g + 20 && g > b + 4 && b > 53;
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
      correction += Math.log((light * (weight + 180)) / (sum(energy) + light * 180)) / 3;
    }
    // The front study includes a cool strip of reflected light between
    // ear and cheek. Match its chroma to the adjoining warm midtones,
    // retaining luminance detail and fading out before the lips or eyes.
    if (name === 'brick' && x < 743) {
      const t = Math.hypot((Math.abs(x - 350) - 190) / 94, (y - 564) / 122);
      const blend = 0.88 * Math.max(0, Math.min(1, (1 - t) * 2));
      const luma = 0.3 * data[i] + 0.6 * data[i + 1] + 0.1 * data[i + 2];
      for (const [c, ratio] of [1.36, 0.885, 0.61].entries()) {
        data[i + c] = Math.min(255, Math.round(data[i + c] * (1 - blend) + blend * luma * ratio));
      }
    }
    const gain = Math.exp(Math.min(0.68, Math.max(-0.43, correction)) / 2.2);
    for (let k = i; k < i + 3; k++) data[k] = Math.min(255, Math.round(data[k] * gain));
  }
}
if (name) {
  // Reserve the unused strip under the profile for the neck. The source
  // sits directly beneath the chin. Mirror both seams at the nape.
  for (let y = 800; y < h; y++) {
    for (let x = 760; x < w; x++) {
      const u = (x - 760) / 760;
      const sx = Math.round(350 + 120 * Math.sin(2 * Math.PI * (u - 0.5)));
      const sy = 822 + Math.abs(((y - 800) % 192) - 96);
      const offset = (sy * w + sx) * 4;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dy = -4; dy <= 4; dy += 2)
          for (let dx = -4; dx <= 4; dx += 2) sum += data[offset + c + 4 * (dx + w * dy)];
        data[(y * w + x) * 4 + c] = Math.round(0.2 * data[offset + c] + (0.8 * sum) / 25);
      }
    }
  }
}
writeFileSync('examples/studio-person/' + (name || 'diffuse') + '.jpg', jpegjs.encode(image, 94).data);
