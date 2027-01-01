import { loadArt } from '../tethered/src/client/assets';
import { Renderer } from '../tethered/src/client/render';
import { World } from '../tethered/src/sim/world';
import { riftCrossing } from '../tethered/src/sim/rift';
import { at, approach, event, length, target, type Break } from './replay';
import { TrialSound } from './sound';
import { Fragments } from './fragments';

const canvas = document.querySelector('canvas')!;
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const field = (id: string) => el(id) as HTMLInputElement;
const phone = new URLSearchParams(location.search).get('tier') !== 'high';
field('tier').value = phone ? 'phone' : 'high';
field('tier').onchange = () => {
  const url = new URL(location.href);
  url.searchParams.set('tier', field('tier').value);
  location.assign(url);
};
const failed = (reason: unknown) => {
  el('state').textContent = 'Replay stopped · ' + String(reason);
};
async function boot() {
  const world = new World(riftCrossing(), { seed: 43 });
  const shooter = world.addPlayer('Pilot', 0, false),
    other = world.addPlayer('Guard', 1, false);
  const renderer = await Renderer.create(canvas, world, failed, { embedded: true, motionBlur: 0 });
  renderer.setQuality(phone ? 'low' : 'high');
  const batch = new Fragments(phone);
  renderer.scene.add(batch.mesh);
  // A held frame needs another draw only when its inputs or assets change.
  let dirty = true;
  void loadArt().then(() => {
    dirty = true;
  }, failed);
  for (const key of ['camera', 'gray', 'cue'])
    field(key).onchange = () => {
      dirty = true;
    };
  const resize = () => {
    dirty = true;
    renderer.resize(Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight));
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  let ctx: AudioContext | undefined, sound: TrialSound | undefined;
  let time = at + 0.16,
    running = false,
    fired = false,
    last = performance.now(),
    raf = 0,
    ended = false;
  let cost = 0,
    audio = 0,
    calls = 0,
    triangles = 0;
  const kind = () => field('kind').value as Break;
  const set = (p: typeof shooter, x: number, z: number, yaw: number) => {
    Object.assign(p.pos, { x, y: 0, z });
    Object.assign(p.prevPos, p.pos);
    p.yaw = yaw;
    p.pitch = 0;
  };
  function draw(dt: number) {
    const pos = approach(time);
    set(shooter, pos.x, pos.z, Math.PI / 2);
    set(other, target.x, target.z, -Math.PI / 2);
    const start = performance.now();
    if (time >= at && !fired) {
      renderer.consume([event(kind(), shooter.id, other.id)], shooter.id);
      fired = true;
    }
    batch.update(time - at, kind(), field('cue').checked);
    cost = performance.now() - start;
    renderer.gl.info.reset();
    renderer.render(
      1,
      { mode: field('camera').value === 'first' ? 'first' : 'chase', id: shooter.id, yaw: shooter.yaw, pitch: -0.065 },
      dt,
    );
    calls = renderer.gl.info.render.drawCalls;
    triangles = renderer.gl.info.render.triangles;
    canvas.style.filter = field('gray').checked ? 'grayscale(1)' : '';
    el('progress').style.width = (100 * time) / length + '%';
    el('label').textContent =
      time >= at && time < at + 1
        ? kind() === 'wall'
          ? 'Wall miss'
          : kind() === 'shield'
            ? 'Shield break'
            : 'Armour break'
        : '';
    el('state').textContent = (running ? 'Playing' : 'Inspect') + ' · ' + time.toFixed(2) + ' s';
    el('measure').textContent =
      calls +
      ' calls · ' +
      triangles.toLocaleString() +
      ' triangles\n' +
      'Trial CPU · cue ' +
      cost.toFixed(2) +
      ' ms · mix ' +
      audio.toFixed(2) +
      ' ms';
  }
  function frame(now: number) {
    if (ended) return;
    const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    if (running) {
      time += dt;
      if (time >= length) {
        time = 0;
        fired = false;
      }
      const t = performance.now();
      sound?.step(time, dt, field('mix').checked, field('mono').checked, field('ring').checked);
      audio = performance.now() - t;
    }
    if (dirty || running) {
      draw(running ? dt : 0);
      dirty = false;
    }
    raf = requestAnimationFrame(frame);
  }
  function inspect() {
    running = false;
    button('start').textContent = 'Play with sound';
    void ctx?.suspend();
    sound?.reset();
    audio = 0;
    // Clear the preceding hit before holding a new one.
    time = 0;
    fired = false;
    draw(0.85);
    time = at + 0.16;
    draw(0.16);
    dirty = true;
  }
  async function play() {
    if (running) {
      inspect();
      return;
    }
    ctx ??= new AudioContext();
    await ctx.resume();
    if (ended) return;
    sound ??= new TrialSound(ctx, phone);
    sound.step(0, 0, field('mix').checked, field('mono').checked, field('ring').checked);
    time = 0;
    fired = false;
    running = true;
    last = performance.now();
    button('start').textContent = 'Pause at hit';
  }
  button('start').onclick = () => void play().catch(failed);
  button('freeze').onclick = inspect;
  field('kind').onchange = inspect;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      void ctx?.suspend();
    } else {
      last = performance.now();
      resize();
      if (running) void ctx?.resume();
    }
  });
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    ended = true;
    cancelAnimationFrame(raf);
    ro.disconnect();
    sound?.dispose();
    void ctx?.close();
    batch.dispose();
    renderer.dispose();
  });
  if (import.meta.env.DEV)
    Object.assign(window, {
      trialCost: (enabled: boolean) => {
        const start = performance.now();
        for (let i = 0; i < 5000; i++) batch.update((i % 60) / 100, kind(), enabled);
        const us = (performance.now() - start) / 5;
        batch.update(time - at, kind(), field('cue').checked);
        return us;
      },
      trialRead: () => ({
        backend: renderer.gl.backend.constructor.name,
        time,
        calls,
        triangles,
        cost,
        audio,
        enabled: batch.mesh.visible,
        levels: sound?.live.map((h) => h?.out),
        mono: sound?.downmix.channelCount,
        playing: sound && ctx?.state,
      }),
    });
  draw(0.16);
  raf = requestAnimationFrame(frame);
  button('start').disabled = button('freeze').disabled = false;
}
boot().catch(failed);
