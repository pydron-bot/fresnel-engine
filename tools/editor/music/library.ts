import { readMusic } from '../../../src/experimental/sceneMusic';

// Emit the files separately even for short songs. Only the names and URLs load at startup.
const urls = import.meta.glob<string>('./songs/*.json', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});
export const catalog = [
  ['title-accord', 'Title · Accord', 'Title'],
  ['title-landfall', 'Title · Landfall', 'Title'],
  ['title', 'Title · Drift', 'Title'],
  ['day', 'Day · Long Light', 'Day'],
  ['day-bright-works', 'Day · Bright Works', 'Day'],
  ['day-fabricator', 'Day · Fabricator', 'Day'],
  ['day-homestead', 'Day · Homestead', 'Day'],
  ['day-homestead-ridge', 'Day · Homestead Ridge', 'Day'],
  ['day-outpost-pulse', 'Day · Outpost Pulse', 'Day'],
  ['day-prospector', 'Day · Prospector', 'Day'],
  ['day-quiet-harbor', 'Day · Quiet Harbor', 'Day'],
  ['day-relay', 'Day · Relay', 'Day'],
  ['day-stellar-governance', 'Day · Stellar Governance', 'Day'],
  ['day-survey', 'Day · Survey', 'Day'],
  ['day-wide-sky', 'Day · Wide Sky', 'Day'],
  ['night', 'Night · Long Dark', 'Night'],
  ['night-deep-watch', 'Night · Deep Watch', 'Night'],
  ['night-lantern', 'Night · Lantern', 'Night'],
  ['night-last-star', 'Night · Last Star', 'Night'],
  ['night-other-voices', 'Night · Other Voices', 'Night'],
  ['night-outer-dark', 'Night · Outer Dark', 'Night'],
  ['night-silent-hull', 'Night · Silent Hull', 'Night'],
  ['night-starfield', 'Night · Starfield', 'Night'],
  ['night-stillness', 'Night · Stillness', 'Night'],
  ['night-transmission', 'Night · Transmission', 'Night'],
  ['night-vigil', 'Night · Vigil', 'Night'],
  ['night-void-drift', 'Night · Void Drift', 'Night'],
  ['tension', 'Tension · Contact', 'Tension'],
  ['tension-breach-example', 'Tension · Breach', 'Tension'],
  ['tension-citadel', 'Tension · Citadel', 'Tension'],
  ['tension-grid-fault', 'Tension · Grid Fault', 'Tension'],
  ['tension-hive', 'Tension · Hive', 'Tension'],
  ['tension-interference', 'Tension · Interference', 'Tension'],
  ['tension-iron-march', 'Tension · Iron March', 'Tension'],
  ['tension-last-stand', 'Tension · Last Stand', 'Tension'],
  ['tension-siege', 'Tension · Siege', 'Tension'],
  ['tension-stalker', 'Tension · Stalker', 'Tension'],
  ['tension-vanguard', 'Tension · Vanguard', 'Tension'],
  ['tension-warpath', 'Tension · Warpath', 'Tension'],
  ['day-astral-drift', 'Score · Astral Drift', 'Scores'],
  ['day-snow-in-space', 'Score · Snow in Space', 'Scores'],
  ['score-example', 'Score · Example', 'Scores'],
] as const;

export async function loadSong(index: number) {
  const [slug] = catalog[index];
  const res = await fetch(urls['./songs/' + slug + '.json']).catch(() => null);
  if (!res?.ok) throw Error('Song unavailable. Check your connection and try again.');
  return readMusic(await res.text());
}
