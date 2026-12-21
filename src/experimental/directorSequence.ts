/** Shot positions are world metres, heights relative to terrain. Angles are degrees, +Z faces 0°. */
export type DirectorEase = 'linear' | 'smooth' | 'cut';
interface DirectorKey {
  time: number;
  /** The transition leaving this key. A cut holds until the next key, including when scrubbing backwards. */
  ease: DirectorEase;
  x: number;
  z: number;
}

export interface DirectorCameraKey extends DirectorKey {
  y: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  fov: number;
}

export const directorGestures = ['Idle', 'Walk', 'Run', 'Hail', 'Cheer', 'Cower', 'Arrested', 'Down'] as const;
export interface DirectorActorKey extends DirectorKey {
  yaw: number;
  action: (typeof directorGestures)[number] | 'Drive';
}
export const directorCostumes = ['Courier', 'Officer', 'Agent', 'Mechanic'] as const;
export interface DirectorActor {
  costume?: (typeof directorCostumes)[number];
  kind: 'person' | 'vehicle';
  name: string;
  color: string;
  keys: DirectorActorKey[];
}
export interface DirectorSequence {
  duration: number;
  camera: DirectorCameraKey[];
  actors: DirectorActor[];
}

export function sampleSequence(x: number, z: number): DirectorSequence {
  const shot = (
    time: number,
    ease: DirectorEase,
    dx: number,
    y: number,
    dz: number,
    tx: number,
    ty: number,
    tz: number,
    fov: number,
  ): DirectorCameraKey => ({
    time,
    ease,
    x: x + dx,
    y,
    z: z + dz,
    targetX: x + tx,
    targetY: ty,
    targetZ: z + tz,
    fov,
  });
  return {
    duration: 6,
    camera: [
      shot(0, 'smooth', -8, 5, 8, 0, 1, -2, 48),
      shot(2.8, 'cut', -5, 1.9, 5, 0, 1, -1, 50),
      shot(3, 'smooth', -1.7, 1.3, 2.8, -1.65, 1.44, 0, 46),
      shot(6, 'linear', 0.5, 1.7, 2, -1.8, 1.45, 0, 37),
    ],
    actors: [
      {
        kind: 'person',
        name: 'Courier',
        color: '#ff8859',
        keys: [
          { time: 0, x: x - 1.8, z: z - 4.8, yaw: 0, ease: 'linear', action: 'Walk' },
          { time: 3, x: x - 1.8, z, yaw: 0, ease: 'smooth', action: 'Hail' },
          { time: 4.9, x: x - 1.8, z, yaw: 48, ease: 'linear', action: 'Idle' },
        ],
      },
      {
        kind: 'vehicle',
        name: 'Getaway',
        color: '#23bfa8',
        keys: [
          { time: 0, x: x + 1, z: z - 11, yaw: 0, ease: 'smooth', action: 'Drive' },
          { time: 2.8, x: x + 1, z: z - 1, yaw: 0, ease: 'linear', action: 'Drive' },
        ],
      },
    ],
  };
}

export function validateSequence(value: unknown): asserts value is DirectorSequence {
  const s = value as DirectorSequence;
  const range = (n: number, min = -100000, max = 100000) => Number.isFinite(n) && n >= min && n <= max;
  if (!s || !range(s.duration, 0.1, 180)) throw Error('Sequence duration must be 0.1–180 seconds');
  const check = (keys: DirectorKey[]) => {
    if (!Array.isArray(keys) || !keys.length || keys.length > 128) throw Error('Each track needs 1–128 keys');
    let last = -1;
    for (const k of keys) {
      if (!k || !range(k.time, 0, s.duration) || k.time <= last)
        throw Error('Keys must be ordered, unique and within the sequence');
      if (!range(k.x) || !range(k.z) || !['cut', 'smooth', 'linear'].includes(k.ease))
        throw Error('Invalid position or transition');
      last = k.time;
    }
  };
  check(s.camera);
  for (const k of s.camera) {
    if (
      !range(k.y, 0.1, 1000) ||
      !range(k.targetY, 0, 1000) ||
      !range(k.targetX) ||
      !range(k.targetZ) ||
      !range(k.fov, 10, 110)
    )
      throw Error('Invalid camera height, aim or field of view');
    if (Math.hypot(k.targetX - k.x, k.targetY - k.y, k.targetZ - k.z) < 0.001)
      throw Error('Move the target away from the camera');
  }
  if (!Array.isArray(s.actors) || s.actors.length > 12) throw Error('Up to 12 cast members per sequence');
  for (const a of s.actors) {
    if (
      !a ||
      !['person', 'vehicle'].includes(a.kind) ||
      typeof a.name !== 'string' ||
      !a.name.trim() ||
      a.name.length > 48 ||
      typeof a.color !== 'string' ||
      !/^#[a-fA-F0-9]{6}$/.test(a.color)
    )
      throw Error('Invalid cast member');
    if (a.costume !== undefined && (a.kind !== 'person' || !directorCostumes.includes(a.costume)))
      throw Error('Invalid costume');
    check(a.keys);
    for (const k of a.keys) {
      if (
        !range(k.yaw, -360, 360) ||
        (a.kind === 'vehicle' ? k.action !== 'Drive' : !(directorGestures as readonly string[]).includes(k.action))
      )
        throw Error('Invalid heading or animation');
    }
  }
}

function segment<K extends DirectorKey>(keys: K[], seconds: number) {
  if (!Number.isFinite(seconds)) throw Error('Invalid playhead position');
  const end = keys.findIndex((k) => k.time > seconds);
  const i = end === -1 ? keys.length - 1 : Math.max(0, end - 1);
  const a = keys[i],
    b = keys[i + 1] ?? a;
  const u = a === b || a.ease === 'cut' ? 0 : Math.max(0, (seconds - a.time) / (b.time - a.time));
  const f = a.ease === 'smooth' ? u * u * (3 - 2 * u) : u;
  const mix = (start: number, finish: number) => start + (finish - start) * f;
  return { i, a, b, mix, x: mix(a.x, b.x), z: mix(a.z, b.z) };
}

export function sampleDirectorCamera(sequence: DirectorSequence, seconds: number) {
  const { a, b, x, z, mix } = segment(sequence.camera, seconds);
  return {
    x,
    y: mix(a.y, b.y),
    z,
    targetX: mix(a.targetX, b.targetX),
    targetY: mix(a.targetY, b.targetY),
    targetZ: mix(a.targetZ, b.targetZ),
    fov: mix(a.fov, b.fov),
  };
}

function actorPose(actor: DirectorActor, seconds: number) {
  const keys = actor.keys;
  const { a, b, i, x, z, mix } = segment(keys, seconds);
  const yaw = a.yaw + mix(0, ((b.yaw - a.yaw + 900) % 360) - 180);
  let travel = 0,
    stride = 0,
    start = a.time;
  for (let j = i; j >= 0; j--) {
    const k = keys[j];
    if (j < i && (keys[j + 1].action !== k.action || k.ease === 'cut')) break;
    start = k.time;
    if (k.ease === 'cut') continue;
    const dx = (j === i ? x : keys[j + 1].x) - k.x;
    const dz = (j === i ? z : keys[j + 1].z) - k.z;
    const h = (k.yaw * Math.PI) / 180;
    const distance = Math.hypot(dx, dz);
    stride += distance;
    travel += dx * Math.sin(h) + dz * Math.cos(h) < 0 ? -distance : distance;
  }
  const phase =
    a.action === 'Walk' ? stride / 1.6 : a.action === 'Run' ? stride / 5.5 : Math.max(0, seconds - start);
  return { x, z, yaw, travel, action: a.action, phase, start };
}

/** Distance, wheel spin and gesture phase are derived from the keys. No dependency on frame rate or seek order. */
export function sampleDirectorActor(actor: DirectorActor, seconds: number) {
  const { start, ...pose } = actorPose(actor, seconds);
  // Blend out of the final pose of the previous gesture. Resolve it directly from the preceding key,
  // so that seeking into the transition never needs the previous frame or an animation history.
  if (actor.kind === 'person' && seconds >= start && seconds - start < 0.2) {
    const index = actor.keys.findIndex((k) => k.time === start);
    const prior = actor.keys[index - 1];
    if (prior && prior.ease !== 'cut') {
      const before = actorPose(actor, Math.max(prior.time, start - 1e-6));
      const u = Math.min(1, (seconds - start) / Math.min(0.2, (actor.keys[index + 1]?.time ?? Infinity) - start));
      if (u < 1)
        return {
          ...pose,
          outgoing: { action: before.action, phase: before.phase, weight: 1 - u * u * (3 - 2 * u) },
        };
    }
  }
  return { ...pose, outgoing: undefined };
}
