// Rebuild the Studio worlds model sample. Exports into a temporary file and replaces the
// published GLB only after the export and its checks succeed. `--check` compares instead.
// BLENDER=blender (default) runs Blender; BLENDER=/path/to/python runs the bpy module.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const check = process.argv.includes('--check');
const script = join(root, 'scripts/blender/studio_windmill.py');
const target = join(root, 'examples/public/studio-samples/trail-windmill.glb');
const stage = mkdtempSync(join(tmpdir(), 'studio-sample-'));
try {
  const out = join(stage, 'trail-windmill.glb');
  const exe = process.env.BLENDER || 'blender';
  const python = /python[\d.]*$/.test(exe);
  const result = spawnSync(
    exe,
    python
      ? [script]
      : ['--background', '--factory-startup', '--threads', '2', '--python-exit-code', '1', '--python', script],
    { stdio: 'inherit', env: { ...process.env, STUDIO_SAMPLE_OUT: out } },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error('Blender failed');
  const bytes = readFileSync(out);
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(8) !== bytes.length || bytes.length > 96 * 1024)
    throw Error('Invalid or oversized sample');
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  if (json.animations?.[0]?.name !== 'Turn' || json.images?.length || json.buffers.some((b) => b.uri))
    throw Error('The sample must be self-contained, untextured and carry the Turn clip');
  const same = existsSync(target) && readFileSync(target).equals(bytes);
  if (check) {
    if (!same) throw Error('trail-windmill.glb differs from a fresh export');
    console.log('trail-windmill.glb matches a fresh export');
  } else {
    if (!same) copyFileSync(out, target);
    console.log(same ? 'trail-windmill.glb unchanged' : `Updated trail-windmill.glb (${bytes.length} bytes)`);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
