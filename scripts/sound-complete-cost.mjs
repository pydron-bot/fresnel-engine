// Browser CPU cost of the shared audio scene, without graphics or output to speakers.
// Run from the checkout root. Compare identical hardware and settings between changes.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
const { outputFiles } = await build({
  stdin: {
    contents: `
export * from './src/audio/living';
export * from './src/audio/listening';
export {SoundSpace} from './src/audio/soundSpace';
export * from './src/experimental/roomSound';
export * from './src/experimental/materialSound';
export {TunnelSound,MUSIC_DESK} from './examples/curbside-city/soundDesks';
export {Mixer,SoundDesk} from './src/index';
`,
    resolveDir: process.cwd(),
  },
  define: { 'import.meta': '{}' },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'F',
  minify: true,
});
const browser = await chromium.launch();
try {
  for (const small of [true, false]) {
    const page = await browser.newPage({
      viewport: small ? { width: 390, height: 844 } : { width: 1280, height: 720 },
      hasTouch: small,
    });
    await page.setContent('<button>Start test</button>');
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate(
      () =>
        (document.querySelector('button').onclick = () => {
          window.c = new AudioContext();
        }),
    );
    await page.click('button');
    const measured = await page.evaluate(async (small) => {
      const c = window.c;
      await c.resume();
      const muted = c.createGain();
      muted.gain.value = 0;
      muted.connect(c.destination);
      const outlet = small ? 'phone' : 'speakers',
        voices = small ? 14 : 26;
      const output = new F.OutletStage(c, muted, outlet),
        ears = new F.Ears(c, output.input);
      const space = new F.SoundSpace(c, ears.input, {
        voices: voices + 16,
        loops: voices + 14,
        echo: 'none',
      });
      const mix = new F.ListeningMix(space, { voices, outlet });
      const sound = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const data = sound.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = 0.05 * Math.sin((2 * Math.PI * 330 * i) / data.length);
      for (let i = 0; i < 100; i++)
        mix.add({
          buffer: sound,
          x: (i % 10) * 3 - 15,
          z: Math.floor(i / 10) * 4 - 20,
          loud: 55 + (i % 30),
          loop: true,
          matters: i % 7 === 0 ? 0.8 : 0,
        });
      const living = new F.LivingSound(space, { voices: small ? 6 : 12, seed: 7 });
      for (let i = 0; i < 24; i++) living.place.add(i % 2 ? 'treeFrog' : 'blackbird', i - 12, 1, i % 5);
      living.addFoliage('pine', 3, 4, 9);
      living.addFoliage('grass', 0, 2, 6);
      living.addRoof('water', 0, 0, 4);
      living.addRoof('tin', 4, 2, 3);
      living.addTown(0, -900);
      await living.prepare();
      Object.assign(living.state, { hour: 5.8, sunrise: 6, sunset: 20, warmth: 17, wind: 4, rain: 0.35 });
      const world = F.buildDemoAcousticWorld(),
        room = new F.RoomSoundEngine(c, ears.input),
        objects = new F.MaterialSoundEngine(c, ears.input);
      objects.setOutputProfile(small ? 'speaker' : 'headphones');
      room.setPhoneSpeaker(small);
      const desk = new F.SoundDesk(
        new F.Mixer(c, muted, { channels: { radio: 1, score: 1 } }),
        {},
        F.MUSIC_DESK,
        small ? 'low' : 'high',
      );
      const dt = 1 / 60;
      const cost = [];
      for (let i = -60; i < 480; i++) {
        await new Promise(requestAnimationFrame);
        const x = 8 + 21 * Math.sin(i / 70);
        const start = performance.now();
        space.ear.x = x;
        living.step(dt);
        mix.step(dt);
        ears.step(dt);
        space.frame(dt);
        room.update(F.estimateRoomAcoustics([x, 1.6, 0], [x + 2, 0.6, 1], world));
        if (i % 45 === 0) room.playBallBounce(0.35);
        if (i % 12 === 0)
          objects.trigger({ kind: 'hit', recipeId: i % 24 ? 'steel' : 'glass_clear', size: 'small' });
        desk.step(dt);
        const elapsed = performance.now() - start;
        if (i >= 0) cost.push(elapsed);
      }
      cost.sort((a, b) => a - b);
      const result = {
        frames: cost.length,
        mean: cost.reduce((a, b) => a + b, 0) / cost.length,
        p95: cost[455],
        p99: cost[475],
        max: cost[479],
        playing: mix.playing,
      };
      room.dispose();
      objects.dispose();
      if (c.state !== 'running') throw Error('A client closed the shared audio context');
      await c.close();
      // Compare sample for sample, through the station desk and street send, with no tunnel.
      const render = async (enabled) => {
        const ctx = new OfflineAudioContext(2, 48000, 48000);
        const osc = ctx.createOscillator(),
          street = ctx.createGain();
        osc.connect(street);
        street.connect(ctx.destination);
        const mixer = new F.Mixer(ctx, ctx.destination, { channels: { score: 0.3, radio: 0.42 } });
        osc.connect(mixer.channel('radio'));
        osc.connect(mixer.channel('score'));
        if (enabled) {
          const tunnel = new F.TunnelSound(),
            controls = new F.SoundDesk(mixer, {}, F.MUSIC_DESK, small ? 'low' : 'high');
          for (let i = 0; i < 60; i++) {
            tunnel.step(dt, 0, ctx, street, small);
            controls.step(dt);
          }
        }
        osc.start();
        return ctx.startRendering();
      };
      const dry = await render(false),
        active = await render(true);
      let changed = 0,
        peak = 0;
      for (let ch = 0; ch < 2; ch++) {
        const a = dry.getChannelData(ch),
          b = active.getChannelData(ch);
        for (let i = 0; i < a.length; i++) {
          if (a[i] !== b[i]) changed++;
          peak = Math.max(peak, Math.abs(a[i]));
        }
      }
      // Render the actual rack after the parameter ramps settle. Measure just the tail.
      const wet = {};
      for (const x of [-12.5, 2.5, 18.5, 28.4]) {
        const ctx = new OfflineAudioContext(2, 72000, 48000);
        const fx = new F.RoomReverbEffect(ctx);
        const est = F.estimateRoomAcoustics([x, 1.6, 0], [x + 1, 0.5, 0], world);
        fx.applyEstimate(est);
        const impulse = ctx.createBufferSource();
        impulse.buffer = ctx.createBuffer(1, 128, 48000);
        impulse.buffer.getChannelData(0)[0] = 1;
        impulse.connect(fx.input);
        fx.output.connect(ctx.destination);
        impulse.start(0.45);
        const pcm = (await ctx.startRendering()).getChannelData(0);
        let energy = 0;
        for (let i = 26400; i < pcm.length; i++) energy += pcm[i] ** 2;
        wet[est.zone] = Number((10 * Math.log10(energy)).toFixed(2));
        fx.dispose();
      }
      return { ...result, changed, peak, wet };
    }, small);
    console.log(small ? 'Phone' : 'High', JSON.stringify(measured));
    assert.ok(measured.playing > 0 && measured.peak > 0);
    assert.equal(measured.changed, 0);
    assert.ok(Object.values(measured.wet).every(Number.isFinite));
    assert.ok(measured.wet.tunnel > measured.wet.forest);
    await page.close();
  }
} finally {
  await browser.close();
}
