// Offline CPU regression over both directions of the actual route.
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './index';export * from './build';export * from './site';export * from '../route/routeData'`,
    resolveDir: dir.pathname,
  },
  format: 'esm',
  bundle: true,
  write: false,
});
const { planFor, buildSite, loadI44Route, rotate, canDrive, refuel } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const read = (name) => readFileSync(new URL('../route/data/' + name, dir));
const { service } = await loadI44Route({
  manifest: JSON.parse(read('route.json')),
  rawExits: JSON.parse(read('exits.json')),
  binUrl: 'data:application/octet-stream;base64,' + read('route.bin.gz').toString('base64'),
});
const counts = {};
for (const exit of service.exitsInRange(0, service.length)) {
  if (!exit.number) continue;
  const plan = planFor(service, exit.id, 'phone'),
    p = buildSite(plan);
  if (exit.id === '84-wb') assert.equal(p.lot.pumps.length, 100);
  const at = (x, z) => rotate([x, 0, z], p.lot.yaw).map((v, i) => v + p.origin[i]);
  const tris = p.lights.length * 4 + p.signs.length * 2 + p.meshes.reduce((a, m) => a + m.indices.length / 3, 0),
    calls = p.meshes.length + p.signs.length + Number(p.lights.length > 0);
  assert.ok(tris <= 70000 && calls <= 40, exit.id + ' ' + tris + ' ' + calls);
  assert.ok(p.origin.every(Number.isFinite) && canDrive(p, at(0, 0)), exit.id);
  assert.ok(p.transferables.every((b) => b.byteLength));
  for (const m of p.meshes)
    assert.ok(m.positions.every(Number.isFinite) && m.colors.every(Number.isFinite), exit.id);
  for (const [x, z] of p.lot.pumps) {
    const pos = at(x + 2.25, z);
    assert.equal(refuel(p, pos, 0, 0, 40, 5), 3.5, exit.id);
    assert.equal(refuel(p, pos, 0, 39, 40, 5), 40);
    assert.equal(refuel(p, pos, 1, 0, 40, 5), 0);
    assert.equal(refuel(p, at(x, z), 0, 0, 40, 5), 0);
  }
  if (p.lot.kit === 'country') assert.equal(p.lot.pumps.length, 0);
  const c = (counts[plan.kit] ??= { count: 0, calls: 0, tris: 0 });
  c.count++;
  c.calls = Math.max(c.calls, calls);
  c.tris = Math.max(c.tris, tris);
}
console.table(counts);
assert.ok(Object.keys(counts).length >= 5);
