import { chromium, webkit } from 'playwright';
const which = process.argv[2] === 'webkit' ? webkit : chromium;
const b = await which.launch(); const p = await b.newPage(); await p.goto('about:blank');
console.log(process.argv[2], b.version());
const out = await p.evaluate(async () => {
  const RATE = 48000, N = 24, SECS = 20;
  const mk = async (o) => {
    const secs = o.secs ?? SECS, c = new OfflineAudioContext(2, RATE * secs, RATE);
    const buf = c.createBuffer(1, RATE, RATE), d = buf.getChannelData(0); for (let i = 0; i < RATE; i++) d[i] = (Math.random() * 2 - 1) * 0.03;
    const vs = []; let send = c.destination;
    if (o.wet) { send = c.createGain(); send.connect(c.destination);
      if (o.wet > 0) { const v = c.createConvolver(), ir = c.createBuffer(2, RATE * o.wet, RATE); for (let k = 0; k < 2; k++) { const q = ir.getChannelData(k); for (let i = 0; i < q.length; i++) q[i] = (Math.random() * 2 - 1) * (1 - i / q.length) ** 3; } v.buffer = ir; send.connect(v).connect(c.destination); }
      else { const l = c.createBiquadFilter(), m = c.createChannelMerger(2); send.connect(l); for (const [i, t] of [[0, .031], [1, .043]]) { const y = c.createDelay(.2), g = c.createGain(); y.delayTime.value = t; g.gain.value = .35; l.connect(y).connect(m, 0, i); y.connect(g).connect(y); } m.connect(c.destination); } }
    for (let i = 0; i < (o.n ?? N); i++) {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true; if (o.rate) s.playbackRate.value = 1.03; let n = s; const v = { s };
      if (o.filter) { v.f = c.createBiquadFilter(); v.f.frequency.value = 9000; if (o.k) v.f.frequency.automationRate = 'k-rate'; n = n.connect(v.f); }
      v.g = c.createGain(); if (o.k) v.g.gain.automationRate = 'a-rate'; n = n.connect(v.g);
      if (o.pan === 'stereo') { v.p = c.createStereoPanner(); n = n.connect(v.p); }
      else if (o.pan) { v.w = c.createPanner(); v.w.panningModel = o.pan; v.w.rolloffFactor = 0; v.w.positionX.value = 5; v.w.positionZ.value = -5; n = n.connect(v.w); }
      n.connect(send); s.start(0, i / 30); vs.push(v);
    }
    let calls = 0, js = 0;
    if (o.hz) { if (!c.suspend) return null; const q = 128 / RATE;
      for (let t = 1 / o.hz; t < secs - .05; t += 1 / o.hz) { const at = Math.round(t / q) * q; c.suspend(at).then(() => { const a = performance.now();
        if (o.move) for (let i = 0; i < vs.length; i++) { const v = vs[i], w = Math.sin(at * .7 + i);
          if (o.ramp) { for (const [x, y] of [[v.g.gain, .5 + .4 * w], [v.f?.frequency, 4000 + 3000 * w], [v.p?.pan, w * .8]]) if (x) { x.linearRampToValueAtTime(y, at + 1.2 / o.hz); calls++; } }
          else if (o.value) { v.g.gain.setTargetAtTime(.5 + .4 * w, at, .05); if (v.f) v.f.frequency.value = 4000 + 3000 * w; v.p?.pan.setTargetAtTime(w * .8, at, .05); }
          else { v.g.gain.setTargetAtTime(.5 + .4 * w, at, .05); v.f?.frequency.setTargetAtTime(4000 + 3000 * w, at, .08); v.p?.pan.setTargetAtTime(w * .8, at, .05); }
          if (v.w) { v.w.positionX.setTargetAtTime(5 * w, at, .05); v.w.positionZ.setTargetAtTime(-5 * Math.cos(at + i), at, .05); }
          calls += 3; }
        js += performance.now() - a; c.resume(); }); } }
    const a = performance.now(); await c.startRendering(); return [performance.now() - a, js, calls];
  };
  const cases = {
    'src+gain': {}, '+filter still': { filter: 1 }, '+filter+stereo still': { filter: 1, pan: 'stereo' }, 'same, rate 1.03': { filter: 1, pan: 'stereo', rate: 1 },
    'equalpower still': { filter: 1, pan: 'equalpower' }, 'HRTF still': { filter: 1, pan: 'HRTF' },
    'control: 60 stops a second': { filter: 1, pan: 'stereo', hz: 60 }, 'control: 20 stops': { filter: 1, pan: 'stereo', hz: 20 },
    'stereo, targets 60 Hz (as now)': { filter: 1, pan: 'stereo', hz: 60, move: 1 }, 'stereo, targets 60 Hz, filter k-rate': { filter: 1, pan: 'stereo', hz: 60, move: 1, k: 1 },
    'stereo, targets 20 Hz': { filter: 1, pan: 'stereo', hz: 20, move: 1 }, 'stereo, targets 20 Hz, filter k-rate': { filter: 1, pan: 'stereo', hz: 20, move: 1, k: 1 },
    'stereo, ramps 20 Hz, filter k-rate': { filter: 1, pan: 'stereo', hz: 20, move: 1, k: 1, ramp: 1 },
    'as now, 60 s': { filter: 1, pan: 'stereo', hz: 60, move: 1, secs: 60 }, 'control 60 s': { filter: 1, pan: 'stereo', hz: 60, secs: 60 },
    'equalpower panner, 20 Hz': { filter: 1, pan: 'equalpower', hz: 20, move: 1, k: 1 }, 'HRTF, 20 Hz': { filter: 1, pan: 'HRTF', hz: 20, move: 1, k: 1 },
    '+echo, two delays': { filter: 1, pan: 'stereo', wet: -1 }, '+hall 0.4 s': { filter: 1, pan: 'stereo', wet: .4 }, '+hall 1.15 s': { filter: 1, pan: 'stereo', wet: 1.15 },
  };
  const res = {};
  await mk({ secs: 2, pan: 'HRTF', n: 1 });
  for (const [k, o] of Object.entries(cases)) { const r = []; for (let i = 0; i < 3; i++) { const v = await mk(o); if (!v) break; r.push(v); } r.sort((a, b) => a[0] - b[0]); res[k] = r[1] ? { msPerSecond: +(r[1][0] / (o.secs ?? SECS)).toFixed(3), js: +(r[1][1] / (o.secs ?? SECS)).toFixed(3) } : 'no suspend()'; }
  const c = new OfflineAudioContext(1, 1, 48000), g = c.createGain();
  return { res, hold: typeof g.gain.cancelAndHoldAtTime, rate: g.gain.automationRate, session: 'audioSession' in navigator };
});
console.table(out.res); console.log(JSON.stringify({ hold: out.hold, rate: out.rate, session: out.session })); await b.close();
