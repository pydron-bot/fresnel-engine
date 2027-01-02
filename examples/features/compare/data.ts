export const levels = ['phone', 'low', 'medium', 'high', 'ultra'] as const;
export type Tier = (typeof levels)[number];
export const metrics = ['gpu', 'cpu', 'draws', 'triangles', 'memory', 'shaders', 'compile'] as const;
export type Metric = (typeof metrics)[number];
export const captions: Record<Metric, string> = {
  gpu: 'GPU ms',
  cpu: 'CPU ms',
  draws: 'Draws',
  triangles: 'Triangles',
  memory: 'MiB',
  shaders: 'Shaders',
  compile: 'Compile ms',
};
// Static counts in one software picture stay separate from timed benchmark rows.
export type FrameCounts = {
  backend: string;
  resolution: string;
  draws?: number;
  triangles?: number;
  memory?: number;
  shaders?: number;
};
export type Reading = Partial<Record<Metric, number>> & {
  backend?: string;
  frames?: number;
  notes?: string[];
  resolution?: string;
  picture?: string;
  software?: boolean;
  frame?: FrameCounts;
  same?: string;
  error?: string;
};
export function frameCounts(reading: Reading): FrameCounts | undefined {
  const { software, backend, resolution, draws, triangles, memory, shaders } = reading;
  if (!software || !backend || !resolution || !/^\d+ × \d+$/.test(resolution)) return;
  // A time trial returns averages, which do not describe a particular frame.
  if (reading.frames !== undefined || reading.cpu !== undefined || reading.gpu !== undefined) return;
  for (const n of [draws, triangles, shaders]) {
    if (n !== undefined && (!Number.isSafeInteger(n) || n < 0)) return;
  }
  if (memory !== undefined && (!Number.isFinite(memory) || memory < 0)) return;
  return { backend, resolution, draws, triangles, memory, shaders };
}

export type Pair = { on?: Reading; off?: Reading };
export interface Report {
  device: string;
  date: string;
  version: string;
  size: string;
  rows: Partial<Record<Tier, Pair>>;
}
export type Index = Record<string, Report['rows']>;
export function cost(p: Pair | undefined, key: Metric, share: boolean) {
  const v = p?.on?.[key],
    b = p?.off?.[key];
  if (v === undefined || !Number.isFinite(v)) return;
  if (!share) return v;
  if (
    b === undefined ||
    !Number.isFinite(b) ||
    p?.on?.backend !== p?.off?.backend ||
    p?.on?.resolution !== p?.off?.resolution
  )
    return;
  return v - b;
}
export function burden(p?: Pair) {
  const gpu = cost(p, 'gpu', true),
    cpu = cost(p, 'cpu', true);
  if (gpu === undefined && cpu === undefined) return '';
  const t = Math.max(gpu ?? 0, cpu ?? 0);
  return (
    (t < 1 ? 'Light' : t < 4 ? 'Medium' : 'Heavy') +
    (gpu === undefined ? ' (CPU)' : cpu === undefined ? ' (GPU)' : '')
  );
}
export const label = (n?: number) =>
  n === undefined ? '' : Number(n.toFixed(2)).toLocaleString('en-US', { maximumFractionDigits: 2 });
export function sortCost(a: number | undefined, b: number | undefined, ascending: boolean) {
  if (a === undefined || b === undefined) return +(a === undefined) - +(b === undefined);
  return ascending ? a - b : b - a;
}
export function flags(samples: number[], hidden: boolean) {
  const notes: string[] = [];
  if (hidden) notes.push('Tab hidden during test');
  const n = Math.floor(samples.length / 3);
  if (n >= 3) {
    const median = (a: number[]) => a.sort((a, b) => a - b)[Math.floor(a.length / 2)];
    if (median(samples.slice(-n)) > 1.35 * median(samples.slice(0, n)))
      notes.push('Sustained slowdown · possible throttling');
  }
  return notes;
}
// Each baseline belongs to a particular tier. "Off" is never a single global baseline.
export const offSwitch: Record<string, string> = {
  'open-water': 'water=plain',
  grass: 'grass=0',
  decals: 'on=0',
  fur: 'coatOn=0',
  'fire-volume': 'auto=none',
  'clustered-lighting': 'lightsOn=0',
  explosions: 'auto=reset',
  'colour-grade': 'split=1&neon=0&bloom=0',
  'night-streets': 'streaks=0&steam=0',
  'post-optics': 'ssr=0&rays=0&vol=0&dof=0&lens=0&bloomOn=0&flares=0',
  'foliage-wind': 'anim=0',
  fracture: 'break=0',
  'shadows-gi': 'gi=off&shadows=off',
  'baked-light': 'baked=off',
  burning: 'autoBurn=0',
  'evening-street': 'look=clean',
  subsurface: 'sss=off',
  faces: 'sss=off',
  'living-sound': 'after=0',
  'listening-mix': 'after=0',
  'street-minds': 'after=0',
  'dense-scenery': 'mode=regular',
  'rt-trial': 'mode=painted',
  'deep-surfaces': 'mode=flat',
  'film-camera': 'mode=plain',
  glass: 'optical=0',
  'live-light': 'mode=off',
  'many-shadows': 'shadows=0',
  portals: 'live=0',
  weathering: 'age=0',
};
// Scene query, fixed step to photograph, and the cue shown beside the divider.
export const shots: Record<string, [string, number, string]> = {
  'active-ragdoll': ['auto=blast', 16, 'Phone uses a simpler floor. High adds surface detail and stronger shadows by the steps. Ultra changes the lighting subtly.'],
  animals: ['mode=lineup', 6, 'Phone, High and Ultra draw the same animals. Look along the line from the horse to the smallest animal.'],
  animation: ['', 12, 'All three settings use the same character and car. The pose and silhouette barely change from Phone to Ultra.'],
  'baked-light': ['time=dusk&view=garage&freeze=1', 5, 'Phone, High and Ultra use the same ramp. Switch to Off to see where light reflected from the ceiling warms the concrete.'],
  burning: ['', 24, 'Watch the torn edge. Phone softens the print and the fire. High sharpens both and Ultra keeps the same sheet.'],
  buildings: ['evening=1', 6, 'Look at the beams and thatch. The same cottage geometry runs on Phone, High and Ultra.'],
  cloth: ['', 14, 'Phone shows one flag. High adds two flags and more folds in the canopy. Ultra keeps those folds.'],
  'clustered-lighting': ['', 6, 'High picks up more of the coloured lights than Phone. Look for extra pools of light on the floor at Ultra.'],
  'colour-grade': ['split=0', 6, 'The neon grade looks alike on Phone, High and Ultra. Use Off to see the glow disappear around the windows.'],
  'deep-surfaces': ['', 6, 'Look along the paving. High reveals more relief than Phone. Ultra looks much like High at this angle.'],
  'dense-scenery': ['', 6, 'This older capture shows the test shapes. Phone reduces the geometry. High and Ultra use clusters on WebGPU.'],
  drawings: ['preset=all', 6, 'Phone outlines the cat in broad strokes. High smooths its edges and adds a contact shadow. Ultra makes a small refinement.'],
  'dream-passage': ['p=0.44', 6, 'Phone, High and Ultra fold the same paper peaks. Zoom into the opening below the moon.'],
  'effects-system': ['mode=grid', 14, 'Phone keeps the sparks sparse. High fills in the fountain and Ultra adds particles around the bright burst.'],
  'evening-street': ['look=warm&age=28', 7, 'High fills out the Phone trees and sharpens the wet paving. Ultra looks similar. Off shows the clean street.'],
  explosions: ['auto=car', 15, 'Phone draws the flash between two trucks. High adds sparks and haze. Ultra adds a few more fragments.'],
  faces: ['view=face', 6, 'Look at the cheek and ear in the foreground. Phone, High and Ultra look similar. Off removes the warm light through the skin.'],
  'film-camera': ['split=0', 6, 'High rounds out the Phone car silhouettes. Ultra keeps the same chase shot. Try Off for the plain camera.'],
  'fire-volume': ['', 24, 'Phone and High draw particles. WebGPU Ultra gives the flame a body you can see through.'],
  flocks: ['scene=lake&warm=12', 6, 'Phone shows a small knot of birds. High spreads the flock over the lake. Ultra packs more birds into the same eight draws.'],
  'foliage-wind': ['', 10, 'Phone thins the foreground grass. High adds many more blades. Ultra keeps that cover. Try Off to stop the breeze.'],
  fracture: ['break=1', 16, 'High breaks the Phone crate and vase into smaller pieces. Ultra adds finer shards. Off shows both before impact.'],
  fur: ['', 6, 'Phone keeps the coat short. High adds visible strands. Ultra fills out the chest and the tip of the tail.'],
  furnishings: ['mode=rooms', 5, 'Phone leaves out small details. High adds fittings to the rooms and Ultra uses the same furniture.'],
  'game-feel': ['', 6, 'Phone thins the trees on the course. High fills out their crowns and Ultra keeps the same canopy.'],
  glass: ['scene=bar', 6, 'Phone, High and Ultra look close here. Follow the light through the prism and switch to Off for plain glass.'],
  grass: ['', 6, 'Phone leaves the field sparse. High fills in the blades. Ultra adds more flowers and distant cover.'],
  decals: ['', 6, 'Phone, High and Ultra keep the same marks. Choose Off to see what the single extra draw adds to the curb and brickwork.'],
  'ground-tracks': ['', 18, 'The car takes the same bend at every level. High sharpens the tire marks over Phone and Ultra adds haze in the distance.'],
  hdr: ['time=day&split=0', 6, 'On an ordinary screen Phone, High and Ultra draw the same picture. On an HDR screen, drag the divider between ordinary white and HDR, or open View > 1.0.'],
  'hyper-foliage': ['scene=tropical&atmo=golden', 6, 'High fills the gaps in the Phone palm grove with more fronds and bushes. Ultra keeps that density.'],
  'lens-light': ['moment=sunset', 8, 'Look around the lighthouse. High softens the Phone sun into a wider glow. Ultra adds rays over the water.'],
  liquids: ['tilt=15&drop=duck', 12, 'Compare the water pouring over the lip. High smooths the surface and Ultra resolves finer strands than Phone.'],
  materials: ['light=rain&wetness=0.75', 6, 'Look at the highlights on the spheres. High refines the Phone shapes and reflections. Ultra adds a finer finish.'],
  'night-streets': ['', 8, 'Phone, High and Ultra draw the same lamps. Switch to Off to remove their long reflections from the road.'],
  'open-water': ['', 6, 'Look at the wake. High adds clouds and sharper waves than Phone. Ultra puts more detail into the crests.'],
  paper: ['phase=0.62', 6, 'High adds cranes, boats and shadows to the Phone scene. Ultra shows the same folds.'],
  physics: ['at=sensor', 15, 'The poles and swinging gate stay the same across Phone, High and Ultra. Look at the edges of their shadows.'],
  planet: ['', 8, 'High fills out the Phone shoreline and sky. Ultra puts a stronger glow around the low sun.'],
  portals: ['view=door', 6, 'High fills in the trees around the Phone doorway. Ultra looks similar. Choose Off to freeze the view through the door.'],
  'post-optics': ['', 8, 'High turns the Phone floor into a mirror and adds light through the air. Ultra refines the highlights. Off removes the effects.'],
  rewind: ['at=1.78', 6, 'Phone and High stop at the same impact. High adds detail around the junction and Ultra keeps it.'],
  roadmap: ['', 14, 'Phone shows the first break in the wall. High adds shadows around the falling blocks. Ultra changes the finish slightly.'],
  rooms: ['', 6, 'Phone, High and Ultra keep the same diner. Follow the tiles through the doorway to the counter.'],
  ropes: ['', 14, 'Phone, High and Ultra keep the same lines between the mooring posts and the boat. Look along each curve.'],
  'rt-trial': ['cam=hero&freeze=1', 6, 'Phone and High paint broad light on the road. WebGPU Ultra shows the car and the signs in the reflection.'],
  scans: ['reveal=1', 8, 'Phone uses fewer points in the garden. High fills in the foliage and paving. Ultra keeps the same detail in this view.'],
  'shadows-gi': ['', 9, 'Compare the shadows of the roof beams. High softens the Phone edges. Ultra adds a subtle change in the corners.'],
  'sky-day-night': ['', 6, 'Phone shows the sun through haze. High adds scattered cloud and Ultra softens the light near the horizon.'],
  'sound-space': ['', 6, 'The listener and walls stay the same from Phone to Ultra. Walk around a corner in the lab to hear the sound change.'],
  'street-minds': ['', 9, 'High adds detail to the Phone crowd. Ultra keeps the same market. Compare Off to see how people cross the road.'],
  'world-roads': ['s=40', 5, 'High draws more detail along the roadside than Phone. Ultra keeps the same stretch of road.'],
  'living-sound': ['hour=7&go=0', 6, 'High adds geometry around the Phone pond. Ultra keeps the same view. Listen for the wildlife in the live scene.'],
  'listening-mix': ['', 6, 'Phone, High and Ultra keep the street fixed. Listen in the live scene to hear the change in the mix.'],
  'live-light': ['scene=street', 6, 'The Phone picture uses the narrow street view. High shows the full junction. Ultra increases its render resolution.'],
  'many-shadows': ['', 6, 'High adds definition to the car and its shadows over Phone. Ultra looks close to High on this stretch.'],
  'room-sound': ['', 6, 'Phone, High and Ultra trace the same reflections. Move around in the live room to hear the echo change.'],
  'material-sound': ['', 6, 'High draws the test objects in more detail than Phone. Ultra looks similar. Tap an object in the lab to hear it.'],
  'measured-body': ['', 6, 'Phone, High and Ultra draw the same body with live measurements. Try changing height, weight and build in the controls.'],
  'sound-studio': ['', 5, 'All five levels use the same 2D equalizer. Try a drum or a key in the lab to hear the sliders work.'],
  storm: ['intensity=1', 10, 'High adds trees and detail to the Phone farmhouse. Ultra keeps the same view of the funnel.'],
  'strand-hair': ['', 8, 'Phone renders ribbons. High and Ultra draw the full strand field over the same head and wind.'],
  subsurface: ['', 6, 'High sharpens the shapes on the Phone shelf. Ultra looks similar here. Off removes the glow through the spheres.'],
  terrain: ['', 7, 'Phone, High and Ultra keep the same valley and lake outline. Look at the grass on the near slope.'],
  towns: ['view=main', 4, 'The street keeps its lamp posts and fire escapes on Phone, High and Ultra. All three draw the same buildings.'],
  'tree-designer': ['forest=200', 6, 'Phone thins the branches. High fills in the crowns. Ultra keeps the same trees at this distance.'],
  vehicles: ['kind=crossover', 5, 'Phone, High and Ultra keep the same wheels and bodywork. Compare the edges of the grille.'],
  'water-interaction': [
    'extra=21&orbit=1.7',
    27,
    'Watch the wake beside the blue ball. Phone tracks four nearby bodies, High tracks 16 and Ultra tracks 24.',
  ],
  'weather-wet-streets': ['', 9, 'Look at the road under the lamps. Phone, High and Ultra show similar patches of wet pavement.'],
  weathering: ['split=0&age=65', 6, 'High frames the aged brickwork and trees in more detail than Phone. Ultra looks similar here. Off shows the new house.'],
};
export function runQuery(slug: string, tier: string, off: boolean, mode: 'photo' | 'test') {
  const q = new URLSearchParams(shots[slug]?.[0]);
  if (off) new URLSearchParams(offSwitch[slug]).forEach((v, k) => q.set(k, v));
  if (slug === 'storm' || slug === 'furnishings')
    q.set('phone', tier === 'phone' || tier === 'low' ? '1' : '0');
  q.set('tier', tier);
  q.set('qualityRun', mode);
  q.set('seed', '17');
  return q;
}

export const bases = ['feature share', 'whole page', 'off baseline'] as const;
export type Basis = (typeof bases)[number];
export function valueFor(pair: Pair | undefined, metric: Metric, basis: Basis) {
  return cost(basis === 'off baseline' ? { on: pair?.off } : pair, metric, basis === 'feature share');
}
export function columns(rows: Report['rows'], basis: Basis) {
  return metrics.filter((key) => levels.some((tier) => valueFor(rows[tier], key, basis) !== undefined));
}
export function hasPictures(rows?: Report['rows']) {
  return levels.filter((t) => rows?.[t]?.on?.picture).length >= 2;
}

/** Neighbour comparisons only. Small steps can still add up across several levels. */
export function similarSteps(rows: Report['rows']) {
  return levels.every((tier, i) => {
    const reading = rows[tier]?.on;
    return !!reading?.picture && (!i || reading.same === levels[i - 1]);
  });
}

// Points of interest on the 480 × 270 framing grid. Preserve the full photograph
// for zooming out and compare the same area that the visitor sees first.
const details: Partial<Record<string, [number, number]>> = {
  'dream-passage': [290, 159],
  liquids: [225, 122],
  'water-interaction': [318, 206],
};
export function detailRect(slug: string, width: number, height: number) {
  const point = details[slug];
  if (!point) return;
  const w = width / 4,
    h = height / 4;
  const x = Math.min(width - w, Math.max(0, (width * point[0]) / 480 - w / 2));
  const y = Math.min(height - h, Math.max(0, (height * point[1]) / 270 - h / 2));
  return { x, y, w, h };
}
export function rightTier(rows: Report['rows']): Tier {
  return rows.ultra?.on?.picture &&
    !rows.ultra.on.same &&
    levels.slice(1, 4).every((t, i) => rows[t]?.on?.same === levels[i])
    ? 'ultra'
    : 'high';
}
