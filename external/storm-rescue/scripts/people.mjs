// Writes public/people/<body>.glb on the engine's humanoid rig: npm run people
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildHumanoid, humanoidGlb } from 'fresnel-engine/characters';

const COMMON = { walkSpeed: 1.6, runSpeed: 5.2, rideHip: 0.62, roughness: { hair: 0.9, lens: 0.25, badge: 0.35 }, soles: 'dark' };
const SHARED = { shoes: [34, 38, 40], accent: [200, 80, 40], badge: [226, 228, 222], lens: [18, 18, 22] };

/** Oilskins are cut full and long: `coat`. Every colour below is replaced by the person's own outfit in the game. */
const PEOPLE = {
  sailor: { ...COMMON, height: 1.02, shoulders: 1.08, depth: 1.1, limbs: 1.06, jacket: true, hood: true, hair: 'short', palette: { ...SHARED, skin: [214, 160, 126], hair: [60, 44, 32], shirt: [226, 184, 52], pants: [44, 62, 82] } },
  woman: { ...COMMON, height: 0.97, shoulders: 0.92, depth: 0.98, limbs: 0.92, waist: true, hips: 1.08, ponytail: true, jacket: true, palette: { ...SHARED, skin: [228, 180, 150], hair: [150, 84, 44], shirt: [210, 70, 50], pants: [40, 48, 60] } },
  keeper: { ...COMMON, height: 0.96, shoulders: 0.98, depth: 1.05, limbs: 0.96, longCoat: true, longHair: true, palette: { ...SHARED, skin: [222, 178, 152], hair: [196, 196, 192], shirt: [44, 66, 84], pants: [70, 60, 52] } },
};

const out = new URL('../public/people/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, spec] of Object.entries(PEOPLE)) {
  const bytes = humanoidGlb(buildHumanoid(name, spec), spec);
  writeFileSync(new URL(`${name}.glb`, out), bytes);
  console.log(`${name}.glb  ${Math.round(bytes.byteLength / 1024)} KB`);
}
