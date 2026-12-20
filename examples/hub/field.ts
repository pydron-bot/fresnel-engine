import moon from './field/moon.jpg';
import cove from './field/cove.jpg';
import handling from './field/handling.jpg';
import recover from './field/recover.jpg';
import reach from './field/reach.jpg';
import crowd from './field/crowd.jpg';
import stream from './field/stream.jpg';

const entries = [
  {
    id: 'stream',
    image: stream,
    alt: 'A balloon over a river in Amber Reach',
    title: 'Amber Reach',
    topic: 'Streaming',
    text: 'Tap the meter to see the active tiles. Jump 4,096 km and watch the landscape rebuild within its memory limits.',
    guide: 'stream21',
  },
  {
    id: 'moon',
    image: moon,
    alt: 'Moonlight reflected below a sailboat',
    title: 'Moonrise',
    topic: 'Light & water',
    text: 'Drag around the sailboat. Change the hour or bring in rain to see the reflection move across the waves.',
    guide: 'moon',
  },
  {
    id: 'cove',
    image: cove,
    alt: 'Palm trees growing on a sandbar',
    title: 'Salt garden',
    topic: 'Environment',
    text: 'Orbit the sandbar. Watch the palms bend in the wind and look for ripples in the sand between the rocks.',
    guide: 'garden',
  },
  {
    id: 'handling',
    image: handling,
    alt: 'A red coupé approaching wet pavement on North Quay',
    title: 'Wet handling',
    topic: 'Vehicles',
    text: 'Drive over the blue patch, then brake. Compare the pull at each wheel and switch to the cockpit for a second pass.',
    guide: 'driving16',
  },
  {
    id: 'recover',
    image: recover,
    alt: 'A standing character at the end of the pier',
    title: 'Side step',
    topic: 'DMS balance',
    text: 'Replay the sideways shove at half speed. Watch the foot land, then try a diagonal push in Options.',
    guide: 'step17',
  },
  {
    id: 'reach',
    image: reach,
    alt: 'A pedestrian reaching for a call button',
    title: 'Call station',
    topic: 'Animation',
    text: 'Choose a button height. Watch the hand find the target as the character turns and comes to a stop.',
    guide: 'reach18',
  },
  {
    id: 'crowd',
    image: crowd,
    alt: 'Pedestrians crossing between planters',
    title: 'East Quay',
    topic: 'Navigation',
    text: 'Close the shortcut while someone is crossing. The gate waits for a clear path and the next walkers go around.',
    guide: 'crowd19',
  },
];
const byId = (id: string) => document.getElementById(id)!;
const tray = byId('filmstrip');
const hero = byId('field-photo') as HTMLImageElement;
let current = 0;
const cards = entries.map((entry, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', entry.title);
  b.title = entry.title;
  const image = new Image();
  image.alt = '';
  image.src = entry.image;
  b.append(image);
  b.onclick = () => select(i);
  tray.append(b);
  return b;
});
function select(i: number) {
  current = (i + entries.length) % entries.length;
  const entry = entries[current];
  hero.src = entry.image;
  hero.alt = entry.alt;
  byId('field-topic').textContent = String(current + 1).padStart(2, '0') + ' / 07   ·   ' + entry.topic;
  byId('field-title').textContent = entry.title;
  byId('field-description').textContent = entry.text;
  (byId('field-open') as HTMLAnchorElement).href =
    entry.id === 'stream' ? './stream-lab/index.html' : './bay/index.html?stop=' + entry.id;
  (byId('field-docs') as HTMLAnchorElement).href =
    'https://github.com/pydron-bot/fresnel-engine/blob/main/docs/roadmap/' + entry.guide + '.md';
  cards.forEach((b, index) => b.setAttribute('aria-pressed', String(current === index)));
  const selected = cards[current];
  tray.scrollLeft = selected.offsetLeft - (tray.clientWidth - selected.clientWidth) / 2;
}
byId('field-prev').onclick = () => select(current - 1);
byId('field-next').onclick = () => select(current + 1);
tray.onkeydown = (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    select(current + (e.key === 'ArrowRight' ? 1 : -1));
    cards[current].focus({ preventScroll: true });
  }
};
select(0);
