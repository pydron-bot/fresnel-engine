import { speed } from '../../src/physics/arcadeVehicle';
import type { TownPlay } from './townPlay';

export function townPad(host: HTMLElement, game: TownPlay, stop?: () => void) {
  const root = document.createElement('div');
  root.className = 'townPad';
  root.innerHTML = `<style>
 .townPad{position:absolute;inset:0;z-index:4;touch-action:none;user-select:none;-webkit-user-select:none;color:white;font:600 14px system-ui;--rim:1px solid #d8f9ff80;--dark:#0d2236df;--mint:#88f4d9;--bottom:max(16px,env(safe-area-inset-bottom));--right:max(16px,env(safe-area-inset-right));--left:max(16px,env(safe-area-inset-left));--top:max(12px,env(safe-area-inset-top))}
 .townPad button,.townPad output{position:absolute;box-sizing:border-box;display:grid;place-items:center;background:var(--dark);border:var(--rim);color:white;border-radius:24px;min-height:46px;padding:0 16px;touch-action:none;font:inherit}
 .townPad [hidden]{display:none!important}
 .townPad output{top:var(--top);left:var(--left);max-width:calc(100% - 140px);font-size:13px;pointer-events:none}
 .townPad #leaveTown{top:var(--top);right:var(--right)}
 .townPad #townStick{left:var(--left);bottom:var(--bottom);width:116px;height:116px;border-radius:50%;background:#07142970}
 #townStick i{display:block;width:51px;height:51px;border:var(--rim);background:#dbf5ffd0;border-radius:50%;pointer-events:none}
 .townPad #townDoor{bottom:var(--bottom);right:var(--right);background:var(--mint);color:#0a2930;min-width:106px}
 .townPad.driving #townDoor{bottom:calc(var(--bottom) + 88px)}
 .townPad #gas,.townPad #brake{bottom:var(--bottom);right:var(--right);height:76px;width:76px;border-radius:50%;padding:0;border:2px solid var(--mint)}
 .townPad #brake{right:calc(var(--right) + 84px);border-color:#ff9e7e}
 .townPad button:active,.townPad button.down{background:#295461}
 </style><output></output><button id="leaveTown">Stop</button>
 <button type="button" aria-label="Move or steer" id="townStick"><i></i></button>
 <button id="townDoor">Enter car</button><button id="gas" hidden>Gas</button><button id="brake" hidden>Brake</button>`;
  host.append(root);
  const button = (id: string) => root.querySelector<HTMLButtonElement>('#' + id)!;
  const door = button('townDoor'),
    leave = button('leaveTown'),
    gas = button('gas'),
    brake = button('brake'),
    stick = button('townStick');
  const label = root.querySelector('output')!;
  const keys = new Set<string>();
  const controller = new AbortController(),
    signal = controller.signal;
  let x = 0,
    z = 0,
    held = -1,
    look = -1,
    last = 0,
    until = 0;
  function reset() {
    keys.clear();
    held = look = -1;
    x = z = 0;
    stick.firstElementChild!.removeAttribute('style');
    for (const b of [brake, gas]) b.classList.remove('down');
    game.resetInput();
  }
  function message(s: string) {
    if (label.textContent !== s) label.textContent = s;
  }
  function enter() {
    if (!game.interact()) {
      message(
        !game.driving
          ? 'Move closer to a car'
          : speed(game.driving) > 1
            ? 'Brake before getting out'
            : 'Both doors blocked',
      );
      until = performance.now() + 1400;
    } else {
      reset();
      until = 0;
      sync();
    }
  }
  leave.hidden = !stop;
  leave.onclick = () => stop?.();
  door.onclick = enter;
  function sync() {
    const driving = !!game.driving;
    root.classList.toggle('driving', driving);
    gas.hidden = brake.hidden = !driving;
    door.hidden = !driving && game.nearby < 0;
    const text = driving ? 'Exit car' : 'Enter car';
    if (door.textContent !== text) door.textContent = text;
    if (performance.now() > until)
      message(
        game.driving
          ? Math.round(speed(game.driving) * 3.6) + ' km/h · Hold brake to reverse'
          : door.hidden
            ? 'Drag to look · Walk to a car'
            : navigator.maxTouchPoints
              ? 'Drag to look · Tap Enter car'
              : 'Drag to look · E to enter',
      );
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== held) return;
    const r = stick.getBoundingClientRect(),
      u = e.clientX - r.x - r.width / 2,
      v = e.clientY - r.y - r.height / 2;
    const scale = Math.max(32, Math.hypot(u, v));
    x = u / scale;
    z = -v / scale;
    stick.querySelector('i')!.style.transform = 'translate(' + x * 32 + 'px,' + -z * 32 + 'px)';
  }
  stick.onpointerdown = (e) => {
    if (held < 0) {
      stick.setPointerCapture((held = e.pointerId));
      move(e);
    }
  };
  stick.onpointermove = move;
  stick.onlostpointercapture = (e) => {
    if (e.pointerId === held) {
      held = -1;
      x = z = 0;
      stick.firstElementChild!.removeAttribute('style');
    }
  };
  for (const b of [gas, brake]) {
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      b.classList.add('down');
    };
    b.onlostpointercapture = () => b.classList.remove('down');
  }
  root.onpointerdown = (e) => {
    if (e.target === root && look < 0 && !game.driving) {
      root.setPointerCapture((look = e.pointerId));
      last = e.clientX;
    }
  };
  root.onpointermove = (e) => {
    if (e.pointerId === look && !game.driving) {
      game.heading += (e.clientX - last) * 0.008;
      last = e.clientX;
    }
  };
  root.onlostpointercapture = (e) => {
    if (e.pointerId === look) look = -1;
  };
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.code === 'Escape') stop?.();
      if (e.code === 'KeyE' && !e.repeat) enter();
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      keys.add(e.code);
    },
    { signal },
  );
  window.addEventListener('keyup', (e) => keys.delete(e.code), { signal });
  window.addEventListener('blur', reset, { signal });
  document.addEventListener('visibilitychange', reset, { signal });
  const down = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
  sync();
  return {
    update(dt: number) {
      const right = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft');
      const forward = down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown');
      if (game.driving) {
        game.controls.steer = Math.max(-1, Math.min(1, x + right));
        game.controls.throttle = brake.classList.contains('down')
          ? -1
          : gas.classList.contains('down')
            ? 1
            : forward;
        game.controls.handbrake = keys.has('Space');
      } else {
        game.stick.right = x + Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
        game.stick.forward = z + forward;
        game.heading += dt * 2 * (Number(keys.has('ArrowLeft')) - Number(keys.has('ArrowRight')));
      }
      sync();
    },
    dispose() {
      reset();
      controller.abort();
      root.remove();
    },
  };
}
