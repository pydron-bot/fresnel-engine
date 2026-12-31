// Runs before the feature entry. Only a private measurement page changes its animation clock.
const page = location.pathname.split('/').at(-2)!;
const mode = new URLSearchParams(location.search).get('qualityRun');
if (mode === 'test' || mode === 'photo') {
  let seed = 17;
  Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  if (
    ![
      'open-water',
      'grass',
      'fur',
      'clustered-lighting',
      'fire-volume',
      'active-ragdoll',
      'explosions',
      'ground-tracks',
      'lens-light',
      'materials',
      'post-optics',
      'shadows-gi',
      'sky-day-night',
      'subsurface',
    ].includes(page)
  ) {
    void import('./standard').then((m) => m.watch(mode));
  }
}
export {};
