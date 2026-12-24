import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { offlineApp, type OfflineAppPlugin } from '../src/vite';

export function buildId() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'local';
  }
}

/** The offline edition of a game in this repo: its own manifest around the public `fresnel-engine/vite` plugin. */
export function standalonePwa(root: string, game: 'curbside' | 'tether', version: string): OfflineAppPlugin {
  return offlineApp({ id: game, version, manifest: resolve(root, 'manifest.webmanifest') });
}
