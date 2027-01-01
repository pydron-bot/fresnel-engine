import type { Camera } from 'three';
import type { Triple } from '../../../src/experimental/scene';
import type { Item } from './document';

export type Spot = { voice: 'bell' | 'chime' | 'birds'; radius: number; volume: number };
export function checkSpots(items: Item[], tiled = false) {
  let count = 0;
  for (const n of items) {
    const s = n.soundPoint;
    if (s === undefined) continue;
    if (
      !s ||
      tiled ||
      n.parent !== null ||
      n.group ||
      n.model ||
      n.light ||
      n.prop ||
      n.drive ||
      n.collider ||
      n.patrolPath ||
      items.some((child) => child.parent === n.id) ||
      !['bell', 'chime', 'birds'].includes(s.voice) ||
      !Number.isFinite(s.radius) ||
      s.radius < 1 ||
      s.radius > 60 ||
      !Number.isFinite(s.volume) ||
      s.volume < 0 ||
      s.volume > 1
    )
      throw Error('Use a separate sound point in a plain scene with a range of 1 to 60 meters.');
    if (++count > 16) throw Error('Use up to 16 sound points in this scene.');
  }
}

// One short mono loop per voice, shared by all its sources. Never store
// a waveform in the project, or ask for a station or a network connection.
export function phrase(voice: Spot['voice'], rate: number) {
  const data = new Float32Array(rate * 5);
  const bird = voice === 'birds';
  const notes = bird
    ? [
        [0, 2030],
        [0.18, 2450],
        [0.4, 1810],
        [2.7, 2280],
        [2.92, 2640],
      ]
    : voice === 'bell'
      ? [
          [0, 349.23],
          [2.1, 349.23],
        ]
      : [
          [0, 784],
          [0.29, 987.77],
          [0.71, 1174.66],
          [2.5, 659.26],
          [3.04, 784],
        ];
  for (const [at, hz] of notes) {
    const start = Math.round(rate * at);
    const length = Math.min(data.length - start, Math.floor((bird ? 0.15 : 1.92) * rate));
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const attack = Math.min(1, t / 0.006, (length - i) / (0.02 * rate));
      const a = 2 * Math.PI * t * (hz + (bird ? 2100 * t : 0));
      const sample = bird
        ? 0.32 * Math.sin(a + 0.9 * Math.sin(88 * t)) * Math.sin((i * Math.PI) / length)
        : (0.43 * Math.sin(a) + 0.22 * Math.sin(a * 2.004) + 0.13 * Math.sin(a * 3.32) * Math.exp(-6 * t)) *
          Math.exp(-3 * t);
      data[start + i] += attack * sample;
    }
  }
  return data;
}

export function mix(spot: Spot, position: Triple, camera: Camera) {
  const [x, y, z] = position;
  const dx = x - camera.position.x,
    dy = y - camera.position.y,
    dz = z - camera.position.z;
  const distance = Math.hypot(dx, dy, dz);
  const right = camera.matrixWorld.elements;
  const pan = (dx * right[0] + dy * right[1] + dz * right[2]) / Math.max(0.6, distance);
  const gain = spot.volume * Math.max(0, 1 - distance / spot.radius) ** 2;
  return { gain, pan: Math.max(-1, Math.min(1, pan)) };
}

/** Shared by the editor and the single-file player. Called from Play. */
export function listen(items: Item[], warn: (text: string) => void) {
  const points = items.filter((n) => n.soundPoint);
  if (!points.length) return;
  checkSpots(items);
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch {
    warn('Sound is unavailable in this browser.');
    return;
  }
  const buffers = new Map<Spot['voice'], AudioBuffer>();
  const master = ctx.createDynamicsCompressor();
  master.connect(ctx.destination);
  const voices = points.map((point, i) => {
    const s = point.soundPoint!;
    let buffer = buffers.get(s.voice);
    if (!buffer) {
      const rate = 22050;
      const samples = phrase(s.voice, rate);
      buffer = ctx.createBuffer(1, samples.length, rate);
      buffer.getChannelData(0).set(samples);
      buffers.set(s.voice, buffer);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const volume = ctx.createGain(),
      stereo = ctx.createStereoPanner();
    volume.gain.value = 0;
    source.connect(volume).connect(stereo).connect(master);
    source.start(ctx.currentTime + 0.06 + i * 0.137);
    return { point, volume, stereo, source };
  });
  let muted = false,
    disposed = false;
  function sync() {
    if (disposed) return;
    void (muted || document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {
      if (!disposed) warn('Tap Play again to enable sound.');
    });
  }
  document.addEventListener('visibilitychange', sync);
  sync();
  return {
    pause(value: boolean) {
      muted = value;
      sync();
    },
    update(camera: Camera) {
      camera.updateWorldMatrix(true, false);
      for (const { point, volume, stereo } of voices) {
        const { gain, pan } = mix(point.soundPoint!, point.position, camera);
        volume.gain.setTargetAtTime(gain, ctx.currentTime, 0.035);
        stereo.pan.setTargetAtTime(pan, ctx.currentTime, 0.035);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      document.removeEventListener('visibilitychange', sync);
      for (const v of voices) v.source.stop();
      master.disconnect();
      void ctx.close().catch(() => {});
    },
  };
}
