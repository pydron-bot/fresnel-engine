import * as f from 'fresnel-engine';

/** Listen halfway through a tone, then measure the cost of the same equalizer on this device. */
export async function toneCheck() {
  const c = new OfflineAudioContext(2, 24000, 48000);
  const tone = c.createOscillator();
  const volume = c.createGain();
  f.glide(volume.gain, 0.1, c);
  const bands: f.EqualizerBand[] = [{ kind: 'bell', hz: 440, gain: -6, q: 1 }];
  const eq = new f.Equalizer(c, bands);
  tone.connect(volume).connect(eq.input);
  eq.output.connect(c.destination);
  const meter = new f.SoundMeter(c, eq.output);
  try {
    tone.start();
    const pause = c.suspend(0.25);
    const file = c.startRendering();
    await pause;
    const { level, peak } = meter.read();
    await c.resume();
    await file;
    const coreShare = await f.measureSoundCost((ctx) => new f.Equalizer(ctx, bands), 1);
    return { level, peak, coreShare };
  } finally {
    meter.dispose();
    eq.dispose();
    volume.disconnect();
    tone.disconnect();
  }
}

/** Compare treatments on the same short pluck. Each rack owns and releases its effects. */
export async function pluckRack() {
  const recipes = {
    voice: (c: BaseAudioContext) => [new f.Gate(c), new f.Compressor(c, { ratio: 3 }), new f.Limiter(c)],
    drums: (c: BaseAudioContext) => [
      new f.Expander(c),
      new f.TransientShaper(c, { attack: 3 }),
      new f.ThreeBands(c),
    ],
    hall: (c: BaseAudioContext) => [
      new f.Delay(c, { seconds: 0.18, again: 0.3 }),
      new f.Reverb(c, { seconds: 0.6, mix: 0.25 }),
      new f.StereoWidth(c, { width: 1.2 }),
    ],
    tape: (c: BaseAudioContext) => [new f.Drive(c, { drive: 6 }), new f.Tape(c), new f.Chorus(c)],
    arcade: (c: BaseAudioContext) => [
      new f.PitchShift(c, { semitones: 7 }),
      new f.Crusher(c, { bits: 6 }),
      new f.Sweep(c),
    ],
    pulse: (c: BaseAudioContext) => [new f.Flanger(c), new f.Phaser(c), new f.Tremolo(c, { hz: 5 })],
  };
  const peak: Record<string, number> = {};
  for (const [name, make] of Object.entries(recipes)) {
    const c = new OfflineAudioContext(2, 48000, 48000);
    const tone = c.createOscillator();
    tone.type = 'triangle';
    const pluck = c.createGain();
    pluck.gain.setValueAtTime(0.25, 0).exponentialRampToValueAtTime(0.0001, 0.35);
    tone.connect(pluck);
    const rack = new f.Rack(c, pluck, c.destination);
    try {
      const effects = make(c);
      for (const effect of effects) rack.add(effect);
      for (const effect of effects)
        if ('ready' in effect && !(await effect.ready)) throw Error('This rack needs AudioWorklet.');
      tone.start();
      const file = await c.startRendering();
      peak[name] = file.getChannelData(0).reduce((top, v) => Math.max(top, Math.abs(v)), 0);
      if (!(peak[name] > 0)) throw Error('No signal through ' + name);
    } finally {
      rack.dispose();
      tone.disconnect();
    }
  }
  return peak;
}
