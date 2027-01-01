/**
 * CLI wrapper: convert MediaPipe 33-point pose JSON into a small `fresnel-motion-v1` JSON file.
 * Usage: npx vite-node scripts/video-motion/build-sit.ts <input-pose.json> <output-motion.json> [--seat=0.45] [--debug=out.json]
 *
 * Raw video clips stay outside git / release bundles (`docs/roadmap/` only keeps converted motions and stills).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkMotion } from '../../examples/studio/motion/document';
import { convertSitMotion, type MediaPipeClipJSON } from './convert';

const args = process.argv.slice(2);
const pos = args.filter((a) => !a.startsWith('--'));
const flags = Object.fromEntries(
  args.filter((a) => a.startsWith('--')).map((a) => {
    const [k, v] = a.slice(2).split('=');
    return [k, v ?? 'true'];
  }),
);
if (pos.length < 2) {
  console.error('Usage: npx vite-node scripts/video-motion/build-sit.ts <pose.json> <out-motion.json> [--seat=0.45] [--debug=overlay.json]');
  process.exit(1);
}

const raw: MediaPipeClipJSON = JSON.parse(readFileSync(pos[0], 'utf8'));
const seatHeight = flags.seat ? Number(flags.seat) : 0.45;
const result = convertSitMotion(raw, { seatHeight });

// Validate through the Studio's own runtime checker!
checkMotion(result.motion);

mkdirSync(dirname(pos[1]), { recursive: true });
const outText = JSON.stringify(result.motion);
writeFileSync(pos[1], outText);
console.log(`Wrote ${pos[1]} (${Math.round(outText.length / 1024)} KB)`);
console.log(JSON.stringify(result.metrics, null, 2));

if (flags.debug) {
  mkdirSync(dirname(flags.debug), { recursive: true });
  writeFileSync(flags.debug, JSON.stringify({
    fps: result.metrics.fps,
    seatHeight: result.metrics.seatHeight,
    metrics: result.metrics,
    rawLandmarks: result.rawLandmarks,
    cleanedLandmarks: result.cleanedLandmarks,
    solvedBones: result.solvedBones,
  }));
  console.log(`Wrote debug overlay data to ${flags.debug}`);
}
