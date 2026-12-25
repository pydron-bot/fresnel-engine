import { readFileSync } from 'node:fs';

export async function learningFiles() {
  // Keep the compiler and command-line API readers outside Vite’s config bundle.
  const { reference } = await import(new URL('./reference.mjs', import.meta.url).href);
  const files = new Map();
  for (const [name, data] of Object.entries(reference())) files.set(name + '.json', JSON.stringify(data));
  files.set('first-release.md', readFileSync('docs/roadmap/first-release.md', 'utf8'));
  return files;
}
