/**
 * Cloud Lab's observe mode (6.19): a showcase that cycles, in random order, through every cloud genus, the photo
 * matches and the special skies (a thunderstorm with lightning, a rainbow after a shower, snowfall, a Perseid night,
 * a great comet, a sky full of contrails, solar and lunar eclipses, a sunset time-lapse), each with a caption, a
 * fade between them and a slowly moving camera. `?observe=1` starts it; `&secs=30` sets the time per scene.
 */
import * as THREE from 'three/webgpu';
import type { GameSky } from '../../src/webgpu';
import { CLOUD_TYPES } from '../../src/webgpu';

/** What observe mode needs from the lab. */
export interface ObserveContext {
  sky: GameSky;
  camera: THREE.PerspectiveCamera;
  look: { yaw: number; pitch: number };
  /** The lab's panel state (the cloud look, `hour`, `rain`, `snow`, `wind`, the sun…). */
  state: Record<string, unknown> & { hour: number; rain: number; snow: number; wind: number; timeScale: number; sunFollow: boolean };
  applyLook(): void;
  loadType(name: string): void;
  photoScene(name: string): void;
  photoNames: string[];
  goTo(spot: 'ground' | 'below' | 'above' | 'inside' | 'down'): void;
  setTour(on: boolean): void;
  lookAtSun(): void;
  lookAtMoon(): void;
  /** Put the look-and-feel back to the lab's defaults (exposure, tone map, grade, aerosol, sea, fov). */
  resetLook(): void;
  refreshAll(): void;
  /** Show / hide the options panel and stats while observing. */
  setChrome(visible: boolean): void;
}

type Plan = 'tour' | 'gaze' | 'below' | 'above';

interface Scene {
  title: string;
  caption: string;
  secs?: number;
  setup(o: ObserveContext, rnd: () => number): void;
  /** Per frame while it runs (`t` seconds in, `secs` its length). */
  update?(o: ObserveContext, dt: number, t: number, secs: number): void;
}

const DEG = Math.PI / 180;
const fmtHour = (h: number) => `${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

/** Common start of every scene: the defaults the special skies change. */
function base(o: ObserveContext, defaults: { date: number; meteorRate: number; traffic: number; humidity: number }): void {
  const s = o.sky;
  s.eclipseOverride = null;
  s.sunPath = 'stylized';
  s.setDate(defaults.date);
  s.moonPhase = null;
  s.moonScale = 1;
  s.meteorRate = defaults.meteorRate;
  s.lightPollution = 3;
  s.contrails.traffic = defaults.traffic;
  s.contrails.humidity = defaults.humidity;
  s.contrails.clear();
  s.lightning.auto = true;
  s.latitude = 40;
  o.resetLook();
  Object.assign(o.state, { snow: 0, timeScale: 0, sunFollow: true, wind: 1, haze: 0.5 });
}

/** Set a cloud genus with its weather, at `hour`. */
function genus(o: ObserveContext, name: string, hour: number, extra: Record<string, unknown> = {}): void {
  o.loadType(name);
  Object.assign(o.state, { hour, sunFollow: true, timeScale: 0 }, extra);
  o.applyLook();
}

function camera(o: ObserveContext, plan: Plan, rnd: () => number, pitch?: number): void {
  o.camera.fov = 62;
  o.camera.updateProjectionMatrix();
  if (plan === 'tour') { o.goTo('ground'); o.setTour(true); return; }
  o.setTour(false);
  // Back over the valley: a tour scene leaves the camera kilometres out among the ridges, where the deck
  // (Stratocumulus at ~1100 m) is below the peaks and 'below' / 'above' would look at a mountainside.
  const a = rnd() * Math.PI * 2, d = rnd() * 1200;
  o.camera.position.x = Math.cos(a) * d;
  o.camera.position.z = Math.sin(a) * d;
  o.goTo(plan === 'gaze' ? 'ground' : plan);
  o.look.yaw = rnd() * Math.PI * 2;
  if (pitch !== undefined) o.look.pitch = pitch;
  else if (plan === 'gaze') o.look.pitch = 0.18 + rnd() * 0.25;
}

/** Turn the view toward a world direction. */
function face(o: ObserveContext, d: THREE.Vector3, pitchScale = 1): void {
  o.setTour(false);
  o.look.yaw = Math.atan2(-d.x, -d.z);
  o.look.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) * pitchScale, -0.3, 1.35);
}

export function createObserver(o: ObserveContext, opts: { secs?: number; seed?: number } = {}) {
  const secsDefault = opts.secs ?? 32;
  let seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const defaults = {
    date: o.sky.day, meteorRate: o.sky.meteorRate, traffic: o.sky.contrails.traffic, humidity: o.sky.contrails.humidity,
  };
  let pan = 0; // rad/s of slow yaw while gazing
  let nextStrike = 0;

  const scenes: Scene[] = [];
  // Every cloud genus, by day, from the ground, below or above the deck, or flying through.
  for (const [name, t] of Object.entries(CLOUD_TYPES)) {
    scenes.push({
      title: name,
      caption: t.description,
      setup(o, r) {
        const hour = 8 + r() * 9.5;
        genus(o, name, hour);
        const highOnly = (t.low.coverage ?? 0) < 0.01 && !t.mid;
        const plans: Plan[] = highOnly ? ['gaze', 'gaze', 'tour'] : ['gaze', 'tour', 'below', 'above'];
        camera(o, plans[Math.floor(r() * plans.length)], r);
        pan = (r() - 0.5) * 0.06;
      },
    });
  }
  // The photo matches (sunsets rebuilt from photographs).
  for (const name of o.photoNames) {
    scenes.push({
      title: name,
      caption: 'Photo match: a sunset photograph rebuilt as a scene (sky, sun, camera and sea set to match).',
      setup(o) { o.setTour(false); o.photoScene(name); pan = 0.004; },
    });
  }
  scenes.push({
    title: 'Thunderstorm',
    caption: 'Cumulonimbus towers, heavy rain and cloud-to-ground lightning: a stepped leader, the return stroke, restrikes down the same channel. Thunder arrives at 343 m/s (🔊 for sound).',
    secs: 40,
    setup(o, r) {
      genus(o, 'Cumulonimbus', 16 + r() * 2, { rain: 0.95, wind: 2.4 });
      camera(o, 'gaze', r, 0.22);
      pan = 0.01;
      nextStrike = 1.5;
    },
    update(o, dt, t) {
      nextStrike -= dt;
      if (nextStrike <= 0) {
        // Mostly in view, now and then behind (the flash and thunder still come).
        const az = -o.look.yaw / DEG + (rnd() - 0.5) * (rnd() < 0.8 ? 70 : 300);
        o.sky.lightning.strike(o.camera.position, { azimuth: az, distance: 2000 + rnd() * 7000 });
        nextStrike = 2 + rnd() * 4.5;
      }
      void t;
    },
  });
  scenes.push({
    title: 'Rainbow after a shower',
    caption: 'Rain falling in front of a low sun behind you: the primary bow at 42°, the fainter reversed secondary at 51° and Alexander\'s dark band between.',
    setup(o, r) {
      genus(o, 'Cumulus congestus', 17.2 + r() * 0.4, { rain: 0.55 });
      o.sky.update(o.camera.position, 0);
      o.goTo('ground');
      face(o, o.sky.sunDir.clone().negate(), 0);
      o.look.pitch = 0.28;
      pan = 0;
    },
  });
  scenes.push({
    title: 'Snowfall',
    caption: 'Snow in the air under a nimbostratus deck: whiter, hazier light and flakes drifting on the wind.',
    setup(o, r) {
      genus(o, 'Nimbostratus', 10 + r() * 4, { rain: 0, snow: 0.9, wind: 0.8 });
      camera(o, 'gaze', r, 0.12);
      pan = 0.012;
    },
  });
  scenes.push({
    title: 'Perseid night',
    caption: 'A pristine sky (Bortle 1) on the Perseids\' peak: 9,096 real stars, the Milky Way, the planets, and meteors from Perseus at 150× the real rate.',
    secs: 40,
    setup(o, r) {
      genus(o, 'Cirrus', 2, { cirrus: 0, cirrocumulus: 0, cirrostratus: 0 });
      o.sky.setDate(`${new Date(o.sky.day).getUTCFullYear()}-08-13T00:00:00Z`, 2);
      o.state.hour = 2;
      o.sky.lightPollution = 1;
      o.sky.meteorRate = 150;
      o.applyLook();
      camera(o, 'gaze', r, 0.75);
      o.look.yaw = -45 * DEG; // north-east, toward Perseus
      pan = 0.008;
    },
  });
  scenes.push({
    title: 'Comet Hale–Bopp, 1 April 1997',
    caption: 'The great comet of 1997 in the evening twilight: a curved yellow dust tail and a straight blue ion tail, both pointing away from the sun.',
    secs: 36,
    setup(o) {
      genus(o, 'Cirrus', 20.3, { cirrus: 0, cirrocumulus: 0 });
      o.sky.sunPath = 'astronomical';
      o.sky.setDate('1997-04-01T00:00:00Z', 20.3);
      o.state.hour = 20.3;
      o.applyLook();
      o.sky.update(o.camera.position, 0);
      o.goTo('ground');
      const c = o.sky.visibleComets[0];
      if (c) {
        const e = o.sky.ephemeris.celestial, v = c.position.dir;
        face(o, new THREE.Vector3(e[0] * v[0] + e[3] * v[1] + e[6] * v[2], e[1] * v[0] + e[4] * v[1] + e[7] * v[2], e[2] * v[0] + e[5] * v[1] + e[8] * v[2]), 0.8);
      }
      pan = 0;
    },
  });
  scenes.push({
    title: 'Contrails',
    caption: 'Airliners at 9–12 km in ice-supersaturated air: each trail forms behind the engines, spreads, drifts on the wind and slowly turns to cirrus.',
    setup(o, r) {
      genus(o, 'Cirrus', 9 + r() * 6, { cirrus: 0.25 });
      o.sky.contrails.traffic = 70;
      o.sky.contrails.humidity = 0.8;
      for (let i = 0; i < 900; i++) o.sky.contrails.update(1, o.camera.position);
      camera(o, 'gaze', r, 0.7);
      pan = 0.01;
    },
  });
  scenes.push({
    title: 'Total solar eclipse',
    caption: 'The moon crosses the sun: the light fails, the sky darkens to a 360° sunset, stars and planets come out, and in totality the corona and prominences appear.',
    secs: 45,
    setup(o) {
      genus(o, 'Cirrus', 13, { cirrus: 0.1 });
      o.sky.update(o.camera.position, 0);
      o.goTo('ground');
      o.lookAtSun();
      o.look.pitch *= 0.75;
      pan = 0;
    },
    update(o, _dt, t, secs) { o.sky.eclipseOverride = { kind: 'solar', progress: -1.15 + (2.3 * t) / secs }; },
  });
  scenes.push({
    title: 'Total lunar eclipse',
    caption: 'The full moon passes through the Earth\'s shadow: the penumbra dims it, then the umbra turns it copper with every sunset on Earth (moon drawn 3× size).',
    secs: 45,
    setup(o) {
      genus(o, 'Cirrus', 0, { cirrus: 0, cirrocumulus: 0 });
      o.sky.moonPhase = 0.5;
      o.sky.moonScale = 3;
      o.sky.update(o.camera.position, 0);
      o.goTo('ground');
      o.lookAtMoon();
      o.camera.fov = 35;
      o.camera.updateProjectionMatrix();
      pan = 0;
    },
    update(o, _dt, t, secs) { o.sky.eclipseOverride = { kind: 'lunar', progress: -1.15 + (2.3 * t) / secs }; },
  });
  scenes.push({
    title: 'Sunset time-lapse',
    caption: 'Four hours in forty seconds: golden hour, the sun going down behind the hills, the clouds lit from below, twilight and the first stars.',
    secs: 40,
    setup(o, r) {
      genus(o, 'Fair-weather mix', 16.6);
      o.state.timeScale = 360;
      o.sky.update(o.camera.position, 0);
      o.goTo('ground');
      face(o, o.sky.sunDir, 0);
      o.look.pitch = 0.2;
      pan = 0;
      void r;
    },
  });

  // ---- running it
  let active = false;
  let bag: number[] = [];
  let current: Scene | null = null;
  let t = 0, secs = secsDefault;
  let fade = 0; // 0 clear … 1 black
  let fading: 'out' | 'in' | null = null;
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:20;transition:none';
  const card = document.createElement('div');
  card.style.cssText = 'position:fixed;left:max(18px,env(safe-area-inset-left,18px));bottom:max(64px,calc(env(safe-area-inset-bottom,10px) + 54px));max-width:min(620px,80vw);z-index:21;pointer-events:none;color:#fff;text-shadow:0 2px 10px rgba(0,0,0,0.75);opacity:0;transition:opacity 1.2s ease';
  document.body.append(overlay, card);

  function pick(): Scene {
    if (bag.length === 0) {
      bag = scenes.map((_, i) => i);
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      // No scene twice in a row across a refill.
      if (current && scenes[bag[bag.length - 1]] === current) bag.unshift(bag.pop()!);
    }
    return scenes[bag.pop()!];
  }

  function begin(sc: Scene): void {
    current = sc;
    t = 0;
    secs = sc.secs ? Math.max(sc.secs, secsDefault) : secsDefault;
    base(o, defaults);
    sc.setup(o, rnd);
    o.refreshAll();
    const hour = o.state.sunFollow ? ` · ${fmtHour(o.state.hour)}` : '';
    card.innerHTML = `<div style="font:600 28px/1.15 system-ui,sans-serif;letter-spacing:0.2px">${sc.title}</div>`
      + `<div style="font:15px/1.45 system-ui,sans-serif;margin-top:6px;opacity:0.92">${sc.caption}${hour}</div>`;
    card.style.opacity = '1';
  }

  return {
    get active() { return active; },
    get scene() { return current?.title ?? ''; },
    start(): void {
      if (active) return;
      active = true;
      o.setChrome(false);
      begin(pick());
      fade = 1;
      fading = 'in';
    },
    stop(): void {
      if (!active) return;
      active = false;
      current = null;
      o.sky.eclipseOverride = null;
      o.setTour(false);
      overlay.style.opacity = '0';
      card.style.opacity = '0';
      o.setChrome(true);
    },
    /** Skip to the next scene. */
    next(): void { if (active) fading = 'out'; },
    /** Start (if needed) and show the scene whose title starts with `title` (case-insensitive). */
    play(title: string): boolean {
      const sc = scenes.find((x) => x.title.toLowerCase().startsWith(title.toLowerCase()));
      if (!sc) return false;
      if (!active) { active = true; o.setChrome(false); }
      begin(sc);
      fade = 0;
      fading = null;
      overlay.style.opacity = '0';
      return true;
    },
    /** The scene titles, in definition order. */
    get titles(): string[] { return scenes.map((x) => x.title); },
    update(dt: number): void {
      if (!active || !current) return;
      t += dt;
      // Slow pan while gazing (not in the scripted tour).
      o.look.yaw += pan * dt;
      current.update?.(o, dt, t, secs);
      if (t > 9) card.style.opacity = '0.4';
      if (!fading && t > secs - 1) fading = 'out';
      if (fading === 'out') {
        fade = Math.min(1, fade + dt / 0.9);
        if (fade >= 1) { begin(pick()); fading = 'in'; }
      } else if (fading === 'in') {
        fade = Math.max(0, fade - dt / 1.2);
        if (fade <= 0) fading = null;
      }
      overlay.style.opacity = String(fade);
    },
  };
}
