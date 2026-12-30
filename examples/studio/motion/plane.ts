import { make } from '../project/sheet';
import type { PlaneBlend } from './document';

/** Audition two parameters without recording each pointer move in the project. */
export function blendPad(
  blend: PlaneBlend,
  params: Record<string, number | boolean>,
  sample: (values: Record<string, number>) => void,
) {
  const [x, y] = blend.by;
  const box = make('div', '', 'motionPad'),
    chart = make('div'),
    cursor = make('i'),
    label = make('output');
  const range = (axis: 0 | 1) => {
    const vs = blend.at.map((p) => p[axis]);
    const lo = Math.min(...vs),
      hi = Math.max(...vs);
    return { lo, span: hi - lo || 1 };
  };
  const a = range(0),
    b = range(1);
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const place = (el: HTMLElement, u: number, v: number) => {
    el.style.left = 100 * u + '%';
    el.style.bottom = 100 * v + '%';
  };
  for (const [i, [px, py, clip]] of blend.at.entries()) {
    const mark = make('span', String(i + 1));
    mark.title = clip;
    place(mark, (px - a.lo) / a.span, (py - b.lo) / b.span);
    chart.append(mark);
  }
  chart.append(cursor);
  box.append(chart, label);
  box.tabIndex = 0;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Preview blend. Drag or use arrow keys.');
  let u = 0,
    v = 0;
  function set(h: number, k: number) {
    u = clamp(h);
    v = clamp(k);
    const px = a.lo + a.span * u,
      py = b.lo + b.span * v;
    place(cursor, u, v);
    label.textContent = x + ' ' + px.toFixed(2) + '   /   ' + y + ' ' + py.toFixed(2);
    sample({ [x]: px, [y]: py });
  }
  function drag(e: PointerEvent) {
    const rect = chart.getBoundingClientRect();
    set((e.clientX - rect.left) / rect.width, (rect.bottom - e.clientY) / rect.height);
  }
  box.onpointerdown = (e) => {
    if (e.isPrimary) {
      box.setPointerCapture(e.pointerId);
      drag(e);
    }
  };
  box.onpointermove = (e) => {
    if (box.hasPointerCapture(e.pointerId)) drag(e);
  };
  box.onkeydown = (e) => {
    const step = e.shiftKey ? 0.25 : 0.05;
    if (e.key === 'ArrowUp') set(u, v + step);
    else if (e.key === 'ArrowDown') set(u, v - step);
    else if (e.key === 'ArrowLeft') set(u - step, v);
    else if (e.key === 'ArrowRight') set(u + step, v);
    else return;
    e.preventDefault();
  };
  set((Number(params[x]) - a.lo) / a.span, (Number(params[y]) - b.lo) / b.span);
  return box;
}
