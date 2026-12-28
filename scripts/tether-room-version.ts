// The package version alone cannot distinguish two builds during a playtest.
// Use the complete ruleset so a stale cached client fails before entering a round.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

export function tetherRoomVersion() {
  const sim = new URL('../examples/tethered/src/sim/', import.meta.url);
  const digest = createHash('sha256');
  for (const file of readdirSync(sim)
    .filter((f) => f.endsWith('.ts'))
    .sort()) {
    digest.update(file).update(readFileSync(new URL(file, sim), 'utf8').replaceAll('\r\n', '\n'));
  }
  const arena = new URL('../examples/studio/arenas/', import.meta.url);
  for (const file of [
    'file.ts',
    'rules.ts',
    'stock.ts',
    ...readdirSync(new URL('maps/', arena))
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => 'maps/' + f),
  ]) {
    digest.update(file).update(readFileSync(new URL(file, arena), 'utf8').replaceAll('\r\n', '\n'));
  }
  return digest.digest('hex').slice(0, 16);
}
