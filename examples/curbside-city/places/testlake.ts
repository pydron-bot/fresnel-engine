import { CURBSIDE_GRADE_TUNING, CURBSIDE_SKY_KEYS } from '../curbsideLook';
import planting from '../districtPlanting.json';
import { CURBSIDE_CITY_TRAFFIC, TOWN_SERVICES } from '../trafficProfile';
import { medianBeds } from './lowkey';
import type { CurbsidePlace } from './types';

/** Rushes round the lake's inner beach, clear of both bridgeheads. */
function rushes() {
  const beds: { x: number; z: number; scale: number }[] = [];
  for (let j = 0; j < 54; j++) {
    const a = j * Math.PI / 27;
    if (Math.abs(Math.cos(a)) < 0.28 || j % 5 === 0) continue;
    for (let k = 0; k < 3; k++) {
      const t = a + k * 0.021;
      const offset = 0.45 + 0.96 * Math.sin(j * 23 + k * 2);
      beds.push({
        x: 75 + (48 + offset) * Math.cos(t),
        z: 75 + (38 + offset) * Math.sin(t),
        scale: 0.95 + Math.sin(13 * j + k) * 0.37,
      });
    }
  }
  return beds;
}

/** A lake with a bridge over it: the driving sandbox, off the title's list. */
export const testlake: CurbsidePlace = {
  id: 'testlake',
  names: { short: 'Test Lake', full: 'Test Lake' },
  meta: {
    name: 'TEST LAKE',
    tagline: 'Lakeside bridge, overpass deck & driving sandbox',
    defaultHour: 16.4,
    hasWater: true,
    waterLevel: -0.25,
    hasSnow: false,
    hasShark: false,
    crossingTo: [
      { targetMap: 'city', label: 'Return to THE CITY', x: 0, z: -120 },
    ],
  },
  title: {
    order: 2,
    hidden: true,
    place: 'the lake',
    sub: 'Another map',
    icon: 'map',
    observe: 'Watch the city',
    detail: 'Sport drive, trees & debris',
  },
  story: { openingJob: null, sideModesAfter: null },
  look: {
    keys: CURBSIDE_SKY_KEYS,
    grade: CURBSIDE_GRADE_TUNING,
    sky: { show: 'meteors', ridges: 'hills', clouds: 'Fair-weather cumulus' },
  },
  ground: { biome: 'meadow', bends: false, sea: { chop: 0.45, deep: 0x0b2938, shallow: 0x265d6e, bottom: 0x4f523c, calmBase: 0.03, waveScale: 0.35, deepLerp: 0.32, surfScale: 0.28, facetScale: 1.55, shelter: 0.28 } },
  buildings: { blocks: false, pitched: 'old', awnings: true },
  streets: { traffic: CURBSIDE_CITY_TRAFFIC, metresPerCar: 50, always: TOWN_SERVICES },
  life: {
    wild: false,
    waterside: ['angler', 'beach'],
    barks: {
      smalltalk: [
        { text: 'Water’s flat as a plate this {time}.' },
        { text: 'They close half the road to test cars. Nobody asks what for.' },
        { text: 'Caught one this big. No, I haven’t got a photo.' },
        { text: 'Main Street’s one street, but it’s a good one.' },
      ],
    },
  },
  air: { sound: 'island', score: 'lowkey', snowShare: 0, mist: 'sea', afar: 'hills' },
  afterHours: {
    label: 'Test Lake',
    legend: 'Lake',
    hour: 20.6,
    palette: { ink: '#201331', glow: '#3d235b', neon: '#cf99ff', gold: '#94faff', dusk: '#ff547d' },
    art: `<path fill="var(--ink)" d="M0 158L43 145L85 161L123 148L171 166L208 147L260 161V171H0Z"/>
      <path stroke="var(--ink)" stroke-width="5" d="M53 196V94M204 196V94"/>
      <path stroke="var(--ink)" stroke-width="3" d="M17 184L53 99Q129 218 204 99L249 184M77 129V180M105 151V180M153 151V180M181 129V180"/>
      <path stroke="var(--neon)" stroke-width="6" d="M10 184H250"/>
      <path fill="var(--ink)" d="M90 245L118 187H142L170 245Z"/>
      <path stroke="var(--gold)" stroke-width="3" d="M130 237V218M130 209V195M48 197H89M169 197H208M175 224H215M66 211H88M195 208H246"/>
      <g fill="var(--ink)"><path d="M55 96V64H103V96Z"/><path d="M206 96V64H254V96Z"/></g>
      <path fill="#ffeec9" id="buoy-flag" d="M55 64H71V80H87V96H71V80H55ZM87 64H103V80H87Z"/>
      <use href="#buoy-flag" x="151"/>`,
    routes: [
      {
        name: 'Bait Run',
        brief: 'Cross the lake with live bait for the east bank. Deliver at 15 km/h or less.',
        limit: 85,
        gold: 42,
        pay: 550,
        maxSpeed: 15,
        start: [0, 0],
        gates: [
          [75, 0],
          [75, 170],
          [150, 150],
          [150, 0],
        ],
      },
      {
        name: 'High Span',
        brief: 'Take the high bridge. Hit 45 km/h at three pink gates, then brake for the turns.',
        limit: 135,
        gold: 65,
        pay: 1100,
        minSpeed: 45,
        start: [-150, -150],
        gates: [
          [-150, -75],
          [150, -75],
          [150, -150],
          [0, -150],
          [0, 0],
          [-150, 0],
        ],
      },
      {
        name: 'Regatta Trophy',
        brief: 'Bring the trophy back via Southside. Keep 75% of the seal and arrive at 10 km/h or less.',
        limit: 155,
        gold: 82,
        pay: 1850,
        seal: 0.75,
        maxSpeed: 10,
        start: [150, 0],
        gates: [
          [150, -75],
          [150, -150],
          [0, -150],
          [-75, -150],
          [-150, -150],
          [-150, -75],
          [-150, 0],
          [-150, 150],
          [0, 150],
          [75, 170],
          [75, 0],
        ],
      },
    ],
  },
  districts: {
    kit: { arch: 'Lake', plant: 'Rushes', halfSpan: 12.74 },
    sites: [{ x: -24, z: 0, heading: Math.PI / 2, label: 'TEST LAKE', accent: '#6ce0be', base: '#194247' }],
    beds: () => [...medianBeds(() => 0)(), ...rushes()],
    planting: planting.testlake,
  },
  foliage: {
    season: 'summer',
    standIns: {
      palm: { mix: [['palm', 1], ['palmTall', 1]], tall: [7.2, 9.4] },
      tree_round: { mix: [['oakBroad', 1], ['maple', 1]], tall: [4.8, 6.4] },
      tree_tall: { mix: [['fir', 2], ['spruce', 1]], tall: [5.6, 8] },
      flame_tree: { mix: [['flameTree', 1]], tall: [4.8, 6] },
      shrub: { mix: [['shrub', 1]], tall: [0.8, 1.1] },
      shrub_flower: { mix: [['flowerShrub', 1]], tall: [0.8, 1.1] },
    },
    cover: [
      { where: { on: ['land'] }, density: 0.4, patches: 0.5, mix: [['grass', 10], ['tallGrass', 1], ['flowers', 1]] },
    ],
    bladeGrass: {
      lawnHeight: [0.05, 0.08],
      meadowHeight: [0.20, 0.40],
      lawnMargin: 10.0,
      inset: 0.45,
      shoreInset: 1.9,
      medianGrass: true,
      flowerBoost: 2.8,
    },
  },
  board: { ground: '#3f5b4d', roof: 0xd7c591 },
  spawns: {
    safeHouse: { x: -60, z: 6, heading: 1.5708 },
    policeSteps: { x: -60, z: 6, heading: 1.5708 },
    hospitalSteps: { x: -60, z: 6, heading: 1.5708 },
  },
};
