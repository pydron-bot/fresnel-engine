import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULTS, PRESETS } from '../../src/webgpu/core/features';
import { GAME_SETTING_OVERRIDES, TIER_PRESET } from '../../src/webgpu/game/gamePipeline';

const tiers = Object.entries(TIER_PRESET);
const first = tiers.map(([, name]) => ({ ...DEFAULTS, ...PRESETS[name], ...GAME_SETTING_OVERRIDES }));
const keys = [...new Set(first.flatMap(s => Object.keys(s)))].sort();
const row = (items: string[]) => '| ' + items.join(' | ') + ' |';
const changing = keys.filter(k => new Set(first.map(s => s[k])).size > 1);
const fixed = keys.filter(k => !changing.includes(k));
const column = (k: string) => '`' + k + '`';
const lines = [
  '## Settings that change with the tier',
  '',
  row(['Setting', ...tiers.map(([tier]) => tier)]),
  row(first.map(() => '---').concat('---')),
  ...changing.map(k => row([column(k), ...first.map(s => String(s[k]))])),
  '',
  '## Settings shared by all tiers',
  '',
  '| Setting | Initial value |',
  '| --- | --- |',
  ...fixed.map(k => row([column(k), String(first[0][k])])),
];
const file = 'docs/reference/quality.md';
const old = readFileSync(file, 'utf8');
const page = old.split('## Settings that change with the tier')[0].trimEnd() + '\n\n' + lines.join('\n') + '\n';
if (page !== old) {
  if (process.argv.includes('--check')) throw new Error('Refresh the quality tables with npm run docs:sync');
  writeFileSync(file, page);
}
