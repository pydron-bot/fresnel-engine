import { AnimationClip, type AnimationClipJSON } from 'three';
import { AnimLibrary, Animator, type AnimTest } from '../../../src/animation';
import { humanoidSkeleton } from '../../../src/kits/characters/animatedPerson';
import {
  buildHumanoidClips,
  clipFromPoses,
  humanoidDims,
  HumanoidPoser,
  type PoseKey,
} from '../../../src/assets/humanoid';
import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';

export interface Blend {
  by: string;
  at: [number, string][];
}
export interface PlaneBlend {
  by: [string, string];
  at: [number, number, string][];
}
export function isPlane(blend: Blend | PlaneBlend): blend is PlaneBlend {
  return Array.isArray(blend.by);
}
export interface State {
  motion: string | Blend | PlaneBlend | null;
  next?: string;
  fade?: number;
}
export interface Link {
  from: string;
  to: string;
  when: Record<string, AnimTest>;
  fade: number;
}
export interface Layer {
  name: string;
  start: string;
  states: Record<string, State>;
  transitions: Link[];
  weight?: number;
  bones?: string[];
  add?: boolean;
}
export interface MotionFile {
  format: 'fresnel-motion-v1';
  params: Record<string, number | boolean>;
  layers: Layer[];
  clips: AnimationClipJSON[];
}

export const dims = humanoidDims();
export const skeleton = humanoidSkeleton(dims);
export const seatHeight = 0.47;
export function walkingGraph(): MotionFile {
  return {
    format: 'fresnel-motion-v1',
    params: { speed: 0, seated: false },
    clips: [],
    layers: [
      {
        name: 'Body',
        start: 'Stride',
        states: {
          Stride: {
            motion: {
              by: 'speed',
              at: [
                [0, 'Idle'],
                [1.6, 'Walk'],
                [5.5, 'Run'],
              ],
            },
          },
          Lower: { motion: 'Sit down', next: 'Rest', fade: 0.12 },
          Rest: { motion: 'Seated' },
          Rise: { motion: 'Stand up', next: 'Stride', fade: 0.15 },
        },
        transitions: [
          { from: 'Stride', to: 'Lower', when: { seated: true }, fade: 0.18 },
          { from: 'Rest', to: 'Rise', when: { seated: false }, fade: 0.12 },
        ],
      },
    ],
  };
}

// Keep one standing origin for all four states. The hips ease back while the feet stay on the path.
export const stance = 0.41;
function sitClips() {
  const poser = new HumanoidPoser(dims, []);
  function pose(drop: number, lean: number, reach: number): PoseKey {
    const hip = dims.hipY - (dims.hipY - seatHeight - 0.082) * drop;
    return {
      root: [0, hip - dims.hipY, -stance * drop],
      rot: { spine: [lean, 0, 0], chest: [lean * 0.55, 0, 0], head: [-lean, 0, 0] },
      ik: {
        legL: { target: [0.128, dims.ankle, 0.435 - stance], pole: [0.18, 0.1, 1], end: [0, 0, 0] },
        legR: { target: [-0.128, dims.ankle, 0.462 - stance], pole: [-0.18, 0.1, 1], end: [0, 0, 0] },
        armL: {
          target: [0.19, hip - 0.06 + 0.18 * drop + 0.07 * reach, 0.48 - stance - 0.2 * drop + 0.18 * reach],
          pole: [0.62, -0.65, -0.4],
        },
        armR: {
          target: [-0.19, hip - 0.06 + 0.18 * drop + 0.07 * reach, 0.45 - stance - 0.2 * drop + 0.18 * reach],
          pole: [-0.62, -0.65, -0.4],
        },
      },
    };
  }
  const frames = [0, 5, 12, 19, 24, 30],
    keys = [
      pose(0, 1, 0),
      pose(0.07, 11, 0.45),
      pose(0.49, 19, 1),
      pose(0.91, 12, 0.3),
      pose(1, 5, 0),
      pose(1, 2, 0),
    ].map((k) => poser.pose(k));
  return [
    clipFromPoses('Sit down', 30, frames, keys),
    clipFromPoses(
      'Stand up',
      30,
      frames.map((_, i) => 30 - frames[frames.length - 1 - i]),
      keys.slice().reverse(),
    ),
    clipFromPoses('Seated', 30, [0, 36, 72], [keys[5], poser.pose(pose(1, 3.4, 0)), keys[5]]),
  ];
}

let standard: AnimationClip[] | undefined, common: AnimLibrary | undefined;
export function motions(file: MotionFile) {
  if (!file.clips.length && common) return common;
  standard ??= [...buildHumanoidClips(dims, []), ...sitClips()];
  const library = new AnimLibrary(skeleton, standard, {
    Walk: { speed: 1.6 },
    Run: { speed: 5.5 },
    'Sit down': { loop: false },
    'Stand up': { loop: false },
  });
  if (!file.clips.length) common = library;
  for (const data of file.clips) {
    if (!data.name || library.has(data.name)) throw Error('Give each imported clip a distinct name.');
    if (
      !data.tracks.length ||
      data.tracks.length > 2 * skeleton.size ||
      !(data.duration > 0 && data.duration <= 120)
    )
      throw Error('Choose a clip up to two minutes long with tracks for the character.');
    const clip = AnimationClip.parse(data);
    for (const t of clip.tracks) {
      const [bone, key] = t.name.split('.');
      if (skeleton.indexOf(bone) < 0 || !['quaternion', 'position'].includes(key) || !t.validate())
        throw Error('Check the track ' + t.name + '.');
    }
    library.add(clip);
  }
  return library;
}

export function checkMotion(raw: unknown): asserts raw is MotionFile {
  const f = raw as MotionFile;
  if (
    f?.format !== 'fresnel-motion-v1' ||
    !Array.isArray(f.clips) ||
    !Array.isArray(f.layers) ||
    !f.layers.length ||
    !f.params
  )
    throw Error('Choose a version 1 motion graph with a body layer.');
  if (f.layers.length > 16 || f.clips.length > 64 || Object.keys(f.params).length > 64)
    throw Error('Keep a graph to 16 layers, 64 clips and 64 parameters.');
  const library = motions(f);
  const name = (key: string) => {
    if (!key.trim() || key.length > 64 || Object.hasOwn(Object.prototype, key) || key === '*')
      throw Error('Use a short, distinct name.');
  };
  for (const [k, v] of Object.entries(f.params)) {
    name(k);
    if (typeof v !== 'boolean' && !Number.isFinite(v)) throw Error(k + ' needs a number or switch.');
  }
  if (
    ('speed' in f.params && typeof f.params.speed !== 'number') ||
    ('seated' in f.params && typeof f.params.seated !== 'boolean')
  )
    throw Error('Speed is a number and seated is a switch.');
  for (const l of f.layers) {
    name(l.name);
    if (
      !Array.isArray(l.transitions) ||
      !l.states ||
      Object.keys(l.states).length > 128 ||
      l.transitions.length > 512
    )
      throw Error('A layer takes up to 128 states and 512 transitions.');
    for (const [key, state] of Object.entries(l.states)) {
      name(key);
      const m = state.motion;
      if (m === null) continue;
      const clips: string[] = [];
      if (typeof m === 'string') clips.push(m);
      else {
        const axes = isPlane(m) ? m.by : [m.by];
        if (
          axes.length !== (isPlane(m) ? 2 : 1) ||
          new Set(axes).size !== axes.length ||
          axes.some((k) => typeof k !== 'string' || typeof f.params[k] !== 'number')
        )
          throw Error('Choose a different number for each blend axis.');
        if (!Array.isArray(m.at) || !m.at.length || m.at.length > 32)
          throw Error('Choose one to 32 clips to blend.');
        for (const row of m.at) {
          if (
            !Array.isArray(row) ||
            row.length !== axes.length + 1 ||
            !row.slice(0, axes.length).every(Number.isFinite) ||
            typeof row[axes.length] !== 'string'
          )
            throw Error('Each clip needs one coordinate per axis.');
          clips.push(row[axes.length] as string);
        }
      }
      for (const clip of clips)
        if (!library.has(clip)) throw Error(l.name + ' / ' + key + ' needs the missing clip “' + clip + '”.');
    }
    for (const t of l.transitions)
      if (
        typeof t.from !== 'string' ||
        !t.when ||
        !Object.keys(t.when).length ||
        !Number.isFinite(t.fade) ||
        t.fade < 0
      )
        throw Error('Choose a condition and a fade of zero seconds or more.');
  }
  new Animator(library, f);
}

/** Unreachable states are useful work in progress, so they are warnings. */
export function isolated(f: MotionFile) {
  const messages: string[] = [];
  for (const l of f.layers) {
    const reached = new Set([l.start]);
    for (const k of reached) {
      const next = l.states[k]?.next;
      if (next) reached.add(next);
      for (const t of l.transitions) if (t.from === k || t.from === '*') reached.add(t.to);
    }
    for (const key of Object.keys(l.states))
      if (!reached.has(key))
        messages.push(
          'No path reaches “' + key + '” in ' + l.name + '. Add a transition or make it the start.',
        );
  }
  return messages;
}
export const motionKind: ProjectDocumentKind = {
  kind: 'motion',
  folder: 'Motion',
  extension: 'motion.json',
  label: 'motion graph',
  check: checkMotion,
  describe: (d: MotionFile) =>
    d.layers.reduce((n, l) => n + Object.keys(l.states).length, 0) +
    ' states · ' +
    d.layers.length +
    ' layers',
};
