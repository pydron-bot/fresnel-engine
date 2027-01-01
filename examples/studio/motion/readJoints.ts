import { AnimationClip, Matrix4, Quaternion, Vector3, type AnimationClipJSON } from 'three';
import { ANIM_STRIDE, AnimLibrary } from '../../../src/animation';
import { sampleMotion } from '../../../src/animation/motion';
import { aimBone, HUMANOID_BONES, HumanoidPoser, setWorldQuat, type HumanoidBone } from '../../../src/assets/humanoid';
import { bridgeLowVis, oneEuro1D, type MediaPipeClipJSON } from '../../../scripts/video-motion/convert';
import { dims, skeleton } from './document';
import type { Take } from './take';

const rows = 3600;
function count(n: number, fps: number) {
  if (!Number.isFinite(fps) || fps < 1 || fps > 240) throw Error('Use a frame rate from 1 to 240.');
  if (n < 2 || n > rows || (n - 1) / fps > 120) throw Error('Choose 2 to 3,600 frames, at most two minutes.');
}
function numbers(v: unknown, size: number, limit = 100): v is number[] {
  return Array.isArray(v) && v.length === size && v.every((x) => Number.isFinite(x) && Math.abs(x) <= limit);
}

function trackTake(clip: AnimationClipJSON): Take {
  if (
    !clip ||
    typeof clip.name !== 'string' ||
    !Array.isArray(clip.tracks) ||
    !clip.tracks.length ||
    clip.tracks.length > 2 * skeleton.size ||
    !Number.isFinite(clip.duration) ||
    clip.duration <= 0 ||
    clip.duration > 120
  )
    throw Error('Choose a humanoid clip up to two minutes long.');
  const seen = new Set<string>();
  let frames = 2;
  for (const track of clip.tracks) {
    const [bone, kind] = track.name.split('.');
    const q = kind === 'quaternion';
    const n = track.times.length;
    if (
      track.name !== bone + '.' + kind ||
      skeleton.indexOf(bone) < 0 ||
      seen.has(track.name) ||
      (!q && kind !== 'position') ||
      track.type !== (q ? 'quaternion' : 'vector') ||
      !n ||
      n > rows ||
      !numbers(track.times, n, 121) ||
      !numbers(track.values, n * (q ? 4 : 3)) ||
      track.times.some((v, i) => v < 0 || v > clip.duration + 0.001 || (i > 0 && v <= track.times[i - 1]))
    )
      throw Error('Check humanoid track ' + track.name + '.');
    if (q)
      for (let j = 0; j < n; j++)
        if (Math.abs(new Quaternion().fromArray(track.values, j * 4).length() - 1) > 0.02)
          throw Error('Invalid joint rotation.');
    seen.add(track.name);
    frames = Math.max(frames, n);
  }
  // Video converters use evenly spaced keys, with seconds rounded to four decimals.
  const fps = (frames - 1) / clip.duration;
  count(frames, fps);
  const source = new AnimLibrary(skeleton, [AnimationClip.parse(clip)]).get(clip.name);
  const poses = Array.from({ length: frames }, (_, i) => {
    const pose = skeleton.rest.slice();
    sampleMotion(skeleton, source, i / (frames - 1), pose);
    return pose;
  });
  return { name: clip.name, fps, poses };
}

type CarPath = {
  fps?: number;
  kind?: string;
  way: number[][];
  turns: Record<string, number[]>;
  low?: { hips: number[]; turns: Record<string, number[]> };
};
function cabin(file: CarPath, low = false): Take {
  const fps = file.fps ?? 24;
  count(file.way.length, fps);
  if (low && !numbers(file.low?.hips, file.way.length)) throw Error('Missing low seat heights.');
  const turns = low ? { ...file.turns, ...file.low?.turns } : file.turns;
  for (const key of HUMANOID_BONES)
    if (key !== 'root' && !numbers(turns?.[key], file.way.length * 4, 1.01))
      throw Error('Missing or invalid rotations for ' + key + '.');
  const poses = file.way.map((v, i) => {
    if (!numbers(v, 3)) throw Error('Check seat position at frame ' + i + '.');
    const pose = skeleton.rest.slice();
    const at = (key: string) => skeleton.indexOf(key) * ANIM_STRIDE;
    pose.set([v[0], 0, v[2]], at('root'));
    pose[at('hips') + 1] = low ? file.low!.hips[i] : v[1];
    for (const key of HUMANOID_BONES)
      if (key !== 'root') {
        const q = new Quaternion().fromArray(turns[key], i * 4);
        if (Math.abs(1 - q.length()) > 0.02) throw Error('Bad ' + key + ' rotation at frame ' + i + '.');
        q.normalize().toArray(pose, at(key) + 3);
      }
    return pose;
  });
  const name = file.kind === 'board-van' ? 'Board van' : file.kind === 'exit-low-car' ? 'Exit car' : 'Enter car';
  return { name: name + (low ? ' · low seat' : ''), fps, poses };
}

type Joints = Partial<Record<HumanoidBone, Vector3>>;
function points(frames: Joints[], fps: number, name: string, grounded = false): Take {
  const poser = new HumanoidPoser(dims);
  const b = poser.rig.bones;
  const bones = skeleton.bind(poser.rig.root);
  const poses = frames.map((row, i) => {
    poser.apply({});
    const point = (key: HumanoidBone) => {
      const p = row[key];
      if (!p) throw Error('Missing ' + key + ' at frame ' + i + '.');
      return p;
    };
    const axis = (a: HumanoidBone, c: HumanoidBone) => point(c).clone().sub(point(a));
    const orient = (key: HumanoidBone, across: Vector3, up: Vector3) => {
      const front = new Vector3().crossVectors(across, up);
      if (front.lengthSq() < 1e-9) throw Error('No body direction at frame ' + i + '.');
      front.normalize();
      const x = up.normalize().cross(front).normalize();
      const basis = new Matrix4().makeBasis(x, new Vector3().crossVectors(front, x), front);
      setWorldQuat(b[key], new Quaternion().setFromRotationMatrix(basis));
    };
    b.hips.position.copy(point('hips'));
    const trunk = axis('hips', 'neck');
    orient('hips', axis('thighR', 'thighL'), trunk.clone());
    orient('chest', axis('upperArmR', 'upperArmL'), trunk);
    for (const side of ['L', 'R'] as const) {
      const chain = (keys: HumanoidBone[]) => {
        for (let k = 0; k < 2; k++) {
          const aim = axis(keys[k], keys[k + 1]);
          if (aim.lengthSq() < 1e-9) throw Error('Coincident joints at frame ' + i + '.');
          aimBone(b[keys[k]], b[keys[k + 1]].position, aim);
        }
      };
      chain([
        ('upperArm' + side) as HumanoidBone,
        ('lowerArm' + side) as HumanoidBone,
        ('hand' + side) as HumanoidBone,
      ]);
      chain([('thigh' + side) as HumanoidBone, ('shin' + side) as HumanoidBone, ('foot' + side) as HumanoidBone]);
      const foot = b[`foot${side}`];
      setWorldQuat(foot, b.hips.getWorldQuaternion(new Quaternion()));
    }
    if (row.head) aimBone(b.neck, b.head.position, axis('neck', 'head'));
    if (grounded) {
      const ankle = Math.min(b.footL.getWorldPosition(new Vector3()).y, b.footR.getWorldPosition(new Vector3()).y);
      b.hips.position.y += dims.ankle - ankle;
    }
    return skeleton.read(bones);
  });
  return { name, fps, poses };
}

// MediaPipe world landmarks are hip-relative, y down and z away. Fit the segment directions to
// the Studio person's fixed lengths. The lowest visible ankle gives a level floor, not camera travel.
function landmarks(file: MediaPipeClipJSON): Take {
  const { frames, fps } = file;
  const joints: Joints[] = frames.map(() => ({}));
  for (const [key, idx] of Object.entries({
    upperArmL: 11,
    lowerArmL: 13,
    handL: 15,
    upperArmR: 12,
    lowerArmR: 14,
    handR: 16,
    thighL: 23,
    shinL: 25,
    footL: 27,
    thighR: 24,
    shinR: 26,
    footR: 28,
  })) {
    const vis = Float64Array.from(frames, (f) => f.meters[idx][3]);
    if (!vis.some((v) => v >= 0.35)) throw Error('Cannot see ' + key + ' in this shot.');
    const [x, y, z] = [0, 1, 2].map((k) =>
      oneEuro1D(
        bridgeLowVis(
          Float64Array.from(frames, (f) => f.meters[idx][k]),
          vis,
        ),
        fps,
      ),
    );
    joints.forEach((j, i) => (j[key as HumanoidBone] = new Vector3(x[i], -y[i], -z[i])));
  }
  for (const j of joints) {
    j.hips = j.thighL!.clone().lerp(j.thighR!, 0.5);
    j.neck = j.upperArmL!.clone().lerp(j.upperArmR!, 0.5);
    const shift = new Vector3(-j.hips.x, -j.hips.y, -j.hips.z);
    for (const p of Object.values(j)) p.add(shift);
  }
  return points(joints, fps, 'Landmarks', true);
}

/** Read only pose data. No video decoding, file fetching or model URLs. */
export function readJoints(raw: unknown): Take[] {
  if (!raw || typeof raw !== 'object') throw Error('Choose a joint JSON file.');
  if ('way' in raw && Array.isArray(raw.way)) {
    const file = raw as CarPath;
    return file.low ? [cabin(file), cabin(file, true)] : [cabin(file)];
  }
  if ('frames' in raw && Array.isArray(raw.frames)) {
    const fps = 'fps' in raw ? Number(raw.fps) : 24;
    count(raw.frames.length, fps);
    if (raw.frames[0]?.meters) {
      for (const f of raw.frames)
        if (
          !Array.isArray(f?.meters) ||
          f.meters.length !== 33 ||
          !f.meters.every((p: unknown) => numbers(p, 4) && p[3] >= 0 && p[3] <= 1)
        )
          throw Error('Each frame needs 33 landmarks in meters with visibility.');
      return [landmarks({ fps, frames: raw.frames })];
    }
    return [
      points(
        raw.frames.map((f) => {
          const j: Joints = {};
          for (const k of HUMANOID_BONES) if (numbers(f?.[k], 3)) j[k] = new Vector3().fromArray(f[k]);
          return j;
        }),
        fps,
        'Joint positions',
      ),
    ];
  }
  if (
    'format' in raw &&
    raw.format === 'fresnel-motion-v1' &&
    'clips' in raw &&
    Array.isArray(raw.clips) &&
    raw.clips.length > 0 &&
    raw.clips.length <= 64
  )
    return raw.clips.map(trackTake);
  throw Error('Choose joint frames, a vehicle path or a motion file with clips.');
}
