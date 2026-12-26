/** Run by `soundSpace.test.ts` in a process of its own: what a frame of `SoundSpace` with sixteen moving sounds leaves behind, in bytes, and how long it takes. */
import { CollisionWorld, SoundSpace } from '../../src/index';

const param = () => ({ value: 0, automationRate: 'a-rate', setTargetAtTime() {}, cancelScheduledValues() {} });
const node = () => ({ connect: (n: unknown) => n, disconnect() {}, gain: param(), frequency: param(), pan: param(), type: '' });
const ctx = { currentTime: 0, sampleRate: 48000, createGain: node, createBiquadFilter: node, createStereoPanner: node };
const town = new CollisionWorld(24);
for (let i = 0; i < 400; i++) town.addOrientedBox('h' + i, (i % 20) * 30 - 300, Math.floor(i / 20) * 30 - 300, 12, 14, i, 'house', 8);
const TAGS = ['house'];
const walls = { blocked: (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => town.blocks(ax, ay, az, bx, by, bz, TAGS, 2.5) };
const space = new SoundSpace(ctx as unknown as BaseAudioContext, node() as unknown as AudioNode, { walls, voices: 16, loops: 16 });
space.ear.y = 1.6;
const sounds = Array.from({ length: 16 }, (_, i) => {
  const s = space.place({ x: 10 + i * 4, z: i, vx: 0, vz: 0, far: 400, loop: true })!;
  s.pitch(param() as unknown as AudioParam, 1);
  return s;
});
const frames = (n: number): void => {
  for (let f = 0; f < n; f++) {
    ctx.currentTime += 1 / 60;
    space.ear.x = Math.sin(f / 200) * 50;
    for (let i = 0; i < sounds.length; i++) sounds[i].move(Math.sin(f / 90 + i) * 60, 1.6, Math.cos(f / 70 + i) * 60, 12, -7);
    space.frame(1 / 60);
  }
};
frames(20_000);
const { gc } = globalThis as unknown as { gc(): void };
gc();
const N = 50_000, before = process.memoryUsage().heapUsed, from = performance.now();
frames(N);
const took = performance.now() - from;
console.log(JSON.stringify({ bytes: (process.memoryUsage().heapUsed - before) / N, ms: took / N }));
