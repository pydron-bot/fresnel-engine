/**
 * `src/ui/domWrite.ts` — Change-only DOM writers (1:1 with Curbside's `ui/domWrite.ts`).
 * Avoids redundant layout/style invalidation when HUD values are pushed every frame.
 */

export function textSetter(el: { textContent: string | null }): (v: string) => void {
  let prev: string | null = null;
  return (v: string) => {
    if (v === prev) return;
    prev = v;
    el.textContent = v;
  };
}

export function styleSetter(el: HTMLElement, prop: string): (v: string) => void {
  let prev: string | null = null;
  return (v: string) => {
    if (v === prev) return;
    prev = v;
    el.style.setProperty(prop, v);
  };
}

export function hiddenSetter(el: { hidden: boolean }): (v: boolean) => void {
  let prev: boolean | null = null;
  return (v: boolean) => {
    if (v === prev) return;
    prev = v;
    el.hidden = v;
  };
}

/** Puts one class on or off. */
export function classSetter(el: { classList: Pick<DOMTokenList, 'toggle'> }, name: string): (on: boolean) => void {
  let prev: boolean | null = null;
  return (on: boolean) => {
    if (on === prev) return;
    prev = on;
    el.classList.toggle(name, on);
  };
}
