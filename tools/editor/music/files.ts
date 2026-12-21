import type { MusicDef } from '../../../src/audio/musicTypes';

export const draftKey = 'fresnel:studio:music:1';
export function downloadScore(track: MusicDef) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(track)], { type: 'application/json' }));
  link.href = url;
  link.download = (track.name.replace(/[^a-z0-9_-]+/gi, '-') || 'music') + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
