// Rebuild the portable campaign from the same sources as the editor.
import { readFileSync, writeFileSync } from 'node:fs';
import { example } from '../examples/studio/director/sample';
import { publishBundle } from '../examples/studio/director/release';
const map = readFileSync('examples/public/assets/curbside/maps/testlake.json', 'utf8');
writeFileSync('examples/public/studio-samples/dead-air.fdirector', publishBundle(example(), map) + '\n');
