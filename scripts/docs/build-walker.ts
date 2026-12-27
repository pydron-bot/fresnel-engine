/**
 * The walker of the first game: a person on the engine's own skeleton, with its clips, written as a GLB.
 *
 *   npx vite-node scripts/docs/build-walker.ts      # writes examples/first-game/project/public/walker.glb
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildHumanoid, humanoidGlb, type HumanoidAssetSpec } from '../../src/kits/characters/index';

const spec: HumanoidAssetSpec = {
  walkSpeed: 1.6, runSpeed: 5.5, jacket: true, hair: 'cap', backpack: true, soles: 'dark',
  palette: {
    skin: [214, 160, 122], hair: [150, 52, 38], shirt: [226, 158, 48], pants: [58, 66, 92], shoes: [74, 48, 34],
    badge: [240, 226, 196], accent: [150, 52, 38], lens: [24, 24, 28],
  },
};
const asset = buildHumanoid('Walker', spec);
const parts = asset.parts.filter((part) => part.lod === 0);
const clips = asset.clips.filter((clip) => ['Idle', 'Walk', 'Run', 'Cheer'].includes(clip.name));
const bytes = humanoidGlb({ ...asset, parts, clips }, spec);
writeFileSync(resolve(__dirname, '../../examples/first-game/project/public/walker.glb'), bytes);
console.log(`walker.glb ${(bytes.byteLength / 1024).toFixed(0)} KB, ${clips.map((clip) => clip.name).join(', ')}`);
