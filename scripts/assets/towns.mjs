// Exercise the same Curbside scenes and limits as CI, on a private copy of the build.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { PAGES } from '../visual/scenes.mjs';
import { cache, root } from './inventory.mjs';
import previous from './approved-models.json' with { type: 'json' };

export const scenes = PAGES.filter((p) => p.name.startsWith('curbside'));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function fingerprint(...dirs) {
  const hash = createHash('sha256');
  hash.update(readFileSync('package-lock.json'));
  hash.update(readFileSync('scripts/headless-gpu.mjs'));
  hash.update(JSON.stringify([process.platform, process.arch, process.version]));
  if (process.env.FONTCONFIG_FILE) hash.update(readFileSync(process.env.FONTCONFIG_FILE));
  for (const dir of dirs) {
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name))
      .sort();
    for (const file of files)
      hash.update(JSON.stringify([file.slice(dir.length), digest(readFileSync(file))]));
  }
  return hash.digest('hex');
}

export function checkTowns(plan, resume) {
  const site = mkdtempSync(join(cache, 'towns-'));
  try {
    cpSync('dist-demo', site, { recursive: true });
    // An old approval must not leak into a new trial that drops a model.
    for (const name of new Set([...Object.keys(previous), ...Object.keys(plan)])) {
      const source = readFileSync(join(root, name));
      const bytes = plan[name] ? readFileSync(join(cache, 'rounded', name)) : source;
      if (plan[name] && (digest(source) !== plan[name][0] || digest(bytes) !== plan[name][1]))
        throw Error('Changed during review: ' + name);
      writeFileSync(join(site, 'assets', name), bytes);
    }
    const run = join(cache, 'checks', fingerprint(site, 'scripts/visual', 'scripts/assets'));
    mkdirSync(run, { recursive: true });
    for (const backend of ['webgpu', 'webgl']) {
      for (const [i, page] of scenes.entries()) {
        const pass = join(run, page.name + '-' + backend + '.ok');
        if (resume && existsSync(pass)) {
          console.log('Already passed', backend, page.name);
          continue;
        }
        if (existsSync(pass)) rmSync(pass);
        execFileSync(
          'npm',
          [
            'run',
            'test:visual',
            '--',
            '--only=curbside',
            '--backend=' + backend,
            '--shard=' + (i + 1) + '/' + scenes.length,
            '--dist=' + site,
            '--out=' + join(run, 'diffs'),
          ],
          { stdio: 'inherit' },
        );
        writeFileSync(pass, 'passed\n');
      }
    }
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
}
