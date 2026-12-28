/**
 * Fingers for the night drive: two arrows under the left thumb, brake and gas under the right one. Each button holds
 * down the key of a keyboard, so there is one way to drive only. Shown on screens that are touched.
 */
export function createTouchDrive(keys: Set<string>, onDrive: () => void): void {
  if (!matchMedia('(pointer: coarse)').matches) return;
  document.body.classList.add('touch');
  const pads: [side: string, label: string, name: string, code: string][] = [
    ['left', '◀', 'Steer left', 'ArrowLeft'],
    ['left', '▶', 'Steer right', 'ArrowRight'],
    ['right', 'BRAKE', 'Brake', 'ArrowDown'],
    ['right', 'GAS', 'Gas', 'ArrowUp'],
  ];
  for (const side of ['left', 'right']) {
    const box = document.createElement('div');
    box.className = `touchpads ${side}`;
    for (const [at, label, name, code] of pads) {
      if (at !== side) continue;
      const b = document.createElement('button');
      b.textContent = label;
      b.setAttribute('aria-label', name);
      b.dataset.key = code;
      const release = (): void => { keys.delete(code); b.classList.remove('held'); };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        keys.add(code);
        b.classList.add('held');
        onDrive();
      });
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(end, release);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      box.append(b);
    }
    document.body.append(box);
  }
  // A call or another app takes the fingers away without telling the buttons.
  addEventListener('blur', () => { for (const [, , , code] of pads) keys.delete(code); });
}
