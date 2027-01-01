/**
 * CLI wrapper for `car` and `apple` video-motion conversions (Job 336).
 * Usage: npx vite-node scripts/video-motion/build-action.ts <car|apple> <input-pose.json> <output-motion.json> [--debug=out.json]
 *
 * Raw video clips stay strictly outside git / release bundles.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkMotion } from '../../examples/studio/motion/document';
import type { MediaPipeClipJSON } from './convert';
import { convertAppleMotion, convertCarMotion } from './convert-actions';

const args = process.argv.slice(2);
const pos = args.filter((a) => !a.startsWith('--'));
const flags = Object.fromEntries(
  args.filter((a) => a.startsWith('--')).map((a) => {
    const [k, v] = a.slice(2).split('=');
    return [k, v ?? 'true'];
  }),
);
if (pos.length < 3 || (pos[0] !== 'car' && pos[0] !== 'apple')) {
  console.error('Usage: npx vite-node scripts/video-motion/build-action.ts <car|apple> <pose.json> <out-motion.json> [--debug=overlay.json]');
  process.exit(1);
}

const raw: MediaPipeClipJSON = JSON.parse(readFileSync(pos[1], 'utf8'));
const target = flags.target ? (flags.target.split(',').map(Number) as [number, number, number]) : undefined;
const res = pos[0] === 'car'
  ? convertCarMotion(raw, { seatHipY: flags.seat ? Number(flags.seat) : 0.50, mirror: flags.mirror !== 'false' })
  : convertAppleMotion(raw, { grabTarget: target, squatScale: flags.squat ? Number(flags.squat) : undefined });

checkMotion(res.motion);

mkdirSync(dirname(pos[2]), { recursive: true });
const outText = JSON.stringify(res.motion);
writeFileSync(pos[2], outText);
console.log(`Wrote ${pos[2]} (${Math.round(outText.length / 1024)} KB)`);
console.log(JSON.stringify(res.metrics, null, 2));

if (flags.debug) {
  mkdirSync(dirname(flags.debug), { recursive: true });
  writeFileSync(flags.debug, JSON.stringify({
    fps: res.metrics.fps,
    metrics: res.metrics,
    rawLandmarks: res.rawLandmarks,
    cleanedLandmarks: res.cleanedLandmarks,
    solvedBones: res.solvedBones,
  }));
  console.log(`Wrote debug overlay data to ${flags.debug}`);
}
