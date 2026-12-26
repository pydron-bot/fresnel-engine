import { chromium, webkit } from 'playwright';
const which = process.argv[2] === 'webkit' ? webkit : chromium;
const b = await which.launch(); const p = await b.newPage(); p.on('console', (m) => console.log(m.text())); await p.goto('about:blank');
console.log('==', process.argv[2], b.version());
await p.evaluate(async () => {
  const RATE = 48000, SECS = 6;
  const run = (c) => Promise.race([c.startRendering(), new Promise((_, no) => setTimeout(() => no(new Error('stuck')), 25000))]);
  const make = (o) => {
    const c = new OfflineAudioContext(2, RATE * SECS, RATE);
    const buf = c.createBuffer(1, RATE, RATE), d = buf.getChannelData(0); for (let i = 0; i < RATE; i++) d[i] = (Math.random() * 2 - 1) * 0.03;
    const vs = [];
    for (let i = 0; i < (o.n ?? 24); i++) {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true; if (o.pitch) s.playbackRate.value = 1.03; let n = s; const v = { s };
      if (!o.nofilter) { v.f = c.createBiquadFilter(); v.f.frequency.value = 9000; if (o.kf) v.f.frequency.automationRate = 'k-rate'; n = n.connect(v.f); }
      v.g = c.createGain(); if (o.kg) v.g.gain.automationRate = 'k-rate'; n = n.connect(v.g);
      if (o.pan === 'stereo') { v.p = c.createStereoPanner(); if (o.kp) v.p.pan.automationRate = 'k-rate'; n = n.connect(v.p); }
      else if (o.pan) { v.w = c.createPanner(); v.w.panningModel = o.pan; v.w.rolloffFactor = 0; v.w.positionX.value = 5; v.w.positionZ.value = -5; if (o.kw) for (const q of ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ']) try { v.w[q].automationRate = 'k-rate'; } catch (e) { v.w.no = e.message; } n = n.connect(v.w); }
      n.connect(c.destination); s.start(0, i / 30); vs.push(v);
    }
    if (o.hz) for (let t = 1 / o.hz; t < SECS; t += 1 / o.hz) for (let i = 0; i < vs.length; i++) { const v = vs[i], w = Math.sin(t * .7 + i), T = (x, y, k) => x && (o.short ? x.linearRampToValueAtTime(y, t + o.short) : x.setTargetAtTime(y, t, k));
      if (o.short) for (const x of [v.g.gain, v.p?.pan, v.f?.frequency]) x?.setValueAtTime(x === v.g.gain ? .5 + .4 * Math.sin((t - 1 / o.hz) * .7 + i) : x === v.p?.pan ? .8 * Math.sin((t - 1 / o.hz) * .7 + i) : 4000 + 3000 * Math.sin((t - 1 / o.hz) * .7 + i), t);
      T(v.g.gain, .5 + .4 * w, .05); T(v.f?.frequency, 4000 + 3000 * w, .08); T(v.p?.pan, w * .8, .05); if (v.w) { T(v.w.positionX, 5 * w, .05); T(v.w.positionZ, -5 * Math.cos(t + i), .05); } }
    return c;
  };
  const K = { kf: 1, kg: 1, kp: 1 }, S = { pan: 'stereo' };
  const cases = {
    'src+gain': { nofilter: 1 }, 'filter+stereo, still': S, 'the same at rate 1.03': { ...S, pitch: 1 }, 'equalpower panner, still': { pan: 'equalpower' }, 'HRTF, still': { pan: 'HRTF' },
    'as now: a-rate targets, 60 Hz': { ...S, hz: 60 }, 'a-rate, 20 Hz': { ...S, hz: 20 }, 'filter k-rate, 60 Hz': { ...S, hz: 60, kf: 1 }, 'filter+pan k-rate, 20 Hz': { ...S, hz: 20, kf: 1, kp: 1 },
    'all k-rate, 60 Hz': { ...S, ...K, hz: 60 }, 'all k-rate, 20 Hz': { ...S, ...K, hz: 20 }, 'all k-rate, 20 Hz, 12 voices': { ...S, ...K, hz: 20, n: 12 }, 'short a-rate ramps 15 ms at 20 Hz': { ...S, hz: 20, short: .015 },
    'equalpower panner moving, 20 Hz': { pan: 'equalpower', hz: 20, kf: 1, kg: 1 }, 'equalpower panner moving, k-rate': { pan: 'equalpower', hz: 20, kf: 1, kg: 1, kw: 1 }, 'HRTF moving, 20 Hz': { pan: 'HRTF', hz: 20, kf: 1, kg: 1 }, 'HRTF moving k-rate': { pan: 'HRTF', hz: 20, kf: 1, kg: 1, kw: 1 },
  };
  await run(make({ pan: 'HRTF', n: 1 }));
  for (const [k, o] of Object.entries(cases)) { try { const r = []; for (let i = 0; i < 5; i++) { const c = make(o), a = performance.now(); await run(c); r.push((performance.now() - a) / SECS); } console.log(k.padEnd(40), Math.min(...r).toFixed(2), 'ms per second of sound'); } catch (e) { console.log(k, e.message); } }
  // How clean a moving gain and pan are on a pure tone: what lands further than 200 Hz from it, against the tone.
  for (const kind of ['a-rate', 'k-rate']) for (const how of ['gain', 'pan', 'filter']) {
    const N = 32768, c = new OfflineAudioContext(2, N, RATE), s = c.createOscillator(), g = c.createGain(), q = c.createStereoPanner(), f = c.createBiquadFilter(); s.frequency.value = 900; f.frequency.value = 9000;
    for (const x of [g.gain, q.pan, f.frequency]) x.automationRate = kind; s.connect(f).connect(g).connect(q).connect(c.destination); s.start();
    for (let t = 0, i = 0; t < N / RATE; t += .05, i++) { if (how === 'gain') g.gain.setTargetAtTime(i % 2 ? .4 : .8, t, .06); if (how === 'pan') q.pan.setTargetAtTime(i % 2 ? .4 : -.4, t, .06); if (how === 'filter') f.frequency.setTargetAtTime(i % 2 ? 900 : 9000, t, .08); }
    const x = (await run(c)).getChannelData(0), re = Float64Array.from(x, (v, i) => v * (.35875 - .48829 * Math.cos(2 * Math.PI * i / N) + .14128 * Math.cos(4 * Math.PI * i / N) - .01168 * Math.cos(6 * Math.PI * i / N))), im = new Float64Array(N);
    for (let i = 1, j = 0; i < N; i++) { let k = N >> 1; for (; j & k; k >>= 1) j ^= k; j ^= k; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
    for (let L = 2; L <= N; L <<= 1) for (let i = 0; i < N; i += L) for (let k = 0; k < L / 2; k++) { const a = -2 * Math.PI * k / L, co = Math.cos(a), si = Math.sin(a), u = i + k, v = u + L / 2, r = re[v] * co - im[v] * si, m = re[v] * si + im[v] * co; re[v] = re[u] - r; im[v] = im[u] - m; re[u] += r; im[u] += m; }
    let near = 0, far = 0; for (let i = 1; i < N / 2; i++) { const e = re[i] ** 2 + im[i] ** 2; if (Math.abs(i * RATE / N - 900) > 200) far += e; else near += e; }
    console.log('stray sound', how, kind, (10 * Math.log10(far / near)).toFixed(1), 'dB');
  }
  // Events that pile up: 20 minutes of calls at 20 Hz on one voice.
  const g = new OfflineAudioContext(1, 1, RATE).createGain(); console.log(JSON.stringify({ hold: typeof g.gain.cancelAndHoldAtTime, session: 'audioSession' in navigator, suspend: typeof OfflineAudioContext.prototype.suspend }));
});
await b.close();
