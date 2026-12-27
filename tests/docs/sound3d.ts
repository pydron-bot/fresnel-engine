/**
 * Compiled documentation snippets — 3D sound (`docs/GUIDE.md` §8, "3D sound").
 * Typechecked by `npm run typecheck` and `tests/docsSnippets.test.ts`.
 */
import { SoundKit, SoundSpace, WeatherSound, WideSound, type CollisionWorld } from 'fresnel-engine';

interface Car { id: string; x: number; z: number; vx: number; vz: number }

/** §8 — sounds with a place, walls that muffle them, and a coast. */
export function snippetSound3d(context: AudioContext, output: AudioNode, city: CollisionWorld, car: Car, camera: { x: number; y: number; z: number; dirX: number; dirZ: number }, isSea: (x: number, z: number) => number) {
  const kit = new SoundKit({ siren: { near: 14, far: 230 }, horn: { near: 9, far: 120 }, sea: {} }, Math.random, {
    voices: 24, // sounds at once; the least audible goes first
    walls: { blocked: (ax, ay, az, bx, by, bz) => city.blocks(ax, ay, az, bx, by, bz, ['building'], 2.5) },
  });
  const coast = new WideSound([12, 32, 60], [0.16, 0.1, 0.05]); // looks for the sea this far out, m
  const siren = { x: 0, z: 0, vx: 0, vz: 0 };
  function eachFrame(dt: number) {
    Object.assign(kit.ear, camera);
    kit.step(context, output, dt); // null, null, 0 while paused or muted: everything fades out
    siren.x = car.x;
    siren.z = car.z;
    siren.vx = car.vx; // m/s; its pitch falls as it passes
    siren.vz = car.vz;
    kit.loop(car.id, 'siren', siren); // for as long as you call it
    coast.look(kit.ear, isSea, kit.options.walls ?? null);
    kit.wide('sea', 'sea', coast);
    kit.space?.room(0.2 * kit.space.enclosed); // a small echo between walls
  }
  return eachFrame;
}

/** §8 — the same for sounds a game makes itself. */
export function snippetPlaced(context: AudioContext, space: SoundSpace) {
  const hum = context.createOscillator();
  const placed = space.place({ x: 10, z: -4, loop: true, near: 5, far: 60 });
  // null: too far to hear, or louder sounds have all the voices
  if (placed) hum.connect(placed.input);
  hum.start();
  placed?.move(12, NaN, -4); // every frame while it moves. NaN: at the ear's height
}

/** §8 — the wind from its side, and thunder where it struck. */
export function snippetWeather3d(context: AudioContext, output: AudioNode, space: SoundSpace) {
  const wind = new WideSound();
  wind.level = 1;
  wind.side = 0.5;
  const weather = new WeatherSound(context, output, 1, space.wide(wind).inputs);
  return (distance: number, x: number, z: number) => {
    const strike = space.place({ x, z, near: distance, far: distance * 4 });
    if (strike && weather.thunder(distance, undefined, strike) < 0) strike.release(0);
  };
}
