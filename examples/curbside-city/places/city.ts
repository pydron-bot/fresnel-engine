import { CURBSIDE_GRADE_TUNING, CURBSIDE_SKY_KEYS } from '../curbsideLook';
import planting from '../districtPlanting.json';
import { CURBSIDE_CITY_TRAFFIC, TOWN_SERVICES } from '../trafficProfile';
import type { CurbsidePlace } from './types';

/** Five districts on a grid by the bay. */
export const city: CurbsidePlace = {
  id: 'city',
  names: { short: 'City', full: 'The City' },
  firstRoadTo: 'sterling',
  meta: {
    name: 'THE CITY',
    tagline: '5 districts · 1,405 buildings · KEEP IT LOUD (12) + Night Shift (13)',
    defaultHour: 15.2,
    hasWater: false,
    waterLevel: -2.2,
    hasSnow: false,
    hasShark: false,
    crossingTo: [
      { targetMap: 'lowkey', label: 'Causeway to LOW KEY ISLAND', x: 460, z: 224 },
      { targetMap: 'northridge', label: 'Highway to NORTHRIDGE VALLEY', x: -450, z: -220 },
    ],
  },
  title: {
    order: 0,
    place: 'the city',
    sub: 'Back to the city',
    subFrom: { lowkey: 'To the mainland' },
    icon: 'map',
    observe: 'Watch the city',
    detail: 'Shopfronts, palms & debris',
  },
  story: { openingJob: 's1-wrongstop', sideModesAfter: 's2-noise' },
  look: {
    keys: CURBSIDE_SKY_KEYS,
    grade: CURBSIDE_GRADE_TUNING,
    sky: { clouds: 'Fair-weather cumulus', skyline: { coast: () => 1 } },
  },
  ground: { biome: null, bends: false, sea: { chop: 0.45, deep: 0x0b2938, shallow: 0x265d6e } },
  buildings: { blocks: true, pitched: 'old', awnings: true, fronts: 'neon' },
  streets: { traffic: CURBSIDE_CITY_TRAFFIC, metresPerCar: 0, always: TOWN_SERVICES },
  life: {
    wild: false,
    lightsOut: true,
    waterside: ['angler'],
    barks: {
      hello: [
        { text: 'Hi! My map’s upside down — is this Neon Mile?', role: 'tourist' },
      ],
      smalltalk: [
        { text: 'Mayor Lull wants Quietest City. Good luck gagging the pigeons.' },
        { text: 'Best pizza’s on Cobble Row. Don’t let anyone tell you different.' },
        { text: 'Doreen’s ice cream van still plays chimes before ten.' },
        { text: 'They’re fining people for whistling now. Whistling!' },
        { text: 'Rent’s up again. The view’s still a brick wall.' },
        { text: 'Three roadworks on one street. I counted.' },
        { text: 'I only came out for milk.' },
        { text: 'Rustwater smells better than it used to. Not much better.' },
        { text: 'Somebody parked across my door. Again.' },
        { text: 'That tower wasn’t there last week, I swear.' },
        { text: 'Lights on Glass Heights never go off. Who pays for that?' },
        { text: 'Pigeon looked me dead in the eye this morning.' },
        { text: 'I’d move to the island if I could stand the sand.' },
      ],
      rain: [
        { text: 'Every shelter’s full of people pretending they’re not cold.' },
      ],
      fond: [
        { text: 'Alright, legend! Keep giving the Mayor headaches!' },
      ],
    },
  },
  air: { sound: 'city', score: 'city', snowShare: 0, mist: 'sea', steam: true, afar: 'towers' },
  afterHours: {
    label: 'The City',
    legend: 'City',
    hour: 19.9,
    skyline: true,
    art: `<path fill="var(--ink)" d="M0 186L27 176V149H42V122H54V106H63V122H70V170H92V159H115L128 172H134L147 141H165V103L179 94V160H189V119H211V154H228V178L260 186V245H0Z"/>
      <path stroke="var(--gold)" stroke-width="3" d="M48 128h6m5 0h6m-17 8h6m5 0h6m-17 8h6m5 0h6m107-32v36m22-19h12m-12 9h12m-12 9h12"/>
      <path stroke="var(--neon)" stroke-width="3" d="M8 188L104 175H153L252 188M0 205H260M0 224H260M13 245L112 175M246 245L146 175M130 196V179M130 244V212"/>
      <path stroke="var(--gold)" stroke-width="2" d="M57 104V82M174 96V72"/><circle cx="174" cy="70" r="3" fill="var(--neon)"/>`,
    routes: [
      {
        name: 'Signal Run',
        brief: 'Carry a pirate radio feed through five towers. Pass through every lit gate before the signal fades.',
        limit: 105,
        gold: 49,
        pay: 650,
        gates: [
          [0, -128],
          [128, -128],
          [128, 0],
          [128, 128],
          [0, 128],
        ],
      },
      {
        name: 'Flash Point',
        minSpeed: 50,
        brief:
          'Trip three speed cameras above 50 km/h. Punch the throttle through the pink gates to keep the broadcast live.',
        limit: 145,
        gold: 69,
        pay: 1050,
        gates: [
          [-128, 128],
          [-256, 128],
          [-256, -64],
          [-256, -192],
          [-64, -192],
          [64, -192],
        ],
      },
      {
        name: 'Last Transmission',
        seal: 0.5,
        brief:
          'Bring the master tape home with at least half its seal intact. Impacts damage the seal. Repairs cannot restore it.',
        limit: 180,
        gold: 91,
        pay: 1800,
        gates: [
          [192, -192],
          [320, -192],
          [320, 0],
          [192, 0],
          [192, 192],
          [0, 192],
          [0, 0],
        ],
      },
    ],
  },
  districts: {
    kit: { arch: 'City', plant: 'Heath', halfSpan: 8.74 },
    sites: [
      { x: 0, z: -44, heading: 0, label: 'GLASS HEIGHTS', accent: '#62fafa', base: '#112a44' },
      { x: -192, z: -227, heading: 0, label: 'COBBLE ROW', accent: '#ffbe73', base: '#482331' },
      { x: 192, z: -221, heading: 0, label: 'NEON MILE', accent: '#ff65ba', base: '#310353' },
      { x: -192, z: 221, heading: 0, label: 'MAPLE FLATS', accent: '#b5e99c', base: '#0f433a' },
      { x: 192, z: 226, heading: 0, label: 'RUSTWATER DOCKS', accent: '#ff8c49', base: '#2c3347' },
    ],
    planting: planting.city,
  },
  foliage: {
    season: 'summer',
    standIns: {
      tree_round: { mix: [['maple', 3], ['oakBroad', 2], ['birch', 1]], tall: [5.4, 7] },
      tree_tall: { mix: [['spruce', 1], ['cedar', 1]], tall: [5.8, 7.4] },
      palm: { mix: [['palm', 2], ['palmTall', 1]], tall: [7.4, 9] },
      flame_tree: { mix: [['flameTree', 1]], tall: [4.8, 6] },
      hedge: { mix: [['hedge', 1]], tall: [0.95, 1.05], run: [2.8, 0.85] },
      shrub: { mix: [['shrub', 1]], tall: [0.8, 1.05] },
      shrub_flower: { mix: [['flowerShrub', 1]], tall: [0.8, 1.05] },
    },
    rows: [
      // Street trees where people live, and by the old shopfronts, with gaps for the signs.
      { roads: ['street', 'lane'], every: 21, back: 0.9, share: 0.5, mix: [['birch', 2], ['maple', 2], ['oak', 1]], tall: [5.6, 7.4] },
    ],
    cover: [
      { where: { on: ['park'] }, density: 0.6, patches: 0.4, mix: [['grass', 12], ['flowers', 1]] },
    ],
  },
  board: { ground: '#223e54', roof: 0xd7c591 },
  spawns: {
    safeHouse: { x: 9.5, z: 9.5, heading: 0 },
    policeSteps: { x: -103.96, z: 118.5, heading: 0 },
    hospitalSteps: { x: 174.67, z: -54.5, heading: 1.5708 },
  },
  start: { x: -4, z: -14, heading: Math.PI, insteadOf: { x: 9.5, z: 9.5, heading: 0 } },
  // The City Docks.
  exportBay: { x: 272, z: 224 },
  parks: true,
};
