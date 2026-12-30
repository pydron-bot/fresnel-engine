/** Overlay the measured elevations on final studio-lit views. Run after the three viewer checks. */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const shots = process.env.ROADMAP_SHOTS;
if (!shots) throw Error('Set ROADMAP_SHOTS to the parent of the sedan, dog and diner captures.');
const tool = fileURLToPath(new URL('./studio-outline.mjs', import.meta.url));
function compare(item, view, file, crop) {
  const dir = join(shots, item);
  execFileSync(
    process.execPath,
    [
      tool,
      'docs/benchmarks/from-pictures/' + item + '/study.jpg',
      join(dir, 'gpu-' + view + '.png'),
      join(dir, file + '.png'),
      ...crop.map(String),
    ],
    { stdio: 'inherit' },
  );
}
compare('sedan', 'side', 'overlay', [-43, -50, 1112, 626, 16, 1012]);
compare('dog', 'side', 'overlay', [83, -28, 856, 481, 212, 841]);
// Each row of the diner study uses a different scale and shares a grey backdrop.
compare('diner', 'bench-front', 'overlay-bench', [-7, -50, 698, 393, 89, 606, 0, 297, 178]);
compare('diner', 'stool-front', 'overlay-stool', [90, 300, 506, 284, 90, 603, 299, 571, 178]);
compare('diner', 'till-front', 'overlay-till', [102, 568, 479, 269, 89, 606, 577, 828, 178]);
compare('diner', 'sign-front', 'overlay-sign', [72, 758, 540, 304, 89, 606, 831, 1024, 178]);
