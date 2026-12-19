export function controls(canvas: HTMLCanvasElement) {
  const keys = new Set<string>();
  const axis = { x: 0, y: 0, dx: 0, dy: 0 };
  const stick = document.getElementById('stick')!;
  const knob = stick.querySelector('i')!;
  const release = () => {
    axis.x = axis.y = axis.dx = axis.dy = 0;
    knob.style.transform = '';
    keys.clear();
  };
  window.addEventListener('blur', release);
  window.addEventListener('keydown', (e) => {
    if (!document.querySelector('dialog')?.open) keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  let drag = -1,
    x = 0,
    y = 0;
  canvas.onpointerdown = (e) => {
    if (drag !== -1) return;
    canvas.setPointerCapture((drag = e.pointerId));
    x = e.clientX;
    y = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (e.pointerId === drag) {
      axis.dx += e.clientX - x;
      axis.dy += e.clientY - y;
      x = e.clientX;
      y = e.clientY;
    }
  };
  canvas.onlostpointercapture = (e) => {
    if (e.pointerId === drag) drag = -1;
  };
  function move(e: PointerEvent) {
    if (!stick.hasPointerCapture(e.pointerId)) return;
    const rect = stick.getBoundingClientRect(),
      radius = rect.width * 0.32;
    const x = e.clientX - rect.left - rect.width / 2,
      y = e.clientY - rect.top - rect.height / 2;
    const scale = Math.max(radius, Math.hypot(x, y));
    axis.x = x / scale;
    axis.y = -y / scale;
    knob.style.transform = 'translate(' + axis.x * radius + 'px,' + -axis.y * radius + 'px)';
  }
  stick.onpointerdown = (e) => {
    stick.setPointerCapture(e.pointerId);
    move(e);
  };
  stick.onpointermove = move;
  stick.onlostpointercapture = () => {
    axis.x = axis.y = 0;
    knob.style.transform = '';
  };
  for (const [id, key] of [
    ['up', 'KeyE'],
    ['down', 'KeyQ'],
  ]) {
    const b = document.getElementById(id)!;
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      keys.add(key);
    };
    b.onlostpointercapture = () => keys.delete(key);
  }
  const k = (key: string) => Number(keys.has(key));
  const clamp = (value: number) => Math.max(-1, Math.min(1, value));
  return {
    release,
    sample() {
      const v = {
        x: clamp(axis.x + k('KeyD') - k('KeyA')),
        y: clamp(axis.y + k('KeyW') - k('KeyS')),
        up: k('KeyE') - k('KeyQ'),
        turn: k('ArrowRight') - k('ArrowLeft'),
        fast: k('ShiftLeft'),
        dx: axis.dx,
        dy: axis.dy,
      };
      axis.dx = axis.dy = 0;
      return v;
    },
  };
}
