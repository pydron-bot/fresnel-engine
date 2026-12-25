// What Curbside sounds like: every recorded sound's prompt, length (s) and level (dBFS), and every spoken line.
import { readFileSync } from 'node:fs';

const close = 'close perspective, dry, game sound effect, no music, no voices';
export const SOUNDS = {
  // Weapons
  pistol: { text: `single 9mm pistol gunshot, punchy crack with short street echo, ${close}`, seconds: 1.2, takes: 3, max: 0.9, level: -13, snap: true },
  smg: { text: 'loud gunshot, automatic rifle, single sharp crack, outdoors in a street, no voices, no music', seconds: 1, takes: 3, max: 0.4, level: -15, snap: true },
  shotgun: { text: `single pump shotgun blast, deep boom, then pump action, ${close}`, seconds: 1.8, takes: 2, max: 1.5, level: -12, snap: true },
  rocket: { text: `rocket launcher firing, whoosh and ignition roar, ${close}`, seconds: 1.8, takes: 1, max: 1.7, level: -13 },
  explosion: { text: `large car explosion, deep sub bass boom, fire roar and falling debris, no music, no voices`, seconds: 3.5, takes: 3, level: -10, fade: 0.6, snap: true },
  punch: { text: `single punch impact on body, meaty thud, ${close}`, seconds: 0.6, takes: 3, max: 0.4, level: -16, snap: true },
  throw: { text: `quick arm throw whoosh through air, ${close}`, seconds: 0.6, takes: 1, max: 0.45, level: -22 },
  taser: { text: `electric taser zap crackling discharge, ${close}`, seconds: 1, takes: 1, max: 0.8, level: -17 },
  airhorn: { text: `handheld air horn blast, one long honk, ${close}`, seconds: 1.4, takes: 1, max: 1.2, level: -14 },
  // Crashes
  crash_light: { text: `minor car fender bump, plastic and metal thud, short, ${close}`, seconds: 0.9, takes: 3, max: 0.8, level: -17, snap: true },
  crash_mid: { text: `car crash collision, crunching sheet metal, short, ${close}`, seconds: 1.5, takes: 3, max: 1.4, level: -14, snap: true },
  crash_heavy: { text: `violent high speed car crash, crumpling metal, shattering glass and debris, no music, no voices`, seconds: 2.5, takes: 3, level: -11, fade: 0.4, snap: true },
  glass: { text: `car window glass shattering, tinkling shards on asphalt, ${close}`, seconds: 1.4, takes: 2, level: -18, fade: 0.2, snap: true },
  knock: { text: `metal street lamp post and trash can knocked over by a car, clang and clatter, ${close}`, seconds: 1.5, takes: 2, level: -16, fade: 0.2, snap: true },
  splash: { text: `car plunging into deep water, huge splash, no music`, seconds: 2.5, takes: 1, level: -14, fade: 0.4, snap: true },
  // Cars
  horn: { text: ['short car horn beep, single honk, city street, no voices', 'two quick annoyed car horn honks, city street, no voices', 'single european car horn honk, slightly lower pitch, no voices'], seconds: 1, takes: 3, max: 0.9, level: -17 },
  horn_truck: { text: 'large truck air horn, single blast, city street, no voices', seconds: 1.5, takes: 1, max: 1.3, level: -15 },
  alarm: { text: 'car alarm honking and chirping repeatedly, parked car, exterior, no voices', seconds: 6, loop: true, level: -20 },
  door: { text: `car door opened and slammed shut, ${close}`, seconds: 1.2, takes: 2, level: -19 },
  skid: { text: 'race car drifting, tyres screeching and squealing on asphalt without stopping, loud, steady', seconds: 6, loop: true, use: [1.2, 4.1], level: -20, influence: 0.3 },
  eng_idle: { text: 'sports car V8 engine idling, constant steady rpm, exhaust perspective, no revving', seconds: 6, loop: true, level: -20, influence: 0.7 },
  eng_mid: { text: 'sports car V8 engine running at constant steady medium rpm under load, exhaust perspective, constant pitch, no gear change', seconds: 6, loop: true, level: -19, influence: 0.7 },
  eng_high: { text: 'sports car V8 engine screaming at constant steady high rpm under full load, exhaust perspective, constant pitch, no gear change', seconds: 6, loop: true, use: [0, 4], level: -18, influence: 0.7 },
  truck_idle: { text: 'big diesel truck engine idling, constant steady rpm, clatter, no revving', seconds: 6, loop: true, level: -20, influence: 0.7 },
  truck_run: { text: 'big diesel truck engine driving at constant steady rpm under load, constant pitch, no gear change', seconds: 6, loop: true, level: -19, influence: 0.7 },
  traffic: { text: 'single ordinary car driving at constant speed heard from the kerb, engine hum and tyre noise on asphalt, steady, no horns', seconds: 6, loop: true, level: -22, influence: 0.6 },
  // Emergency
  // The generator only makes yelps: these three are drawn from the real units' sweeps (Hz over a cycle of `seconds`).
  siren_police: { siren: 'wail', low: 620, high: 1480, seconds: 4.6, loop: true, level: -19 },
  siren_yelp: { text: 'american police car siren, fast yelp, exterior, clean, no voices, no radio', seconds: 5, loop: true, level: -19, influence: 0.6 },
  siren_ambulance: { siren: 'hilo', low: 660, high: 880, seconds: 1.24, cycles: 4, loop: true, level: -19 },
  siren_fire: { siren: 'growl', low: 260, high: 840, seconds: 7.5, loop: true, level: -18 },
  heli: { text: 'police helicopter hovering overhead, steady rotor chop, no voices', seconds: 6, loop: true, level: -18, influence: 0.6 },
  fire: { text: 'burning car fire, steady crackling and roaring flames, close, no voices', seconds: 7, loop: true, level: -21 },
  hose: { text: 'high pressure fire hose water jet spraying, steady, no voices', seconds: 5, loop: true, level: -20 },
  // People
  scream: { text: ['one woman screaming in fear, short, outdoors', 'one man shouting in fear, short, wordless, outdoors', 'one woman yelping in fright, short, outdoors', 'one man yelling in panic, wordless, short, outdoors'], seconds: 1.3, takes: 4, max: 1.2, level: -18 },
  hurt: { text: ['man grunting in pain from a hit, short', 'woman grunting in pain from a hit, short'], seconds: 0.7, takes: 2, max: 0.6, level: -19 },
  step: { text: `single footstep of a sneaker on concrete pavement, ${close}`, seconds: 0.5, takes: 4, max: 0.14, level: -26, fade: 0.05, snap: true },
  dog: { text: 'medium dog barking twice, street, outdoors', seconds: 1.2, takes: 2, level: -19 },
  cash: { text: 'cash register cha-ching with coins, short, bright, game pickup sound', seconds: 1, takes: 1, level: -19 },
  pickup: { text: 'short bright game item pickup sound, clean two note sparkle', seconds: 0.7, takes: 1, level: -20 },
  // Places
  city_day: { text: 'busy downtown city street ambience by day, distant traffic, footsteps and murmuring pedestrians, no sirens, no horns, no music', seconds: 18, loop: true, level: -26, kbps: 56 },
  city_night: { text: 'quiet city street ambience at night, distant traffic hum, faint air conditioning, occasional crickets, no sirens, no music, no voices', seconds: 18, loop: true, level: -27, kbps: 56 },
  country_day: { text: 'mountain valley forest ambience by day, birdsong and light wind in pine trees, no people, no music', seconds: 18, loop: true, level: -27, kbps: 56 },
  country_night: { text: 'forest ambience at night, crickets and an owl far away, light wind, no people, no music', seconds: 16, loop: true, level: -28, kbps: 56 },
  sea: { text: 'gentle ocean waves on a harbour beach with a few distant seagulls, no people, no music', seconds: 16, loop: true, level: -26, kbps: 56 },
  rain: { text: 'steady heavy rain falling on city street and pavement, no thunder, no voices', seconds: 12, loop: true, level: -23, kbps: 56 },
  thunder: { text: ['loud close thunder clap cracking and rolling away', 'distant deep thunder rumble rolling'], seconds: 5, takes: 2, level: -14, fade: 1 },
};

/** The places' own sounds, in a pack of their own (`ambient.pack`), fetched last. */
export const AMBIENT = {
  island_day: { text: 'lively tropical garden birdsong with steady sea breeze and gentle surf behind it, field recording, continuous, no people, no music', seconds: 14, loop: true, use: [0.2, 11], filter: 'highpass=f=120', level: -27, kbps: 56 },
  island_night: { text: 'loud chorus of tropical tree frogs and crickets at night, continuous, steady, field recording, no people, no music', seconds: 14, loop: true, level: -28, kbps: 56 },
  palms: { text: 'strong constant wind blowing through palm leaves, continuous rustling and rattling of dry fronds, steady level, no people, no music', seconds: 9, loop: true, level: -26 },
  pines: { text: 'steady wind sighing through tall pine trees on a mountainside, no birds, no people, no music', seconds: 9, loop: true, level: -26 },
  wind: { text: 'steady rushing wind heard from a convertible car at high speed, only wind, no engine, no music, no voices', seconds: 7, loop: true, level: -22, influence: 0.6 },
  murmur: { text: 'small group of people chatting quietly on a pavement, indistinct murmur, no clear words, no shouting, no music', seconds: 12, loop: true, level: -26 },
  bar_music: { text: 'laid back surf rock band playing inside a beach bar, heard muffled from the street outside through the walls, steady groove, no singing', seconds: 18, loop: true, level: -23, influence: 0.4, filter: 'lowpass=f=1500,highpass=f=70' },
  passby: { text: ['car driving past fast on a street, single whoosh of tyres and air, no horn, no voices', 'single car whooshing past close by at speed, doppler, no horn, no voices', 'van passing by quickly on a road, whoosh, no horn, no voices'], seconds: 2, takes: 3, max: 1.8, level: -18, fade: 0.5 },
  roll_road: { text: 'car tyres rolling on smooth asphalt at speed, steady road noise from inside the wheel arch, no engine, no music', seconds: 7, loop: true, use: [0.4, 5], level: -23, influence: 0.6 },
  roll_loose: { text: 'car tyres driving steadily over loose gravel, stones crunching and pinging, no engine, no music', seconds: 7, loop: true, level: -20, influence: 0.6 },
  step_grass: { text: `single footstep on short dry grass, soft, ${close}`, seconds: 0.5, takes: 3, max: 0.2, level: -28, fade: 0.06, snap: true },
  step_loose: { text: `single footstep on gravel, crunch, ${close}`, seconds: 0.5, takes: 3, max: 0.22, level: -25, fade: 0.06, snap: true },
  step_sand: { text: `single soft footstep in dry beach sand, ${close}`, seconds: 0.5, takes: 3, max: 0.24, level: -28, fade: 0.08, snap: true },
  gull: { text: ['single seagull calling twice, outdoors, no waves', 'seagull crying overhead, short, outdoors, no waves'], seconds: 1.8, takes: 2, level: -21, fade: 0.3 },
  bird: { text: ['single songbird short call in a forest, clean', 'crow cawing twice in a forest, distant, clean', 'hawk screech echoing in a mountain valley, single, clean'], seconds: 1.8, takes: 3, level: -22, fade: 0.3 },
  owl: { text: 'owl hooting twice at night in a forest, clean, no crickets', seconds: 2.4, takes: 1, level: -23, fade: 0.4 },
};

/** Palmera's fair and its band (`resort.pack`), fetched there and nowhere else. Written in `curbside-tunes.mjs`, so they cost no credits. */
export const RESORT = {
  organ: { tune: 'organ', level: -21, kbps: 40 },
  band: { tune: 'band', level: -20, kbps: 48 },
};

/** Dispatch, through a police radio: the narrow band, some grit, and squelch at each end is the game's to add. */
const RADIO = 'highpass=f=420,lowpass=f=2900,acompressor=threshold=-24dB:ratio=8:attack=3:release=60:makeup=8,asoftclip=type=tanh:threshold=0.6';
/** Stock ElevenLabs voices. */
export const VOICES = {
  dispatch: { id: 'EXAVITQu4vr4xnSDxMaL', filter: RADIO },
  a: { id: 'Xb7hH8MSUJpSbSDYk0k2' },
  b: { id: 'JBFqnCBsd6RMkjVDRZzb' },
};

const DISPATCH = {
  wanted1: 'All units, be advised. We have a disturbance.',
  wanted2: 'Suspect is running. All units, hot pursuit.',
  wanted3: 'Three star alert! Set up roadblocks, now.',
  wanted4: 'Suspect is armed and dangerous. SWAT is responding.',
  wanted5: 'All available units! Air support is inbound.',
  lost: 'Suspect lost. All units, resume patrol.',
  visual: 'We have lost visual. Scale back the response.',
  roadblock: 'Units are setting up a roadblock ahead.',
};
const PLACES = ['Glass Heights', 'Cobble Row', 'Rustwater Docks', 'Maple Flats', 'Neon Mile', 'The Marina', 'Lighthouse Point', 'Sunset Beach', 'Seagrape', 'The Strip', 'Northridge', 'Mill Flats', 'Cedar Hollow', 'Elk Meadow', 'The Pass'];

/** A line's name in the pack: its first letters, so the game can find it from the words in the bubble. */
export const lineKey = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 40);

export function voiceLines() {
  const lines = [];
  for (const [k, text] of Object.entries(DISPATCH)) lines.push({ name: 'dispatch_' + k, voice: 'dispatch', text, style: 0.1 });
  for (const p of PLACES) lines.push({ name: 'dispatch_at_' + lineKey(p), voice: 'dispatch', text: `Location, ${p}.`, style: 0.1 });
  // What people say aloud (`ALOUD`: reactions; passing remarks are silent bubbles), by a woman and a man.
  const src = readFileSync(new URL('../../examples/curbside-city/citizensAndGangs.ts', import.meta.url), 'utf8');
  const bank = src.slice(src.indexOf('CITY_BARK_BANK'), src.indexOf('};', src.indexOf('CITY_BARK_BANK')));
  const aloud = new Set([.../ALOUD[^[]*\[([^\]]*)\]/.exec(src)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]));
  const said = [...bank.matchAll(/^  (\w+): \[([\s\S]*?)^  \],/gm)].filter((m) => aloud.has(m[1])).map((m) => m[2]).join('');
  for (const [, text] of said.matchAll(/text: '([^']+)'/g)) {
    if (text.includes('{')) continue;
    for (const voice of ['a', 'b']) lines.push({ name: `${voice}_${lineKey(text)}`, voice, text });
  }
  return lines;
}
