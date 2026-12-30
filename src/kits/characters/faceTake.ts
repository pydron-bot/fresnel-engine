/** A silent, seekable line on the same face and mood shapes as FaceMotion. Times in seconds. */
import { FACE_SHAPES, FACE_MOVES, type FaceShape } from '../../assets/humanoid/face';
import { FACE_MOODS, MOODS, type FaceMood, type FaceTarget } from '../../assets/humanoid/faceMotion';

export interface FaceTake {
  version: 1;
  text: string;
  mood: FaceMood;
  /** 0..1, and reading speed 0.5..2. */
  strength: number;
  speed: number;
  /** -1..1 in local head space. Positive = viewer's right and up. */
  gazeX: number;
  gazeY: number;
  brow: number;
  /** 0..1, additional closure and amount of articulation. */
  lids: number;
  speech: number;
  autoBlink: boolean;
  /** Additional blink onsets in seconds. */
  blinks: number[];
}
export function checkFaceTake(raw: unknown): asserts raw is FaceTake {
  const d = raw as FaceTake;
  if (
    !d ||
    d.version !== 1 ||
    typeof d.text !== 'string' ||
    d.text.length > 320 ||
    !FACE_MOODS.includes(d.mood) ||
    typeof d.autoBlink !== 'boolean'
  )
    throw Error('Choose a version 1 face take with a known mood and up to 320 characters.');
  const inRange = (n: number, low = 0, high = 1) => Number.isFinite(n) && n >= low && n <= high;
  if (
    !inRange(d.strength) ||
    !inRange(d.speed, 0.5, 2) ||
    !inRange(d.lids) ||
    !inRange(d.speech) ||
    !inRange(d.brow, -1) ||
    !inRange(d.gazeX, -1) ||
    !inRange(d.gazeY, -1)
  )
    throw Error('Check the face controls.');
  if (!Array.isArray(d.blinks) || d.blinks.length > 64 || !d.blinks.every((t) => inRange(t, 0, 300)))
    throw Error('Use up to 64 blink times between 0 and 300 seconds.');
}
// Jaw, lip roundness, lip stretch. Approximate letters, without a pronunciation dictionary.
const poses = {
  rest: [0, 0, 0],
  closed: [0, 0, 0],
  open: [0.84, 0.07, 0.18],
  round: [0.38, 0.87, 0],
  wide: [0.32, 0, 0.74],
  soft: [0.14, 0.03, 0.2],
} as const;
type Mouth = keyof typeof poses;
export interface MouthCue {
  readonly start: number;
  readonly end: number;
  readonly letter: string;
  readonly shape: Mouth;
}
function shape(s: string): Mouth {
  if (/[bmp]/.test(s)) return 'closed';
  if (/[ouw]/.test(s)) return 'round';
  if (/[eiy]/.test(s)) return 'wide';
  if (s === 'a') return 'open';
  return /[\p{L}\p{N}]/u.test(s) ? 'soft' : 'rest';
}
const clamp = (v: number) => Math.max(0, Math.min(1, v));
function ease(value: number) {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
}
const index = (shape: FaceShape) => FACE_SHAPES.indexOf(shape);
const open = index('open'),
  round = index('round'),
  stretch = index('stretch'),
  smile = index('smile'),
  browUp = index('browUp'),
  browDown = index('browDown'),
  wide = index('wide'),
  squint = index('squint'),
  left = index('blinkL'),
  right = index('blinkR');

/** Compile when a line changes. Seeking writes only the moving channels, leaving the person's features intact. */
export function compileFaceTake(input: FaceTake) {
  checkFaceTake(input);
  const d = { ...input };
  const cues: MouthCue[] = [];
  let end = 0;
  function add(letter: string, shape: Mouth, seconds: number) {
    const start = end;
    end += seconds;
    cues.push({ start, end, shape, letter });
  }
  add('', 'rest', 0.25);
  for (const letter of d.text.normalize('NFC')) {
    if (/\p{M}/u.test(letter)) continue;
    const key = letter.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const s = shape(key);
    const seconds =
      s === 'rest'
        ? /[.!?…\n。？！]/.test(letter)
          ? 0.34
          : /[,;:，]/.test(letter)
            ? 0.22
            : 0.085
        : s === 'soft'
          ? 0.068
          : s === 'closed'
            ? 0.095
            : 0.143;
    add(letter, s, seconds / d.speed);
  }
  add('', 'rest', 0.52);
  const duration = Math.max(end, 2);
  const blinks = d.blinks.filter((t) => t < duration);
  if (d.autoBlink) {
    // Prefer a punctuation break to an arbitrary mid-word blink.
    for (let at = 1.32; at < duration - 0.22; at += 3.12) {
      const gap = cues.find((c) => c.shape === 'rest' && c.letter.trim() && Math.abs(c.start - at) < 0.55);
      const t = gap?.start ?? at;
      if (blinks.every((b) => Math.abs(b - t) > 0.35)) blinks.push(t);
    }
  }
  blinks.sort((a, b) => a - b);
  const mood = MOODS[d.mood];
  const base = Float32Array.from(FACE_SHAPES.slice(0, FACE_MOVES), (s) => (mood.shapes[s] ?? 0) * d.strength);
  function pose(seconds: number, out: FaceTarget): MouthCue {
    if (!Number.isFinite(seconds) || out.shapes.length < FACE_MOVES)
      throw Error('Expected a time and a full face.');
    const time = Math.min(duration, Math.max(0, seconds));
    let lo = 0,
      hi = cues.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].end <= time) lo = mid + 1;
      else hi = mid;
    }
    const cue = cues[lo];
    const mid = (cue.start + cue.end) * 0.5;
    const adjacent = cues[lo + (time < mid ? -1 : 1)] ?? cue;
    // Blend into the neighbouring shape on either side of the letter. Exact closures at its centre.
    const edge = time < mid ? time - cue.start : cue.end - time;
    const w =
      0.5 *
      (1 - ease(edge / Math.min(0.052, (cue.end - cue.start) * 0.5, (adjacent.end - adjacent.start) * 0.5)));
    const a = poses[cue.shape],
      b = poses[adjacent.shape];
    const talk = ((cue.shape === 'rest' ? 0 : 1 - w) + (adjacent.shape === 'rest' ? 0 : w)) * d.speech;
    const s = out.shapes;
    s.set(base);
    s[open] = base[open] * (1 - talk) + (a[0] * (1 - w) + b[0] * w) * d.speech;
    s[round] = (a[1] * (1 - w) + b[1] * w) * d.speech;
    s[stretch] = base[stretch] * (1 - talk) + (a[2] * (1 - w) + b[2] * w) * d.speech;
    s[smile] *= 1 - 0.22 * talk - 0.52 * s[round];
    s[browUp] = clamp(base[browUp] + d.brow + 0.12 * s[open]);
    s[browDown] = clamp(base[browDown] - d.brow);
    out.lookX = 0.5 * d.gazeX;
    out.lookY = (d.gazeY < 0 ? 0.4 : 0.32) * d.gazeY;
    out.cross = 0.02;
    let blink = 0;
    for (const t of blinks)
      blink = Math.max(blink, ease((time - t) / 0.07) * ease((t + 0.255 - time) / 0.15));
    const lid =
      1 - (1 - blink) * (1 - d.lids) * (1 - mood.lids * d.strength) * (1 - 0.38 * Math.max(0, -d.gazeY));
    s[left] = s[right] = lid;
    s[wide] = Math.min(1.2, base[wide] + 0.3 * Math.max(0, d.gazeY)) * (1 - lid);
    s[squint] *= 1 - lid;
    return cue;
  }
  return { duration, cues: cues as readonly MouthCue[], blinks: blinks as readonly number[], pose };
}
