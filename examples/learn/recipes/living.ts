import { SoundSpace } from 'fresnel-engine';
import { LivingSound } from 'fresnel-engine/experimental';

/** Who is heard by a pond on a warm night, and who once somebody has run past. */
export async function nightByAPond() {
  const context = new OfflineAudioContext(2, 48000 * 12, 48000), space = new SoundSpace(context, context.destination), living = new LivingSound(space, { voices: 6, seed: 4 });
  for (let i = 0; i < 5; i++) living.place.add(i % 2 ? 'pondFrog' : 'treeFrog', Math.cos(i * 1.3) * 9, 0.2, Math.sin(i * 1.3) * 9);
  living.place.add('owl', 60, 8, -40);
  living.addFoliage('reeds', 0, 6, 5);
  Object.assign(living.state, { hour: 23, warmth: 19, wind: 1.5, rain: 0 });
  await living.prepare();
  const heard = { before: 0, after: 0 };
  living.onCall = () => { heard[context.currentTime < 6 ? 'before' : 'after']++; };
  for (let t = 0.05; t < 11.9; t += 0.05) void context.suspend(t).then(() => { space.ear.vx = t > 6 ? 5 : 0; living.step(0.05); space.frame(0.05); void context.resume(); });
  await context.startRendering();
  living.dispose();
  return heard;
}
