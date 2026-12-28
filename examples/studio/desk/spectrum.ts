import { equalizerCurve } from '../../../src/audio/equalizer';
import type { Band } from './document';

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const hz = (x: number) => 20 * 1000 ** x;
export const hasGain = (b: Band) => b.kind === 'bell' || b.kind.endsWith('shelf');

/** Gain and frequency share the same log axis in the scope and hit test. */
export function spectrum(
  canvas: HTMLCanvasElement,
  bands: Band[],
  selected: number,
  begin: () => void,
  change: (i: number) => void,
  finish: (cancel: boolean) => void,
) {
  const g = canvas.getContext('2d')!;
  let w = 0,
    h = 0,
    pointer: number | undefined;
  const x = (f: number) => 13 + ((w - 26) * Math.log10(f / 20)) / 3;
  const y = (db: number) => 12 + (h - 36) * (0.5 - clamp(db, -18, 18) / 36);
  const gain = (b: Band) => (hasGain(b) ? b.gain : 0);
  function move(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    const r = canvas.getBoundingClientRect(),
      b = bands[selected];
    b.hz = Math.round(hz(clamp((e.clientX - r.left - 13) / (r.width - 26), 0, 1)));
    if (hasGain(b))
      b.gain = Math.round(clamp((0.5 - (e.clientY - r.top - 12) / (r.height - 36)) * 36, -18, 18) * 10) / 10;
    change(selected);
  }
  canvas.onpointerdown = (e) => {
    if (pointer !== undefined || !e.isPrimary) return;
    const r = canvas.getBoundingClientRect();
    const dist = (b: Band) => Math.hypot(e.clientX - r.left - x(b.hz), e.clientY - r.top - y(gain(b)));
    const closest = bands.reduce((a, b, i) => (dist(b) < dist(bands[a]) ? i : a), selected);
    begin();
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    if (dist(bands[closest]) < 27) {
      selected = closest;
      change(selected);
    } else move(e);
  };
  canvas.onpointermove = move;
  canvas.onpointerup = (e) => {
    if (pointer === e.pointerId) {
      pointer = undefined;
      finish(false);
    }
  };
  canvas.onlostpointercapture = (e) => {
    if (pointer === e.pointerId) {
      pointer = undefined;
      finish(true);
    }
  };
  return (rate: number, bins?: Float32Array) => {
    const scale = Math.min(devicePixelRatio, 2);
    if (canvas.clientWidth !== w || canvas.clientHeight !== h) {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * scale;
      canvas.height = h * scale;
      g.setTransform(scale, 0, 0, scale, 0, 0);
    }
    g.clearRect(0, 0, w, h);
    g.font = '11px system-ui';
    g.textAlign = 'center';
    g.fillStyle = '#90a9bd';
    for (const f of [30, 100, 300, 1000, 3000, 10000]) {
      const u = x(f);
      g.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), u, h - 6);
      g.fillStyle = '#1e3142';
      g.fillRect(u, 0, 1, h - 20);
      g.fillStyle = '#90a9bd';
    }
    for (const db of [-12, -6, 0, 6, 12]) {
      g.fillStyle = db ? '#1e3142' : '#3d5568';
      g.fillRect(0, y(db), w, 1);
    }
    if (bins) {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#55bbff');
      grad.addColorStop(1, '#18427588');
      g.fillStyle = grad;
      for (let i = 0; i < w - 26; i += 4) {
        const bin = (k: number) => Math.floor((hz(k / (w - 26)) * 2 * bins.length) / rate);
        let level = -110;
        for (let k = bin(i); k <= bin(i + 4) && k < bins.length; k++) level = Math.max(level, bins[k]);
        const a = clamp((level + 100) / 95, 0, 1) * (h - 22);
        g.fillRect(13 + i, h - 21 - a, 3, a);
      }
    }
    g.strokeStyle = '#64f4d6';
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i <= w - 26; i += 2) g.lineTo(i + 13, y(equalizerCurve(bands, hz(i / (w - 26)), rate)));
    g.stroke();
    bands.forEach((b, i) => {
      const u = x(b.hz),
        v = y(gain(b));
      g.beginPath();
      g.arc(u, v, i === selected ? 11 : 8, 0, 2 * Math.PI);
      g.fillStyle = i === selected ? '#ffbf6a' : b.on ? '#6bfadd' : '#7891a3';
      g.fill();
      g.fillStyle = '#101d27';
      g.fillText(String(i + 1), u, v + 4);
    });
  };
}
