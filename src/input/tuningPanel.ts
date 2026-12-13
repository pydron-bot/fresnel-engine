/**
 * Fresnel Engine — a tuning sheet (`src/input/tuningPanel.ts`, Original Curbside's `ui/tuningProbe.ts`
 * without its menu system): a −/+ stepper per `TuningRegistry` value and RESET. Changes apply at once
 * and persist; the registry's `summary()` / `changed()` report what to bake in. Plus `padLines`, the
 * gamepad readout of Curbside's input probes (`ui/inputProbes.ts`).
 */
import type { TuningRegistry } from './tuning';

export interface TuningPanel {
  readonly el: HTMLElement;
  /** Refresh the shown values (after a reset elsewhere, or when the sheet opens). */
  show(): void;
}

/** Build the stepper sheet for `registry` (append `el` where it belongs). */
export function createTuningPanel<K extends string>(registry: TuningRegistry<K>, title = 'TOUCH TUNING'): TuningPanel {
  const el = document.createElement('section');
  el.className = 'fe-tuning';
  const h = document.createElement('h3');
  h.textContent = title;
  const grid = document.createElement('div');
  grid.className = 'fe-tuning-grid';
  grid.style.cssText = 'display:grid;grid-template-columns:1fr auto auto auto;gap:4px 8px;align-items:center';
  el.append(h, grid);
  const values = new Map<K, HTMLElement>();
  const button = (parent: Element, label: string, aria: string, activate: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-label', aria);
    b.addEventListener('click', activate);
    parent.append(b);
    return b;
  };
  const show = () => {
    for (const [key, v] of values) v.textContent = registry.format(key, registry.value(key));
  };
  for (const s of registry.specs) {
    const name = document.createElement('span');
    name.textContent = s.label;
    grid.append(name);
    button(grid, '−', `${s.label} down`, () => {
      registry.step(s.key, -1);
      show();
    });
    const v = document.createElement('b');
    grid.append(v);
    values.set(s.key, v);
    button(grid, '+', `${s.label} up`, () => {
      registry.step(s.key, 1);
      show();
    });
  }
  const pads = document.createElement('div');
  el.append(pads);
  button(pads, 'RESET', 'Reset tuning', () => {
    registry.reset();
    show();
  });
  show();
  return { el, show };
}

/** One line per pad: id, mapping, pressed buttons, axes (and the triggers' travel). */
export function padLines(pads: ReadonlyArray<Gamepad | null>): string {
  const lines: string[] = [];
  for (const p of pads) {
    if (!p) continue;
    const pressed: number[] = [];
    p.buttons.forEach((b, i) => {
      if (b.pressed) pressed.push(i);
    });
    const axes = p.axes.map((a) => a.toFixed(2)).join(' ');
    const lt = p.buttons[6]?.value ?? 0;
    const rt = p.buttons[7]?.value ?? 0;
    lines.push(
      `PAD ${p.index} ${p.id}\n  ${p.mapping || 'no mapping'} · ${p.buttons.length} buttons · pressed ${pressed.length ? pressed.join(',') : '-'}\n  axes ${axes || '-'} · LT ${lt.toFixed(2)} RT ${rt.toFixed(2)}`,
    );
  }
  return lines.length ? lines.join('\n') : 'PAD none connected';
}
