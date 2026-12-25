/**
 * The scenes that are compared (`node scripts/visual/run.mjs`). Each page is opened once per renderer and gives one or
 * more pictures. Everything a picture depends on is written here: the address (tier, seed, map), where the camera
 * stands, the hour, the weather and how many frames are played first. The clock and `Math.random` are held by
 * `still.mjs`.
 *
 *  - `ready` runs in the page after each frame until it is true: loading is over, and frames stop there.
 *  - `shots[].pose` runs in the page before the picture. `shots[].frames` of 1/60 s are then played, and `settle` more
 *    during which no time passes, for what builds up over several frames (temporal anti-aliasing, clouds, late uploads).
 *  - `shots[].until` runs in the page after `pose`, once a frame that takes no time has seen it, until it is true: for a
 *    pose that has something built (another view of the same scene). The random numbers start again after it.
 *  - `shots[].moving` takes the picture of a frame in which time passes, for one that shows what moves.
 *  - `shots[].redraw` runs in the page before each frame, where a page only draws when something changed.
 *  - `shots[].exact` keeps the approved picture without loss, for one that shows numbers in flat colours: compression
 *    alone changes those more than a fault would.
 *  - `limits` replaces the ones in `compare.mjs` where a scene needs it, with the reason next to it.
 */

/** The Studio pages need room for their panels round the viewport. */
const DESK = { width: 1024, height: 600 };

const curbside = (map, view) => ({
  name: `curbside-${map}`,
  path: 'curbside-city/index.html',
  query: `map=${map}&tier=phone&play=1`,
  ready: () => window.__fresnel?.stats?.().frames >= 1,
  // Unchanged code has differed by up to 0.03% and 19.4%, and draws the same to the last digit on every machine tried.
  // With the wider limits of the others, a missing small thing went unnoticed. (Approve from
  // `build:demo`, which CI compares: the game's own build came out up to 0.24% and 44% different in small things.)
  limits: { area: 0.001, block: 0.3 },
  shots: [
    ['day', 13],
    ['night', 22],
  ].map(([when, hour]) => ({
    name: when,
    arg: { hour, ...view },
    pose: ({ hour, x, z, heading }) => {
      const g = window.curbsideDemo;
      g.setAutoDemo(false);
      g.setHeat(0);
      g.setWeather('clear');
      g.setTime(hour);
      if (g.onFoot) g.toggleOnFoot();
      g.setCameraMode('chase');
      g.teleport(x, z, heading);
      // Straight behind the car, without the swing there.
      g.setLook(heading + Math.PI, 0.1);
      g.camRig.snap();
    },
    frames: 20,
  })),
});

/**
 * The tier for computers: the pre-pass, reflections and motion vectors the phone tier has none of. The car is driven, so
 * that things move, and what the passes before the lit picture write is looked at by itself.
 */
const curbsideHigh = (map, view) => ({
  name: `curbside-${map}-high`,
  path: 'curbside-city/index.html',
  query: `map=${map}&tier=high&play=1&fresneldev=1`,
  ready: () => window.__fresnel?.stats?.().frames >= 1,
  shots: [
    ...[
      ['drive', 16, 'clear'],
      ['wet-night', 21, 'rain'],
    ].map(([when, hour, weather]) => ({
      name: when,
      arg: { hour, weather, ...view },
      pose: ({ hour, weather, x, z, heading }) => {
        const g = window.curbsideDemo;
        g.setHeat(0);
        g.setWeather(weather);
        g.setTime(hour);
        if (g.onFoot) g.toggleOnFoot();
        g.setCameraMode('chase');
        g.teleport(x, z, heading);
        g.setAutoDemo(true);
        g.setLook(heading + Math.PI, 0.1);
        g.camRig.snap();
      },
      frames: 45,
    })),
    ...['velocity', 'normals', 'roughness'].map((name) => ({
      name,
      arg: name,
      pose: (name) => window.__fresnelPipeline.set('view', name),
      until: () => !window.__fresnelPipeline.isApplying,
      // Motion is what changed since the last frame: with time standing still there is none, and the picture is empty.
      // (As many frames, and as much time, as the others: what follows is the same.)
      ...(name === 'velocity' ? { frames: 5, settle: 5, moving: true } : { frames: 6 }),
      exact: true,
    })),
  ],
});

export const PAGES = [
  {
    name: 'render-lab',
    path: 'render-lab/index.html',
    query: 'preset=Low&reset=1',
    ready: () => window.__fresnel?.stats?.().frames >= 1,
    shots: [{ name: 'plaza', frames: 30 }],
  },
  ...['mountain', 'tropical'].map((scene) => ({
    name: `foliage-${scene}`,
    path: 'features/hyper-foliage/index.html',
    query: `scene=${scene}&tier=medium`,
    ready: () => window.__fresnel?.stats?.().frames >= 1,
    shots: [{ name: 'hero', frames: 30 }],
  })),
  curbside('city', { x: -4, z: 48, heading: Math.PI }),
  curbside('lowkey', { x: -64, z: -10, heading: Math.PI / 2 }),
  curbside('northridge', { x: -42, z: 57, heading: Math.PI / 2 }),
  curbside('testlake', { x: -60, z: 4, heading: Math.PI / 2 }),
  curbside('sterling', { x: -60, z: -92, heading: Math.PI / 2 }),
  curbside('northpass', { x: -326, z: 330, heading: Math.PI }),
  curbside('palmera', { x: -186, z: -30, heading: Math.PI }),
  curbsideHigh('city', { x: -4, z: 48, heading: Math.PI }),
  curbsideHigh('northridge', { x: -42, z: 57, heading: Math.PI / 2 }),
  {
    name: 'tether',
    path: 'tethered/index.html',
    query: 'watch=1&seed=7&tier=medium&map=nightfall',
    // The match waits while its shaders are built, however long this machine takes: play from the first drawn frame.
    ready: () => {
      const view = window.__tether?.renderer;
      return !!view && !view.needsPrepare && !view.busy;
    },
    shots: [{ name: 'match', frames: 240 }],
  },
  {
    name: 'bay',
    path: 'bay/index.html',
    query: 'tier=phone&governor=0&stop=marina',
    ready: () => window.__fresnel?.stats?.().frames >= 1,
    shots: ['marina', 'moon'].map((view) => ({
      name: view,
      arg: view,
      pose: (id) => document.getElementById(id).click(),
      frames: 30,
    })),
  },
  {
    name: 'studio-scene',
    path: 'studio/index.html',
    query: 'sample=bay&tier=medium',
    context: { viewport: DESK },
    ready: () => /CPU submit/.test(document.getElementById('perf')?.textContent ?? ''),
    shots: [{ name: 'viewport', frames: 10 }],
  },
  {
    name: 'studio-world',
    path: 'studio/world.html',
    query: 'world=models',
    context: { viewport: DESK },
    ready: () => window.__world?.metrics.firstFrameMs !== undefined && window.__world.memory().standIns === 0,
    shots: [
      {
        name: 'viewport',
        // Up to the first windmill, close enough to see how it is made.
        pose: async () => {
          const { doc, lookAt } = window.__world;
          const [x, , z] = [...doc.tiles.values()].flatMap((t) => t.nodes).find((n) => n.model).position;
          await lookAt(x, z);
          for (let i = 0; i < 24; i++) document.querySelector('#viewport canvas').dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
        },
        redraw: () => document.querySelector('#viewport canvas').dispatchEvent(new PointerEvent('pointerleave')),
        frames: 10,
      },
    ],
  },
  {
    name: 'studio-director',
    path: 'studio/director.html',
    query: 'map=dead-air&tab=Cinema',
    context: { viewport: DESK },
    // The stage is ready once it has said so: its caption goes from "Preparing stage…" to the line spoken.
    ready: () => document.getElementById('stage')?.width > 300 && !/^(Preparing|3D)/.test(document.querySelector('.caption')?.textContent ?? 'Preparing'),
    shots: [1.6, 4.4].map((seconds) => ({
      name: `take-${seconds}s`,
      arg: seconds,
      pose: (at) => {
        document.querySelector('[aria-label="Sequence playhead"]').value = String(at);
      },
      redraw: () => document.querySelector('[aria-label="Sequence playhead"]').dispatchEvent(new Event('input')),
      frames: 3,
    })),
  },
];
