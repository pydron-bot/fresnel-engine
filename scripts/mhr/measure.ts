/**
 * What the measured body says about DMS's numbers: weights, inertia, thickness and joint limits, side by side.
 *
 *   npx vite-node scripts/mhr/measure.ts -- <file.body>
 */
import { readFileSync } from 'node:fs';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../../src/physics/articulatedBody';
import { BodyModel } from '../../examples/features/measured-body/body';
import { measure, measuresFor } from '../../examples/features/measured-body/measure';
import { MeasuredPerson } from '../../examples/features/measured-body/person';

const file = process.argv.slice(2).find((a) => a !== '--')!;
const model = new BodyModel(new Uint8Array(readFileSync(file)).buffer), t0 = performance.now(), person = new MeasuredPerson(model), t1 = performance.now(), m = measure(person), t2 = performance.now();
const names = Object.entries(B).filter(([n]) => n !== 'COUNT').sort((a, b) => a[1] - b[1]).map(([n]) => n), rig = new ArticulatedHumanoid(), own = new ArticulatedHumanoid(undefined, undefined, measuresFor(person, m));
console.log(`built in ${(t1 - t0).toFixed(1)} ms, measured in ${(t2 - t1).toFixed(0)} ms; ${m.volume.toFixed(1)} liters, ${m.mass.toFixed(1)} kg; DMS ${rig.totalMass.toFixed(1)} kg`);
const f = (n: number, d = 3): string => n.toFixed(d).padStart(7);
console.log('part          DMS kg  share | shape kg  share | inertia x y z DMS            | shape                      tilt | balls DMS → shape (cm)');
for (let b = 0; b < B.COUNT; b++) {
  if (/_R$/.test(names[b])) continue;
  const d = rig.bodies[b], o = own.bodies[b], i = d.inertiaLocal, p = m.parts[b];
  console.log(`${names[b].padEnd(12)} ${f(d.mass, 2)} ${f((d.mass / rig.totalMass) * 100, 1)}% | ${f(p.mass, 2)} ${f((p.mass / m.mass) * 100, 1)}% | ${f(i.x, 4)} ${f(i.y, 4)} ${f(i.z, 4)} | ${p.inertia.map((v) => f(v, 4)).join(' ')} ${f(p.tilt, 2)} | ${d.probes.map((q, k) => `${(q[3] * 100).toFixed(1)}→${(o.probes[k][3] * 100).toFixed(1)}`).join('  ')}`);
}
console.log('\nbones, offset from parent (cm): DMS | shape');
for (const [bone, v] of Object.entries(person.offsets)) if (!/R$/.test(bone)) { const d = (rig.dims.offsets as unknown as Record<string, { x: number; y: number; z: number }>)[bone]; console.log(`${bone.padEnd(10)} ${[d.x, d.y, d.z].map((n) => f(n * 100, 1)).join('')} | ${v.map((n) => f(n * 100, 1)).join('')}`); }
