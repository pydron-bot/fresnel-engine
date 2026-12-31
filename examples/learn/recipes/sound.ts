import { Compressor, Equalizer, Limiter, Mixer, Reverb, SoundDesk, SOUND_CHAINS, SoundMeter } from 'fresnel-engine';

/** Louder than -100 dB? The mean of the first channel, in dB. */
const loud = (b: AudioBuffer): number => +(10 * Math.log10(b.getChannelData(0).reduce((s, v) => s + v * v, 0) / b.length + 1e-10)).toFixed(1);

/** An engine and music through a desk: less drone, the music makes room, one hall for both, and nothing over -1 dB. */
export async function mixOfTwo() {
  const context = new OfflineAudioContext(2, 48000, 48000), mixer = new Mixer(context, context.destination, { channels: { score: { into: 'music' }, engine: 1 }, groups: { music: 0.8, hall: 1 } });
  mixer.rackOf('engine').add(new Equalizer(context, [{ kind: 'low cut', hz: 45, slope: 24 }, { kind: 'bell', hz: 320, gain: -5 }]));
  mixer.rackOf('music').add(new Compressor(context, { threshold: -30, ratio: 4, release: 0.35, side: mixer.tap('engine') }));
  mixer.rackOf('hall').add(new Reverb(context, { seconds: 1.2, mix: 1 }));
  mixer.setSend('score', 'hall', 0.3);
  mixer.rack.add(new Limiter(context, { gain: 4, ceiling: -1 }));
  for (const [hz, to] of [[90, 'engine'], [440, 'score']] as const) { const tone = new OscillatorNode(context, { type: 'sawtooth', frequency: hz }); tone.connect(mixer.channel(to)); tone.start(); }
  const heard = await context.startRendering();
  return { loud: loud(heard), peak: +heard.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0).toFixed(2) };
}

/** The desk as data: into a tunnel and out again, softly. */
export async function intoTheTunnel() {
  const context = new OfflineAudioContext(2, 48000 * 2, 48000), mixer = new Mixer(context, context.destination, { channels: { engine: 1, rain: 0.6 } });
  const desk = new SoundDesk(mixer, {}, { tunnel: { strips: { engine: { rack: SOUND_CHAINS.tunnel }, rain: { volume: 0 } } } }, 'low'), meter = new SoundMeter(context, mixer.output), tone = new OscillatorNode(context, { frequency: 200 });
  tone.connect(mixer.channel('engine'));
  tone.start();
  desk.go('tunnel', 0.5);
  const heard = await context.startRendering(), result = { loud: loud(heard), effects: SOUND_CHAINS.tunnel.length };
  meter.dispose();
  return result;
}
