import { readFileSync } from 'node:fs';
import { reference } from './reference.mjs';

export function learningFiles() {
  const files = new Map();
  for (const [name, data] of Object.entries(reference())) files.set(name + '.json', JSON.stringify(data));
  files.set('first-release.md', readFileSync('docs/roadmap/first-release.md', 'utf8'));
  return files;
}
