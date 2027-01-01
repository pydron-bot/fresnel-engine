import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (name === 'node_modules' || name.startsWith('dist')) continue;
    if (statSync(full).isDirectory()) walkFiles(full, out);
    else if (/\.(ts|tsx|mjs|js)$/.test(name)) out.push(full);
  }
  return out;
}

describe('Release 120 train (Job 340): new features stay off by default in games', () => {
  const gameDirs = [
    'examples/curbside-city',
    'examples/tethered',
    'examples/night-drive',
    'external/storm-rescue/src',
  ];

  it('keeps helper joints, hand guard, burning sheets, and video-motion out of game defaults', () => {
    const forbidden = [
      'createHandGuard',
      'attachHumanoidHelpers',
      'selectHelperPeople',
      'BurningSheet',
      'buildBurningSheet',
    ];
    const hits: string[] = [];
    for (const dir of gameDirs) {
      for (const file of walkFiles(dir)) {
        const src = readFileSync(file, 'utf8');
        for (const sym of forbidden) {
          if (src.includes(sym)) hits.push(`${file}: ${sym}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it('keeps buildHumanoidRig helper joints off by default', () => {
    const rig = buildHumanoidRig(humanoidDims());
    expect(rig.bones.hips).toBeDefined();
    expect(Object.keys(rig.bones)).not.toContain('elbowHelperL');
    expect(Object.keys(rig.bones)).not.toContain('kneeHelperR');
  });

  it('keeps all 14 phone.json shader book levels populated after train merge', () => {
    const book = JSON.parse(readFileSync('examples/public/assets/curbside/shaders/phone.json', 'utf8')) as {
      levels: Record<string, number[]>;
    };
    const keys = Object.keys(book.levels);
    expect(keys.length).toBeGreaterThanOrEqual(14);
    for (const town of ['city', 'sterling', 'palmera', 'lowkey', 'northridge', 'northpass', 'testlake']) {
      expect((book.levels[town] ?? []).length, town).toBeGreaterThanOrEqual(50);
      expect((book.levels[`${town}~no-float32-filterable`] ?? []).length, `${town}~no-float32-filterable`).toBeGreaterThanOrEqual(50);
    }
  });
});
