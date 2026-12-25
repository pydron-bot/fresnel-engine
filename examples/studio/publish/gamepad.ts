import { selectNearestNavIndex } from '../../../src/ui/menuNav';

/** The driving or walking keys a gamepad holds down. */
export function padKeys(pad: { axes: readonly number[]; buttons: readonly { pressed: boolean }[] }, car: boolean): string[] {
  const on = (n: number) => !!pad.buttons[n]?.pressed;
  const x = pad.axes[0] ?? 0,
    y = pad.axes[1] ?? 0;
  const keys: string[] = [];
  if (x < -0.35 || on(14)) keys.push(car ? 'KeyA' : 'ArrowLeft');
  if (x > 0.35 || on(15)) keys.push(car ? 'KeyD' : 'ArrowRight');
  // In a car the stick only steers: a thumb that pushes it sideways seldom keeps it level.
  if (on(12) || (car ? on(7) || on(0) : y < -0.35)) keys.push('KeyW');
  if (on(13) || (car ? on(6) || on(2) : y > 0.35)) keys.push('KeyS');
  return keys;
}

export interface PadHost {
  car: boolean;
  /** The player steers now. Otherwise the pad steps through whatever buttons are on the screen. */
  steering(): boolean;
  key(code: string, down: boolean): void;
  /** Start, or Escape on a keyboard: pause, and go on. */
  pause(): void;
}

/** Everything a published game can be told with a gamepad: play, pause, and every button on its screens. */
export function gamepad(host: PadHost): void {
  const held = new Set<string>();
  let before = '';
  const hold = (keys: string[]) => {
    for (const code of held) if (!keys.includes(code)) held.delete(code), host.key(code, false);
    for (const code of keys) if (!held.has(code)) held.add(code), host.key(code, true);
  };
  function step(command: 'up' | 'down' | 'left' | 'right') {
    const now = document.activeElement;
    if (now instanceof HTMLInputElement && (command === 'left' || command === 'right')) {
      now.value = String(now.valueAsNumber + (command === 'left' ? -5 : 5));
      now.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const all = [...document.querySelectorAll<HTMLElement>('button,input')].filter((el) => el.checkVisibility());
    const at = all.indexOf(now as HTMLElement);
    const next = at < 0 ? 0 : selectNearestNavIndex(at, all.map((el) => el.getBoundingClientRect()), command);
    all[next]?.focus({ preventScroll: false });
  }
  function poll() {
    requestAnimationFrame(poll);
    let pad: Gamepad | null | undefined;
    try {
      pad = [...navigator.getGamepads()].find((p) => p?.connected);
    } catch {
      return; // A page inside another one can be refused gamepads.
    }
    if (!pad) return hold([]);
    const on = (n: number) => !!pad.buttons[n]?.pressed;
    const x = pad.axes[0] ?? 0,
      y = pad.axes[1] ?? 0;
    const command = on(9)
      ? 'pause'
      : on(1)
        ? 'back'
        : on(0)
          ? 'confirm'
          : on(12) || y < -0.6
            ? 'up'
            : on(13) || y > 0.6
              ? 'down'
              : on(14) || x < -0.6
                ? 'left'
                : on(15) || x > 0.6
                  ? 'right'
                  : '';
    const fresh = command !== before;
    before = command;
    const steering = host.steering();
    hold(steering ? padKeys(pad, host.car) : []);
    if (!command || !fresh) return;
    if (command === 'pause' || (command === 'back' && !steering)) host.pause();
    else if (steering || command === 'back') return;
    else if (command !== 'confirm') step(command);
    else if (document.activeElement instanceof HTMLButtonElement && document.activeElement.checkVisibility()) document.activeElement.click();
    else step('down');
  }
  if (typeof navigator.getGamepads === 'function') poll();
}
