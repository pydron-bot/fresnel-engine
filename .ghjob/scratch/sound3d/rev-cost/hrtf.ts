import { SoundSpace } from './src/audio/soundSpace';
import { arenaLaw } from './examples/tethered/src/client/audio.ts';
(globalThis as any).go = async (binaural: boolean, first: number | null) => {
  const sr = 48000, c = new OfflineAudioContext(2, sr * 1.2, sr);
  const s = new SoundSpace(c, c.destination, { binaural, law: arenaLaw, echo: 'none', voices: 48, every: 1 / 60 });
  Object.assign(s.ear, { x: 0, y: 0, z: 0, dirX: 0, dirZ: -1 });
  const noise = c.createBuffer(1, sr, sr), d = noise.getChannelData(0);
  let seed = 5; for (let i = 0; i < d.length; i++) d[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const shot = (x: number, z: number) => { const v = s.place({ x, y: 0, z, near: 9, far: Infinity })!, b = c.createBufferSource(); b.buffer = noise; b.connect(v.input); b.start(c.currentTime); b.stop(c.currentTime + 0.07); v.keep(c.currentTime + 0.09); };
  const T = 0.6; let at = 0, t1 = 0;
  const step = 1024 / sr;
  // The first is far behind on the other side: dull, quiet. The second is near, ahead on the left.
  for (let t = step; t < 1.1; t += step) void c.suspend(t).then(() => { s.frame(step); if (first !== null && at === 0 && c.currentTime > 0.1) { at = 1; shot(first, Math.abs(first)); } if (c.currentTime >= T && at < 2) { at = 2; t1 = c.currentTime; shot(-10, -5); } void c.resume(); });
  const r = await c.startRendering(), t0 = Math.round(t1 * sr), L = r.getChannelData(0), R = r.getChannelData(1), out: number[] = [];
  for (let k = 0; k < 7; k++) { let l = 1e-12, q = 1e-12; for (let i = t0 + k * 480; i < t0 + (k + 1) * 480; i++) { l += L[i] ** 2; q += R[i] ** 2; } out.push(+(10 * Math.log10(l / q)).toFixed(1)); }
  return { out, wave: [Array.from(L.slice(t0, t0 + 3360)), Array.from(R.slice(t0, t0 + 3360))] };
};
