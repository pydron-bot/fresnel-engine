#!/usr/bin/env node
/**
 * Quiet-standing sway reference from the Santos & Duarte (2016) data set, matched to the realism score's quiet
 * probe (`runDmsQuietProbe` in src/physics/dmsRealism.ts): 10 s window after skipping the first 2 s, resultant
 * (ML + AP) RMS about the window mean, and mean path speed.
 *
 *   node scripts/dms-reference/santos-duarte-sway.mjs /path/to/BDS
 *
 * Data (not in the repo, 376 MB): "Human Balance Evaluation Database", PhysioNet, doi 10.13026/C2WW2W (also
 * figshare doi 10.6084/m9.figshare.3394432). Licence: Open Data Commons Attribution License v1.0 (PhysioNet).
 * Unzip BDS.zip so the directory holds BDSinfo.txt and BDS00001.txt … BDS01932.txt (100 Hz force plate, 60 s;
 * columns Time, Fx, Fy, Fz, Mx, My, Mz, COPx, COPy in cm).
 *
 * The force plate gives centre of PRESSURE; the probe measures centre of MASS, which sways less. Three estimates
 * are printed per group (per-subject means of the 3 trials, eyes open, firm surface), in mm and mm/s:
 *   cop    COP, 10 Hz low-passed (an upper bound: COP − COM is larger than the COM sway itself)
 *   winter COM ≈ COP low-passed at 0.4 Hz (Winter 1995)
 *   comp   complementary filter: LP(COP, 0.4 Hz) + HP(double-integrated horizontal force / mass, 0.4 Hz)
 *          (Zatsiorsky & King 1997 / Caron 1997 idea). The reference ranges use this one.
 */
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(process.argv[2] ?? '');
if (!process.argv[2] || !fs.existsSync(path.join(DIR, 'BDSinfo.txt'))) {
  console.error('usage: node scripts/dms-reference/santos-duarte-sway.mjs <dir with BDSinfo.txt and BDS*.txt>');
  process.exit(2);
}
const FS = 100;
const FC = 0.4;

const info = fs.readFileSync(path.join(DIR, 'BDSinfo.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
const head = info[0].split('\t');
const col = (n) => head.indexOf(n);
const meta = {};
for (const line of info.slice(1)) {
  const c = line.split('\t');
  meta[c[0]] = { subject: +c[col('Subject')], vision: c[col('Vision')], surface: c[col('Surface')], age: +c[col('Age')], group: c[col('AgeGroup')], weight: +c[col('Weight')] };
}

/** 2nd-order Butterworth biquad coefficients. */
function butter2(fc, type) {
  const w = Math.tan((Math.PI * fc) / FS);
  const k = Math.SQRT2;
  const n = 1 / (1 + k * w + w * w);
  const a = [1, 2 * (w * w - 1) * n, (1 - k * w + w * w) * n];
  return type === 'low' ? { b: [w * w * n, 2 * w * w * n, w * w * n], a } : { b: [n, -2 * n, n], a };
}
function filt(x, { b, a }) {
  const y = new Float64Array(x.length);
  let x1 = x[0], x2 = x[0], y1 = x[0], y2 = x[0];
  for (let i = 0; i < x.length; i++) {
    y[i] = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y[i];
  }
  return y;
}
const filtfilt = (x, f) => filt(filt(x, f).reverse(), f).reverse(); // zero phase
const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
function cumtrapz(x) {
  const y = new Float64Array(x.length);
  for (let i = 1; i < x.length; i++) y[i] = y[i - 1] + (0.5 * (x[i] + x[i - 1])) / FS;
  return y;
}
function sway(px, py, from, to) {
  const xs = px.slice(from, to), ys = py.slice(from, to);
  const mx = mean(xs), my = mean(ys);
  let ss = 0, pathLen = 0;
  for (let i = 0; i < xs.length; i++) {
    ss += (xs[i] - mx) ** 2 + (ys[i] - my) ** 2;
    if (i) pathLen += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  }
  return { rms: Math.sqrt(ss / xs.length), speed: pathLen / ((xs.length - 1) / FS) };
}

const LP = butter2(FC, 'low'), HP = butter2(FC, 'high'), LP10 = butter2(10, 'low');
const rows = [];
for (const [id, m] of Object.entries(meta)) {
  if (m.vision !== 'Open' || m.surface !== 'Firm') continue;
  const lines = fs.readFileSync(path.join(DIR, `${id}.txt`), 'utf8').split(/\r?\n/).slice(1).filter(Boolean);
  const n = lines.length;
  const fx = new Float64Array(n), fy = new Float64Array(n), copx = new Float64Array(n), copy = new Float64Array(n);
  lines.forEach((l, i) => {
    const c = l.split('\t');
    fx[i] = +c[1]; fy[i] = +c[2]; copx[i] = +c[7] * 10; copy[i] = +c[8] * 10; // COP in mm
  });
  const wx = filtfilt(copx, LP), wy = filtfilt(copy, LP);
  // High-passed double integral of horizontal acceleration (mm/s²). The force-plate axis sign convention is
  // opposite to the COP axes in this data set (the correlation below is negative for every trial), so flip it.
  const acc = (f, cop) => {
    const mf = mean(f);
    const a = Float64Array.from(f, (v) => ((v - mf) / m.weight) * 1000);
    const hp = filtfilt(cumtrapz(filtfilt(cumtrapz(a), HP)), HP);
    const ref = filtfilt(cop, HP);
    let c = 0;
    for (let i = 0; i < hp.length; i++) c += hp[i] * ref[i];
    return c >= 0 ? hp : hp.map((v) => -v);
  };
  const ax = acc(fx, copx), ay = acc(fy, copy);
  const kx = new Float64Array(n), ky = new Float64Array(n);
  for (let i = 0; i < n; i++) { kx[i] = wx[i] + ax[i]; ky[i] = wy[i] + ay[i]; }
  const from = 2 * FS, to = Math.min(n, 12 * FS);
  rows.push({ ...m, cop: sway(filtfilt(copx, LP10), filtfilt(copy, LP10), from, to), winter: sway(wx, wy, from, to), comp: sway(kx, ky, from, to) });
}

const bySub = new Map();
for (const r of rows) (bySub.get(r.subject) ?? bySub.set(r.subject, []).get(r.subject)).push(r);
const q = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};
const fmt = (xs) => ['p10', 'p25', 'med', 'p75', 'p90'].map((l, i) => `${l} ${q(xs, [0.1, 0.25, 0.5, 0.75, 0.9][i]).toFixed(2)}`).join('  ');
console.log(`${rows.length} trials (eyes open, firm surface) from ${bySub.size} subjects; window 2–12 s at ${FS} Hz`);
for (const grp of ['Young', 'Old', 'ALL']) {
  const subs = [...bySub.values()].filter((t) => grp === 'ALL' || t[0].group === grp);
  console.log(`\n== ${grp} (n=${subs.length} subjects, ages ${Math.min(...subs.map((t) => t[0].age)).toFixed(0)}–${Math.max(...subs.map((t) => t[0].age)).toFixed(0)}) ==`);
  for (const key of ['cop', 'winter', 'comp']) {
    for (const [fld, unit] of [['rms', 'RMS mm'], ['speed', 'speed mm/s']]) {
      console.log(` ${key.padEnd(6)} ${unit.padEnd(10)} ${fmt(subs.map((t) => mean(t.map((r) => r[key][fld]))))}`);
    }
  }
}
