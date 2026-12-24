// Rebuild in isolation. Only publish generated files after every Blender export and size check succeeds.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--check'))
  throw Error('Usage: npm run blender:curbside [-- --check]');
const kits = {
  vehicles: ['coachwork', 2298],
  foliage: ['canopy', 320],
  facades: ['facades', 80],
  fracture: ['fracture', 32],
  landmarks: ['landmarks', 224],
  harbor: ['harbor', 512],
  park: ['park', 700],
  palmera: ['resort', 700],
};
const destination = 'examples/public/assets/curbside';
const stage = mkdtempSync(join(tmpdir(), 'curbside-bake-'));
try {
  const src = join(stage, 'scripts/blender');
  const out = join(stage, destination);
  cpSync(join(root, 'scripts/blender'), src, { recursive: true });
  mkdirSync(out, { recursive: true });
  copyFileSync(join(root, destination, 'vehicles.glb'), join(out, 'vehicles.glb'));
  const files = [];
  for (const key of [...Object.keys(kits), 'materials', 'shops']) {
    const result = spawnSync(
      process.env.BLENDER || 'blender',
      [
        '--background',
        '--factory-startup',
        '--threads',
        '2',
        '--python-exit-code',
        '1',
        '--python',
        join(src, 'curbside_' + key + '.py'),
      ],
      { cwd: stage, stdio: 'inherit' },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error('Blender failed on ' + key);
    if (key === 'materials') {
      files.push('materials/manifest.json');
      for (const name of ['asphalt', 'concrete', 'brick', 'metal', 'grass', 'soil'])
        for (const side of [512, 1024]) files.push('materials/' + name + '-' + side + '.webp');
    } else if (key === 'shops') {
      files.push('materials/shops-512.webp', 'materials/shops-1024.webp');
    } else {
      const [name, limit] = kits[key];
      const file = name + '.glb';
      const bytes = readFileSync(join(out, file));
      if (
        bytes.toString('ascii', 0, 4) !== 'glTF' ||
        bytes.readUInt32LE(8) !== bytes.length ||
        bytes.length > limit * 1024
      )
        throw Error('Invalid or oversized ' + file);
      files.push(file);
    }
  }
  const changes = files.filter((file) => {
    const generated = readFileSync(join(out, file));
    if (!generated.length) throw Error('Empty ' + file);
    try {
      return !generated.equals(readFileSync(join(root, destination, file)));
    } catch (error) {
      if (error.code === 'ENOENT') return true;
      throw error;
    }
  });
  console.log(`Blender produced ${files.length} files, ${changes.length} changed`, changes);
  if (args.includes('--check')) {
    if (changes.length) process.exitCode = 1;
  } else {
    mkdirSync(join(root, destination, 'materials'), { recursive: true });
    for (const file of changes) copyFileSync(join(out, file), join(root, destination, file));
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
