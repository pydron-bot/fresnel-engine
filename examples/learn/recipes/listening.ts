import { SoundSpace } from 'fresnel-engine';
import { Ears, ListeningMix } from 'fresnel-engine/experimental';

/** Thirty fans and a phone: how much louder than all of them together the phone is heard, in dB, if it matters and if not. And a blast. */
export async function aPhoneInTheNoise() {
  const context = new OfflineAudioContext(2, 48000 * 3, 48000), ears = new Ears(context, context.destination), space = new SoundSpace(context, ears.input, { voices: 12, loops: 12 });
  const mix = new ListeningMix(space, { voices: 10 }), noise = context.createBuffer(1, 48000, 48000), bell = context.createBuffer(1, 48000, 48000);
  noise.copyToChannel(Float32Array.from({ length: 48000 }, () => Math.random() * 0.4 - 0.2), 0);
  bell.copyToChannel(Float32Array.from({ length: 48000 }, (_, i) => 0.4 * Math.sin(i * 0.19)), 0);
  mix.onLoud = (level, at) => ears.hit(level, at);
  const fans = Array.from({ length: 30 }, (_, i) => mix.add({ buffer: noise, x: Math.cos(i) * 9, z: Math.sin(i) * 9, loud: 64, loop: true }));
  const phone = mix.add({ buffer: bell, x: 6, z: 4, loud: 60, loop: true }), over = () => Math.round(phone.out - 10 * Math.log10(fans.reduce((sum, fan) => sum + 10 ** (fan.out / 10), 0)));
  const heard = { asIs: 0, noticed: 0, hurt: 0 };
  for (let k = 1; k < 59; k++) {
    void context.suspend(k * 0.05).then(() => {
      if (k === 20) { heard.asIs = over(); phone.matters = 0.9; }
      if (k === 40) { heard.noticed = over(); mix.add({ buffer: noise, x: 5, z: 0, loud: 140, matters: 1 }); }
      mix.step(0.05);
      ears.step(0.05);
      space.frame(0.05);
      heard.hurt = Math.max(heard.hurt, +ears.hurt.toFixed(2));
      void context.resume();
    });
  }
  await context.startRendering();
  mix.dispose();
  ears.dispose();
  return heard;
}
