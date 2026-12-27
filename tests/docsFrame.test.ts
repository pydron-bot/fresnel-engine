/** What docs/guides/frame.md says about steps, pictures, a pause and a jump, with the marble of examples/frame-lab. */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { EngineLoop } from 'fresnel-engine';
import { jumpTo, Marble } from '../examples/frame-lab/marble';

/** Ten seconds at so many pictures a second. */
function play(picturesASecond: number, timeScale = 1) {
  const ball = new Marble(new THREE.Object3D());
  jumpTo(ball, -7);
  const drawn: number[] = [], perPicture: number[] = [], frameMs: number[] = [], dts: number[] = [];
  let steps = 0, last = 0;
  const loop = new EngineLoop({
    onFixedUpdate: (dt) => (ball.step(dt), steps++),
    onRender: (dt, alpha, ms) => {
      ball.draw(alpha);
      drawn.push(ball.mesh.position.x);
      perPicture.push(steps - last);
      last = steps;
      frameMs.push(ms);
      dts.push(dt);
    },
  });
  loop.timeScale = timeScale;
  loop.step(0);
  for (let i = 1; i <= picturesASecond * 10; i++) loop.step((i * 1000) / picturesASecond);
  return { ball, drawn, perPicture: perPicture.slice(2), steps, frameMs: frameMs.at(-1)!, dt: dts.at(-1)! };
}

describe('documentation: how a frame is made', () => {
  it('takes as many steps at every screen speed, down to 12 pictures a second', () => {
    const spread = (rate: number) => [...new Set(play(rate).perPicture)].sort();
    for (const rate of [144, 60, 30, 13]) expect(Math.abs(play(rate).steps - 600), String(rate)).toBeLessThanOrEqual(1);
    expect(spread(144)).toEqual([0, 1]);
    expect(spread(30)).toContain(2);
    expect(play(10).steps).toBe(500); // six are due, five are taken: the game is a sixth slower
  });

  it('moves a ball evenly between steps, and unevenly without', () => {
    const jumps = (values: number[]) => values.slice(6, 40).map((x, i) => x - values[i + 5]);
    const even = jumps(play(144).drawn);
    for (const jump of even) expect(jump).toBeCloseTo(6 / 144, 6);
    const ball = new Marble(new THREE.Object3D());
    jumpTo(ball, -7);
    const at: number[] = [];
    const loop = new EngineLoop({ onFixedUpdate: (dt) => ball.step(dt), onRender: () => (ball.draw(1), at.push(ball.mesh.position.x)) });
    for (let i = 0; i < 40; i++) loop.step((i * 1000) / 144);
    expect(jumps(at).some((jump) => jump === 0)).toBe(true);
    expect(Math.max(...jumps(at))).toBeCloseTo(0.1, 6);
  });

  it('stands still in a pause but goes on drawing, and says the real time of a frame', () => {
    const paused = play(60, 0);
    expect(paused.steps).toBe(0);
    expect(paused.drawn).toHaveLength(601);
    expect(paused.dt).toBe(0);
    expect(paused.frameMs).toBeCloseTo(1000 / 60, 1);
    const slow = play(60, 0.25);
    expect(Math.abs(slow.steps - 150)).toBeLessThanOrEqual(1);
    expect(slow.dt).toBeCloseTo(1 / 240, 6);
    expect(slow.frameMs).toBeCloseTo(1000 / 60, 1);
  });

  it('glides across a jump unless the old place is forgotten', () => {
    const ball = new Marble(new THREE.Object3D());
    ball.step(1 / 60);
    jumpTo(ball, 5);
    ball.draw(0.5);
    expect(ball.mesh.position.x).toBe(5);
  });
});
