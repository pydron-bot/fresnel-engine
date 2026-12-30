import { EXPERIMENTAL_FILES } from '../api/standing.mjs';

// Keep operational constraints near the import that a reader is about to use.
const limits = [
  [
    /^offline\//,
    'The first download needs HTTPS or localhost. Browsers can evict cached files. Each application needs its own scope.',
  ],
  [/^vite\//, 'Runs in Node during a Vite build. The dev server does not install the generated worker.'],
  [
    /^experimental\/(project|world)/,
    'Saving uses the selected storage backend. Keep an exported copy before an upgrade. A browser can clear local storage.',
  ],
  [
    /^experimental\/trees\//,
    'Phone meshes use up to 1,400 triangles per near tree. Warm the grove before play. Distant pictures need two 1024-square targets per design.',
  ],
  [
    /^experimental\/fracture\//,
    'Only a closed mesh breaks as it is. Holes are filled, and an open mesh breaks as its hull or box. Large meshes belong into a build step or behind a loading screen.',
  ],
  [
    /^experimental\/flocks\//,
    'On WebGPU only the middle of the flock is read back, so the page does not know where an animal is. WebGL 2 works on the page and bears about a tenth as many.',
  ],
  [
    /^assets\/(livelyFaces|humanoid\/(face|hair))|^audio\/speechMeter/,
    'Only the engine\'s own near bodies have a head that a lively face can stand in for. Speech opens the mouth by loudness alone. Hair is stiff, and only faces that move have its cuts.',
  ],
  [
    /^experimental\/ropes\//,
    'Ropes touch the ground and the water, but not walls, bodies or each other. Lines tied to a boat do not hold it: only a TowRope pulls. One rope has the same number of points as every other of its RopeSim.',
  ],
  [
    /^experimental\/cloth\//,
    'Cloths touch the posts, boxes and ground they are given, but not each other or themselves. All cloths of one ClothSim have the same number of points. Nothing tears.',
  ],
  [
    /^experimental\/fur\//,
    'Strands need multisampling to look fine. Only the brushing itself runs on the processor. Nothing keeps fur out of other objects, and strands sort by depth alone, so they are never truly transparent.',
  ],
  [/^experimental\//, 'Check the version when exchanging data. An older runtime can reject newer documents.'],
  [
    /^audio\/|^core\/audio|^vfx\/sfx/,
    'A browser can suspend audio until a user gesture. A scheduled sound does not guarantee audible output.',
  ],
  [
    /^ui\/(mapProjection|worldMap|radar)/,
    'The map projects the horizontal plane. It cannot separate roads at different heights.',
  ],
  [
    /^ui\/(hudLayout|hudRuntime|hudScreens)/,
    'HUD bindings depend on the values supplied by the game. Drawing a button does not implement its action.',
  ],
  [
    /^ui\/(benchmark|profiler|debugDiagnostics)/,
    'Timing changes with the browser, device and scene. Compare the same workload after warm-up.',
  ],
  [
    /^ui\/settingsSheet/,
    'Stored settings need validation on load. Provide defaults for missing or invalid values.',
  ],
  [/^input\/haptics/, 'Vibration and controller feedback depend on the device. Provide a visible cue as well.'],
  [
    /^input\/(stick|steer|pointSteering|pedalZones|aim)/,
    'Control shaping depends on input units and coordinate orientation. Test the dead zone with the intended device.',
  ],
  [/^ui\/shareText/, 'Clipboard, downloads and sharing can be blocked. Offer a way to select the text by hand.'],
  [
    /^ui\/|^input\//,
    'Interactive controls require a browser and a focused page. A keyboard path alone does not cover touch or gamepad input.',
  ],
  [
    /^physics\/(dms|articulated|bvh)/,
    'Step the solver at fixed intervals. Poses and policies depend on the humanoid joint layout. Other rigs need retargeting.',
  ],
  [
    /^physics\/(arcade|vehicle|stinger|ramp|boat|buoyant)/,
    'Vehicle contacts use simplified shapes. A visible mesh does not define a collider.',
  ],
  [
    /^physics\//,
    'Collision results depend on supplied shapes and the simulation step. Fast motion can cross thin obstacles between samples.',
  ],
  [
    /^ai\//,
    'An agent sees the supplied graph and nearby state. Moving scenery does not update a route automatically.',
  ],
  [
    /^assets\/(humanoid|character)/,
    'Parts, clips and bone masks require compatible rigs. Mesh geometry alone cannot supply animation tracks.',
  ],
  [
    /^assets\//,
    'Models must carry the expected material and vertex attributes. A missing asset still needs an application fallback.',
  ],
  [
    /^world\/(astronomy|eclipses|solarSystem|meteors|contrails)/,
    'Positions are approximations for rendering. Check the time units on each parameter before combining calculations.',
  ],
  [
    /^world\/(weather|wind|timeOfDay)/,
    'Changes describe the simulated world. The game must apply them to lighting, audio or motion.',
  ],
  [
    /^world\/(city|urban|facade|lamp|street|worldLight|steam|.*Shading)/,
    'Visual detail does not create traffic routes or collision geometry. Share maps and materials across repeated blocks.',
  ],
  [
    /^world\//,
    'World coordinates and generated features must use the same scale. Visual geometry needs separate collision data.',
  ],
  [
    /^webgpu\/(game|core)\/(perf|gpuTimer|benchmark)|^core\/(frame|bench|session)/,
    'CPU frame time includes waiting. GPU timing requires device support. Software rendering cannot predict a phone’s frame rate.',
  ],
  [
    /^webgpu\/(core\/renderer|game\/gamePipeline|game\/worldSlot)/,
    'WebGPU depends on the browser and adapter. The WebGL 2 fallback has lower limits. Release owned resources on shutdown.',
  ],
  [
    /^webgpu\/(sky|water)/,
    'Rendering cost grows with view size and sample count. A weather or water shader does not move game objects by itself.',
  ],
  [
    /^webgpu\/(terrain|foliage)/,
    'Large atlases can exhaust phone memory. Share the material library and dispose of unused maps.',
  ],
  [
    /^webgpu\/core\/(meshLod|occlusion|instanceCuller)/,
    'Bounds must cover the whole object as it moves. Missing or stale bounds can hide visible geometry.',
  ],
  [
    /^webgpu\/core\/assets/,
    'Asset paths are resolved against the configured base URL. Hosting the engine does not install sample textures.',
  ],
  [
    /^webgpu\/tools\//,
    'Developer tools may change the workload. Confirm results on the target device with the same quality settings.',
  ],
  [
    /^webgpu\/game\//,
    'Scene resources belong to a specific renderer. Free the old scene before discarding its renderer.',
  ],
  [
    /^webgpu\/core\/(world|timing|features|appInfo)/,
    'Capabilities and settings are local to the current application. A setting can require additional scene data.',
  ],
  [
    /^webgpu\/|^render\//,
    'Shader nodes describe GPU work. They produce no pixels until connected to a material or pass and rendered with compatible inputs.',
  ],
  [/^vfx\//, 'Visible effects are separate from collision and damage. Size particle pools for the target device.'],
  [
    /^combat\//,
    'Damage and hit queries depend on game-supplied state. Drawing a projectile does not run hit detection.',
  ],
  [
    /^core\/(random|math2d)/,
    'Reproducibility depends on identical input and call order. A different time step can change results.',
  ],
  [
    /^core\/events/,
    'Handlers run synchronously. Unsubscribe when the owner goes away to avoid duplicate responses.',
  ],
  [
    /^core\/storage/,
    'Browser storage can be disabled, full or cleared. Keep an independent copy of important saves.',
  ],
  [
    /^core\/(quality|gpuGovernor)/,
    'A quality tier is an initial choice. Check actual frame time before raising the rendering budget.',
  ],
  [
    /^core\/(loop|steps|eventTime)/,
    'Work on the main thread can delay input. Keep per-step work bounded and yield between large batches.',
  ],
  [
    /^core\/|^kits\//,
    'State belongs to the running game. Keep a separate copy of anything that must survive a restart.',
  ],
  [
    /^animation\//,
    'Playback needs compatible tracks and a time step from the host game. It does not advance automatically.',
  ],
  [/^version/, 'Identifies this package build. It does not indicate adapter or browser capabilities.'],
];

const specific = {
  mulberry32: 'The generator repeats for the same seed. Use it for repeatable simulation draws.',
  GamePipeline:
    'Create it asynchronously. The browser chooses the available graphics backend. Release the pipeline before moving to a new renderer.',
  GameSky: 'Update it when the camera moves. Setting the clock does not advance game simulation.',
  ActionInput: 'Held controls and one-shot presses have different lifetimes. Clear both on focus loss.',
  SessionRecorder: 'Start returns null without a frame probe. A session records timings locally.',
  installOffline:
    'Needs HTTPS or localhost. Registration alone does not mean the download finished. Wait for the ready state.',
  GameProject: 'Commit changes through the project. The memory backend disappears when the process ends.',
  writeProjectArchive: 'Writes an archive in memory. Keep or download the returned Blob before closing the page.',
  drawLaunchImages:
    'Only iPhones and iPads use these pictures, and only as they were when the game was added to the Home Screen. It cannot change them afterwards.',
  watchOffline: 'Reports nothing until installOffline has run. It cannot start a download.',
  retryFetch:
    'Covers GET requests that use fetch, by default to the page’s own address. Call it before anything wraps the page’s timers. Pictures that load through an image element are not tried again.',
  setPowerGrid:
    'Darkens lights that the shared world light draws. Traffic signals, sound and people need their own reaction.',
  headlightWash: 'Black unless the headlight mode is surface. It has no shadows, so the light passes through walls.',
  headlightWetStreak: 'Black unless the headlight mode is surface. Mix it in by how wet the ground is.',
  deferredHeadlightsNode:
    'Needs a finished depth and normal picture, so it cannot light glass or particles. Only the first slot can have a shadow.',
  vehicleSpeed: 'Reports the magnitude of the velocity. Use forwardSpeed for signed travel.',
  Reading: 'A missing sample carries a reason. Treating it as zero distorts averages.',
};
export function limitation({ standing, kind, source, name }) {
  const limit = specific[name] ?? limits.find(([re]) => re.test(source))?.[1];
  if (!limit && standing === 'supported') throw Error('Document constraints for ' + source);
  return [
    standing === 'experimental' ? 'Experimental. This may change or disappear in any release.' : '',
    EXPERIMENTAL_FILES[source] ? EXPERIMENTAL_FILES[source] + '.' : '',
    kind === 'type' ? 'TypeScript only. This type cannot validate incoming data at runtime.' : '',
    limit,
  ]
    .filter(Boolean)
    .join(' ');
}
