import { Quaternion, Vector3 } from 'three';
import { boardClips, filmClips } from '../../examples/curbside-city/people/doors';
import film from '../../examples/curbside-city/people/boardFromVideo.json';
import { bodySkeleton } from '../../examples/curbside-city/people/skeleton';
import { HumanoidPuppet, HumanoidStance, HumanoidSwimmer } from '../../src/assets/humanoid/index';
import { HumanoidMove, HumanoidFrame } from '../../src/assets/humanoid/moves';
import { haulOut, stepOver, stepUp, dropIntoWater } from '../../src/assets/humanoid/climb';
import { player, rig } from './move-file.mjs';

function water(body, name) {
  const puppet = new HumanoidPuppet(body.bone('root')), pose = new HumanoidStance();
  const dt = 1 / 60;
  if (name === 'Swim' || name === 'Tread') {
    const speed = name === 'Swim' ? 2 : 0;
    const swim = new HumanoidSwimmer(puppet);
    const sample = delta => {
      swim.pose(delta, 0, 0, 0, 0, speed, 0, pose);
      puppet.pose(pose, delta);
    };
    let last = 0;
    return { duration: 1 / (0.42 + 0.28 * speed), at(t) {
      // Calibrate against bind, not the first stroke. Warm up only after the rig was measured.
      if (t === 0) for (let i = 0; i < 360; i++) sample(dt);
      sample(t - last);
      last = t;
    } };
  }

  // Freeze a boat's frames for one take. Runtime hull heights and wave motion are not animation data.
  const frame = y => new HumanoidFrame().set(new Vector3(0, y, 0), new Quaternion());
  const move = new HumanoidMove(), style = { tempo: 1.35, breath: 0 };
  const rail = { on: 'rail', water: 'water', floor: 0.38, top: 0.16, radius: 0.08,
    grips: { L: [0.25, 0.1, -0.1], R: [-0.25, 0.1, -0.1] } };
  const frames = { rail: frame(0), water: frame(-rail.floor), edge: frame(0), quay: frame(0.4) };
  if (name === 'HaulOut') haulOut(move, 0, puppet, rail, style);
  if (name === 'StepUp') {
    move.body(0, 'edge', [0, puppet.hipHeight * 0.95, 0], [3, 0, 0]).back(0, [3, 0, 0]);
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      move.foot(side, 0, 'edge', [0.1 * s, 0, 0], { hold: 1 });
      move.hand(side, 0, 'chest', [0.3 * s, -0.3, 0.1]);
    }
    stepUp(move, 0.12, puppet, { on: 'rail', top: 0, radius: 0.05 },
      { on: 'quay', tread: [0, -0.2, -0.06] }, style);
  }
  if (name === 'StepOver' || name === 'StepUp') frames.edge.matrix.elements[14] = -0.47;
  if (name === 'StepOver') stepOver(move, 0, puppet, rail, 'edge', style);
  if (name === 'Overboard') dropIntoWater(move, 0, puppet, 'edge', 'water', rail.floor, style);
  return { duration: move.seconds, at(t) { move.sample(t, frames, puppet, pose); puppet.pose(pose, dt); } };
}

function filmed(body, clip) {
  const sample = player(body.root, clip), sign = clip.name.endsWith('Left') ? 1 : -1;
  const seat = clip.name.includes('Low') ? film.low.seat : film.seat;
  return t => {
    sample(t);
    const u = t / clip.duration, f = Math.min(1, Math.max(0, (u - 0.3) / 0.2));
    const i = u * (film.way.length - 1), j = Math.min(film.way.length - 2, Math.floor(i));
    const at = k => film.way[j][k] + (i - j) * (film.way[j + 1][k] - film.way[j][k]);
    body.bone('root').position.set(sign * at(0), (seat - 0.5) * f * f * (3 - 2 * f), at(2));
  };
}

export function* bank(file) {
  const rest = rig(file), skeleton = bodySkeleton(rest.root);
  const boards = boardClips(skeleton), clips = file.doc.animations.map(rest.clip);
  const get = name => clips.find(c => c.name === name);
  for (const clip of [...clips, ...boards, ...filmClips(skeleton)]) {
    const body = rig(file), { name, duration } = clip;
    const at = name.startsWith('Film') ? filmed(body, clip) : player(body.root, clip);
    yield { body, name, duration, at };
  }
  for (const clip of boards) {
    const body = rig(file), play = player(body.root, clip);
    yield { body, name: clip.name.replace('Board', 'Exit'), duration: clip.duration, at: t => play(clip.duration - t) };
  }
  for (const name of ['Swim', 'Tread', 'HaulOut', 'StepUp', 'StepOver', 'Overboard']) {
    const body = rig(file);
    yield { body, name, ...water(body, name) };
  }
  const air = rig(file), run = get('Run'), stride = player(air.root, run);
  yield { body: air, name: 'Air', duration: run.duration / 0.3, at: t => stride(t * 0.3) };

  // Extra examples composed from the same bones. The game has a kneel, no escort clip.
  const led = rig(file), walk = player(led.root, get('Walk'));
  const raised = get('Arrested').clone();
  raised.tracks = raised.tracks.filter(track => /Arm|hand/.test(track.name));
  const arms = player(led.root, raised);
  yield { body: led, name: 'Escort', duration: 1, at(t) { walk(t); arms(t); } };
  for (const name of ['Sit', 'Steer']) {
    const body = rig(file), sit = player(body.root, boards[0]);
    yield { body, name, duration: 2, at: () => sit(boards[0].duration) };
  }
}
