import { describe, expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { DirectorStage } from '../examples/studio/director/stage';
import { example } from '../examples/studio/director/sample';
import { DirectorRun, readDirector, type DirectorFrame } from '../src/experimental/director';
import { sampleSequence, type DirectorSequence } from '../src/experimental/directorSequence';

/** Everything that decides the picture: the lens and where every part of the cast stands. */
function picture(scene: T.Scene, camera: T.PerspectiveCamera) {
  scene.updateMatrixWorld(true);
  const parts: number[][] = [[camera.fov, ...camera.matrixWorld.elements]];
  scene.traverse((o) => parts.push(o.matrixWorld.elements.slice()));
  return parts;
}
/** A slope, so that heights take part. */
const ground = (x: number, z: number) => 0.1 * x - 0.05 * z;
const marks = [0.4, 1.55, 2.79, 3, 3.1, 4.95, 6];

function stage() {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera();
  const cast = new DirectorStage(scene, camera);
  return {
    at(sequence: DirectorSequence, seconds: number) {
      cast.show(sequence, seconds, ground);
      return picture(scene, camera);
    },
    dispose: () => cast.dispose(),
  };
}

/** Play a take from the start with these frame lengths, over and over, and keep the picture at each mark. */
function play(sequence: DirectorSequence, frames: number[], on = stage()) {
  const seen: number[][][] = [];
  let time = 0;
  for (let i = 0; seen.length < marks.length; i++) {
    const next = Math.min(time + frames[i % frames.length], marks[seen.length]);
    on.at(sequence, next);
    if (next === marks[seen.length]) seen.push(on.at(sequence, next));
    time = next;
  }
  return seen;
}

describe('playing a take', () => {
  const sequence = sampleSequence(12, -30);
  it('shows the same picture at the same moment whatever the frame rate', () => {
    const smooth = play(sequence, [1 / 60]);
    // The whole cast moved: this is not one still compared with itself.
    for (let i = 1; i < smooth.length; i++) expect(smooth[i]).not.toEqual(smooth[i - 1]);
    expect(play(sequence, [1 / 30])).toEqual(smooth);
    // A phone that stalls for a third of a second, then catches up.
    expect(play(sequence, [1 / 60, 1 / 25, 0.33, 1 / 120])).toEqual(smooth);
  });
  it('plays again, and backwards, on the same stage', () => {
    const on = stage();
    const first = play(sequence, [1 / 60], on);
    expect(play(sequence, [1 / 45], on)).toEqual(first);
    for (let i = marks.length - 1; i >= 0; i--) expect(on.at(sequence, marks[i]), `back at ${marks[i]} s`).toEqual(first[i]);
    on.dispose();
    // A stage used before leaves nothing behind for the next take.
    expect(play(sequence, [1 / 60], on)).toEqual(first);
  });
  it('survives publishing: a take that was saved and opened plays the same', () => {
    const project = example();
    const opened = readDirector(JSON.stringify(project));
    expect(play(opened.missions[0].sequence!, [1 / 60])).toEqual(play(project.missions[0].sequence!, [1 / 60]));
  });
});

describe('replaying a drive', () => {
  /** The courier route, driven: past the first marker, then slowing down and stopping on the second. */
  const drive = (t: number): DirectorFrame => ({
    x: Math.min(75, Math.max(0, (t - 1) * 15)),
    z: 6,
    driving: true,
    speed: t < 6 ? 15 : 0,
    stars: 0,
    wrecked: false,
    dead: false,
  });
  function run(frames: number[], until = 12) {
    const mission = new DirectorRun(example().missions[0]);
    const log: { index: number; at: number }[] = [];
    for (let time = 0, i = 0; time < until; i++) {
      const dt = frames[i % frames.length];
      time += dt;
      const { index } = mission;
      mission.step(dt, drive(time));
      if (mission.index !== index) log.push({ index: mission.index, at: time });
    }
    return { log, reward: mission.reward, failure: mission.failure };
  }
  it('reaches the same markers at the same moments every time', () => {
    const first = run([1 / 60, 1 / 48, 1 / 30]);
    expect(first).toMatchObject({ reward: 250, failure: '', log: [{ index: 1 }, { index: 2 }] });
    expect(run([1 / 60, 1 / 48, 1 / 30])).toEqual(first);
  });
  it('is not decided by the frame rate', () => {
    const [fast, slow] = [run([1 / 120]), run([1 / 20])];
    expect(slow.reward).toBe(fast.reward);
    // The hold is counted in whole frames: within two of the slow run's.
    slow.log.forEach(({ index, at }, i) => {
      expect(index).toBe(fast.log[i].index);
      expect(Math.abs(at - fast.log[i].at)).toBeLessThan(0.11);
    });
  });
});
