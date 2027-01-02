import { studioGameKits } from './scripts/studio-game-kit.mjs';
import { smallModels } from './scripts/assets/ship.mjs';
import { tetherArenas } from './scripts/tether-arenas.ts';
import { tetherRoomVersion } from './scripts/tether-room-version.ts';
import { dirname, relative, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { hasPictures, columns, type Index } from './examples/features/compare/data';
import { defineConfig } from 'vite';
import { townPlayer } from './scripts/town-player.mjs';
import { playerModule } from './scripts/studio-player.mjs';
import { docsDev } from './scripts/docs/dev.mjs';

// These labs supply their own panels instead of the common shell.
const separateCompareButton = new Set([
  'animals',
  'buildings',
  'deep-surfaces',
  'skin-materials',
  'drawings',
  'dream-passage',
  'effects-system',
  'evening-street',
  'film-camera',
  'furnishings',
  'glass',
  'liquids',
  'live-light',
  'many-shadows',
  'paper',
  'material-sound',
  'portals',
  'room-sound',
  'roadmap',
  'rooms',
  'rt-trial',
  'storm',
  'towns',
  'vehicles',
  'weathering',
]);

// Single version source for HTML badges (`%VITE_APP_VERSION%`) and `import.meta.env.VITE_APP_VERSION`.
process.env.VITE_APP_VERSION = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')).version;

export default defineConfig({
  root: 'examples',
  base: './',
  plugins: [smallModels(resolve(__dirname, 'examples/public')), docsDev(), studioGameKits(), townPlayer(), tetherArenas(resolve(__dirname, 'examples/tethered')), {
    name: 'quality-run',
    transformIndexHtml: { order: 'pre', handler(html, ctx) {
      const lab = /\/features\/(?:([^/]+)\/)?index\.html$/.exec(ctx.filename);
      if (!lab) return html;
      // Don't spend a request on /favicon.ico for labs without their own icon.
      if (!/rel=["']icon["']/.test(html)) html = html.replace('<head>', '<head><link rel="icon" href="data:,">');
      // Inline availability alone. Opening a lab fetches no picture, report or index.
      const file = resolve(process.env.QUALITY_PREVIEW ?? 'examples/public/quality', 'index.json');
      const index: Index = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
      const pics = lab[1] ? hasPictures(index[lab[1]]) : Object.values(index).some(hasPictures);
      const measured = !lab[1] && Object.values(index).some(rows => columns(rows, 'whole page').length);
      return html.replace('<head>', '<head>' + (pics ? '<meta name="quality-pictures" content="yes">' : '') +
        (separateCompareButton.has(lab[1]) ? '<meta name="quality-button" content="yes">' : '') +
        (measured ? '<meta name="quality-costs" content="yes">' : '') +
        (lab[1] ? '<script type="module" src="/features/compare/bootstrap.ts"></script>' : ''));
    } },
  }, {
    // Studio visits three entries for each new project. Resolving the full engine
    // one module at a time can exhaust Chromium's request queue on return.
    // Bundle their static code from source. Vite still loads the tools on demand.
    name: 'studio-entries-dev',
    apply: 'serve',
    enforce: 'pre',
    async load(id) {
      if (!['home', 'project/page', 'shell/main'].some(entry => id === resolve(__dirname, 'examples/studio', entry + '.ts'))) return;
      const { build } = await import('esbuild');
      const result = await build({
        absWorkingDir: __dirname,
        entryPoints: [id],
        tsconfig: 'tsconfig.examples.json',
        target: 'es2022',
        format: 'esm',
        packages: 'external',
        plugins: [{
          name: 'defer-to-vite',
          setup(builder) {
            builder.onResolve({ filter: /^\./ }, args => {
              if (args.kind !== 'dynamic-import' && !/\.css$/.test(args.path)) return;
              const file = resolve(args.resolveDir, args.path);
              return { path: './' + relative(dirname(id), file).split('\\').join('/'), external: true };
            });
          },
        }],
        bundle: true,
        write: false,
        metafile: true,
        sourcemap: 'inline',
      });
      for (const source of Object.keys(result.metafile.inputs)) this.addWatchFile(resolve(__dirname, source));
      return result.outputFiles[0].text;
    },
  }, {
    name: 'reference-dev',
    configureServer(server) {
      let pages: Map<string, string> | undefined;
      server.watcher.on('change', () => { pages = undefined; });
      server.middlewares.use('/learn', async (req, res, next) => {
        const key = req.url?.slice(1).split('?')[0] ?? '';
        if (!/^[a-z]+\.json$|^first-release\.md$/.test(key)) return next();
        try {
          pages ??= await (await import('./scripts/learning/files.mjs')).learningFiles();
          const data = pages.get(key);
          if (!data) return next();
          res.setHeader('Content-Type', key.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8');
          res.end(data);
        } catch (error) { next(error); }
      });
    },
  }, {
    name: 'studio-player',
    resolveId(id) { if (id === 'virtual:studio-forest' || id === 'virtual:studio-player' || id === 'virtual:studio-motion' || id === 'virtual:studio-mission') return '\0' + id; },
    load(id) { if (id === '\0virtual:studio-forest') return playerModule(true,true,true); if (id === '\0virtual:studio-player') return playerModule(); if (id === '\0virtual:studio-motion') return playerModule(false,true); if (id === '\0virtual:studio-mission') return playerModule(true); },
  }, {
    name: 'fresnel-studio-entry',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (ctx.server && ctx.filename === resolve(__dirname, 'examples/index.html')) {
          return html.replaceAll('./tether/index.html', './tethered/index.html').replaceAll('./curbside/index.html', './curbside-city/index.html');
        }
        const specialist = (source: string) =>
          source.replace('</body>', '<script type="module" src="../studio/shell/return.ts"></script></body>');
        if (ctx.filename === resolve(__dirname, 'examples/curbside-city/index.html'))
          return html.replace('</body>', '<script type="module" src="../studio/driveReturn.ts"></script></body>');
        if (['studio/curbside', 'studio/director', 'tethered/editor'].some(page => ctx.filename === resolve(__dirname, 'examples/' + page + '.html')))
          return specialist(html);
        if (ctx.filename === resolve(__dirname, 'examples/studio/music.html'))
          return specialist(readFileSync(resolve(__dirname, 'tools/editor/music.html'), 'utf8').replace('<a href="./index.html" title="Back to the scene editor">', '<a href="./home.html" title="Studio home">'));
        if (ctx.filename === resolve(__dirname, 'examples/studio/world.html'))
          return readFileSync(resolve(__dirname, 'tools/editor/world.html'), 'utf8').replace('<strong>◩ WORLDS</strong>', '<a class="home" href="./home.html" aria-label="Studio home">◩</a><strong>WORLDS</strong>');
        return ctx.filename === resolve(__dirname, 'examples/studio/index.html')
          ? readFileSync(resolve(__dirname, 'tools/editor/index.html'), 'utf8')
              .replace('https://deeek.org/fresnel-engine/studio/director.html', './director.html')
              .replace('<strong><span>◩</span> FRESNEL</strong>', '<a class="home" href="./home.html" aria-label="Studio home">◩</a><strong>FRESNEL</strong>')
          : html;
      },
    },
  }, {
    // Every page, also those written from another file above: tapping fast doesn't zoom it.
    name: 'quick-taps',
    transformIndexHtml: { order: 'pre', handler: (html) => html.replace('</body>', '<script type="module" src="/quickTaps.ts"></script></body>') },
  }],
  define: {
    __TETHER_RULES__: JSON.stringify(tetherRoomVersion()),
    __VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(__dirname,'examples/tethered/release.json'),'utf8')).version),
    __BUILD__: JSON.stringify(`fresnel-${process.env.VITE_APP_VERSION}`),
  },
  worker: { format: 'es' },
  resolve: {
    alias: [
      { find: /^fresnel-engine\/offline$/, replacement: resolve(__dirname, 'src/offline/index.ts') },
      { find: "fresnel-engine/experimental", replacement: resolve(__dirname, "src/experimental/index.ts") },
      { find: /^fresnel-engine\/webgpu$/, replacement: resolve(__dirname, 'src/webgpu/index.ts') },
      { find: /^fresnel-engine\/urban$/, replacement: resolve(__dirname, 'src/kits/urban/index.ts') },
      { find: /^fresnel-engine\/vehicles$/, replacement: resolve(__dirname, 'src/kits/vehicles/index.ts') },
      { find: /^fresnel-engine\/characters$/, replacement: resolve(__dirname, 'src/kits/characters/index.ts') },
      { find: /^fresnel-engine\/combat$/, replacement: resolve(__dirname, 'src/kits/combat/index.ts') },
      { find: /^fresnel-engine\/stylized$/, replacement: resolve(__dirname, 'src/kits/stylized/index.ts') },
      { find: /^fresnel-engine$/, replacement: resolve(__dirname, 'src/index.ts') },
    ],
  },
  server: { port: 5181, host: true },
  build: {
    target: 'es2022',
    outDir: '../dist-demo',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // three.core.js is shared by the WebGL (`three`) and WebGPU (`three/webgpu`) builds: keep it in its own chunk
          // so WebGL-only demos never download WebGPURenderer/TSL and the Render Lab demo never downloads WebGLRenderer.
          if (id.includes('node_modules/three/build/three.core')) return 'three-core';
          if (id.includes('node_modules/three/build/three.webgpu') || id.includes('node_modules/three/build/three.tsl')) return 'three-webgpu';
          if (id.includes('node_modules/three/build/three.module')) return 'three-vendor';
          return undefined;
        },
      },
      input: {
        stormTrials: resolve(__dirname, 'examples/storm-trials/index.html'),
        bay: resolve(__dirname, "examples/bay/index.html"),
        firstGame: resolve(__dirname, 'examples/first-game/index.html'),
        frameLab: resolve(__dirname, 'examples/frame-lab/index.html'),
        courtyard: resolve(__dirname, 'examples/courtyard/index.html'),
        fromThree: resolve(__dirname, 'examples/from-three/index.html'),
        streamLab: resolve(__dirname, 'examples/stream-lab/index.html'),
        replayLab: resolve(__dirname, 'examples/replay/index.html'),
        syncLab: resolve(__dirname, 'examples/sync-lab/index.html'),
        directorStudio: resolve(__dirname, "examples/studio/director.html"),
        townDesigner: resolve(__dirname, 'examples/studio/towns.html'),
        curbsideStudio: resolve(__dirname, "examples/studio/curbside.html"),
        musicStudio: resolve(__dirname, "examples/studio/music.html"),
        studioHome: resolve(__dirname, 'examples/studio/home.html'),
        studioLanguages: resolve(__dirname, 'examples/studio/languages.html'),
        studioFaces: resolve(__dirname, 'examples/studio/faces.html'),
        studioTrees: resolve(__dirname, 'examples/studio/trees.html'),
        studioShell: resolve(__dirname, 'examples/studio/shell.html'),
        studioProject: resolve(__dirname, 'examples/studio/project.html'),
        studioRooms: resolve(__dirname, 'examples/studio/rooms.html'),
        studioProfiler: resolve(__dirname, 'examples/studio/profiler.html'),
        worlds: resolve(__dirname, 'examples/studio/world.html'),
        studio: resolve(__dirname, 'examples/studio/index.html'),
        roadmap: resolve(__dirname, 'examples/features/roadmap/index.html'),
        hub: resolve(__dirname, 'examples/index.html'),
        milestones: resolve(__dirname, 'examples/milestones/index.html'),
        tetherTrials: resolve(__dirname, 'examples/tether-trials/index.html'),
        tether: resolve(__dirname, 'examples/tether-arena/index.html'),
        tethered: resolve(__dirname, 'examples/tethered/index.html'),
        tetheredEditor: resolve(__dirname, 'examples/tethered/editor.html'),
        tetheredLab: resolve(__dirname, 'examples/tethered/lab.html'),
        tetheredAnim: resolve(__dirname, 'examples/tethered/anim.html'),
        alpine: resolve(__dirname, 'examples/alpine-sandbox/index.html'),
        curbside: resolve(__dirname, 'examples/curbside-city/index.html'),
        collision: resolve(__dirname, 'examples/collision-arena/index.html'),
        exogenesis: resolve(__dirname, 'examples/exogenesis/index.html'),
        signoff: resolve(__dirname, 'examples/signoff/index.html'),
        starter: resolve(__dirname, 'examples/gpu-starter/index.html'),
        renderlab: resolve(__dirname, 'examples/render-lab/index.html'),
        formations: resolve(__dirname, 'examples/cloud-lab/formations.html'),
        cloudlab: resolve(__dirname, 'examples/cloud-lab/index.html'),
        curbsideUi: resolve(__dirname, 'examples/curbside-ui/index.html'),
        curbsideFrontDoor: resolve(__dirname, 'examples/curbside-front-door/index.html'),
        phase6: resolve(__dirname, 'examples/phase6-showcase/index.html'),
        phase6More: resolve(__dirname, 'examples/phase6-more/index.html'),
        mapLeftovers: resolve(__dirname, 'examples/map-leftovers/index.html'),
        lookGrade: resolve(__dirname, 'examples/look-grade/index.html'),
        vfx: resolve(__dirname, 'examples/vfx-showcase/index.html'),
        sfxlab: resolve(__dirname, 'examples/vfx-sfxlab/index.html'),
        clusteredLighting: resolve(__dirname, 'examples/clustered-lighting/index.html'),
        features: resolve(__dirname, 'examples/features/index.html'),
        featMaterials: resolve(__dirname, 'examples/features/materials/index.html'),
        featSubsurface: resolve(__dirname, 'examples/features/subsurface/index.html'),
        featVehicles: resolve(__dirname, 'examples/features/vehicles/index.html'),
        roomStudy: resolve(__dirname, 'examples/room-study/index.html'),
        featFurnishings: resolve(__dirname, 'examples/features/furnishings/index.html'),
        featRooms: resolve(__dirname, 'examples/features/rooms/index.html'),
        featTowns: resolve(__dirname, 'examples/features/towns/index.html'),
        featBuildings: resolve(__dirname, 'examples/features/buildings/index.html'),
        featTrees: resolve(__dirname, 'examples/features/tree-designer/index.html'),
        featClustered: resolve(__dirname, 'examples/features/clustered-lighting/index.html'),
        featFur: resolve(__dirname, 'examples/features/fur/index.html'),
        featExplosions: resolve(__dirname, 'examples/features/explosions/index.html'),
        featFireVolume: resolve(__dirname, 'examples/features/fire-volume/index.html'),
        featGrade: resolve(__dirname, 'examples/features/colour-grade/index.html'),
        featWeather: resolve(__dirname, 'examples/features/weather-wet-streets/index.html'),
        featWater: resolve(__dirname, 'examples/features/water-interaction/index.html'),
        featOpenWater: resolve(__dirname, 'examples/features/open-water/index.html'),
        featLiquids: resolve(__dirname, 'examples/features/liquids/index.html'),
        featNight: resolve(__dirname, 'examples/features/night-streets/index.html'),
        featSky: resolve(__dirname, 'examples/features/sky-day-night/index.html'),
        featFoliage: resolve(__dirname, 'examples/features/foliage-wind/index.html'),
        featHyperFoliage: resolve(__dirname, 'examples/features/hyper-foliage/index.html'),
        featDenseScenery: resolve(__dirname, 'examples/features/dense-scenery/index.html'),
        featGrass: resolve(__dirname, 'examples/features/grass/index.html'),
        featBakedLight: resolve(__dirname, 'examples/features/baked-light/index.html'),
        featTerrain: resolve(__dirname, 'examples/features/terrain/index.html'),
        featShadowsGi: resolve(__dirname, 'examples/features/shadows-gi/index.html'),
        featPostOptics: resolve(__dirname, 'examples/features/post-optics/index.html'),
        featMeasuredBody: resolve(__dirname, 'examples/features/measured-body/index.html'),
        featStrandHair: resolve(__dirname, 'examples/features/strand-hair/index.html'),
        featActiveRagdoll: resolve(__dirname, 'examples/features/active-ragdoll/index.html'),
        featPhysics: resolve(__dirname, 'examples/features/physics/index.html'),
        featPlanet: resolve(__dirname, 'examples/features/planet/index.html'),
        featWorldRoads: resolve(__dirname, 'examples/features/world-roads/index.html'),
        featDressingRoom: resolve(__dirname, 'examples/features/dressing-room/index.html'),
        featFaces: resolve(__dirname, 'examples/features/faces/index.html'),
        featStreetMinds: resolve(__dirname, 'examples/features/street-minds/index.html'),
        featDecals: resolve(__dirname, 'examples/features/decals/index.html'),
        featBurning: resolve(__dirname, 'examples/features/burning/index.html'),
        featGameFeel: resolve(__dirname, 'examples/features/game-feel/index.html'),
        featRopes: resolve(__dirname, 'examples/features/ropes/index.html'),
        featCloth: resolve(__dirname, 'examples/features/cloth/index.html'),
        featFlocks: resolve(__dirname, 'examples/features/flocks/index.html'),
        featFracture: resolve(__dirname, 'examples/features/fracture/index.html'),
        featScans: resolve(__dirname, 'examples/features/scans/index.html'),
        featGroundTracks: resolve(__dirname, 'examples/features/ground-tracks/index.html'),
        featLensLight: resolve(__dirname, 'examples/features/lens-light/index.html'),
        featRoomSound: resolve(__dirname, 'examples/features/room-sound/index.html'),
        featMaterialSound: resolve(__dirname, 'examples/features/material-sound/index.html'),
        featLivingSound: resolve(__dirname, 'examples/features/living-sound/index.html'),
        featListeningMix: resolve(__dirname, 'examples/features/listening-mix/index.html'),
        featSoundStudio: resolve(__dirname, 'examples/features/sound-studio/index.html'),
        featSoundSpace: resolve(__dirname, 'examples/features/sound-space/index.html'),
        featAnimation: resolve(__dirname, 'examples/features/animation/index.html'),
        featAnimals: resolve(__dirname, 'examples/features/animals/index.html'),
        featEffectsSystem: resolve(__dirname, 'examples/features/effects-system/index.html'),
        featRewind: resolve(__dirname, 'examples/features/rewind/index.html'),
        featStorm: resolve(__dirname, 'examples/features/storm/index.html'),
        featEveningStreet: resolve(__dirname, 'examples/features/evening-street/index.html'),
        featDrawings: resolve(__dirname, 'examples/features/drawings/index.html'),
        featPaper: resolve(__dirname, 'examples/features/paper/index.html'),
        featDreamPassage: resolve(__dirname, 'examples/features/dream-passage/index.html'),
        featLiveLight: resolve(__dirname, 'examples/features/live-light/index.html'),
        featManyShadows: resolve(__dirname, 'examples/features/many-shadows/index.html'),
        featPortals: resolve(__dirname, 'examples/features/portals/index.html'),
        featGlass: resolve(__dirname, 'examples/features/glass/index.html'),
        featDeepSurfaces: resolve(__dirname, 'examples/features/deep-surfaces/index.html'),
        featSkinMaterials: resolve(__dirname, 'examples/features/skin-materials/index.html'),
        featWeathering: resolve(__dirname, 'examples/features/weathering/index.html'),
        featFilmCamera: resolve(__dirname, 'examples/features/film-camera/index.html'),
        featRtTrial: resolve(__dirname, 'examples/features/rt-trial/index.html'),
        townStreet: resolve(__dirname, 'examples/town-study/street.html'),
        townStudy: resolve(__dirname, 'examples/town-study/index.html'),
        nightDrive: resolve(__dirname, 'examples/night-drive/index.html'),
        memoryTest: resolve(__dirname, 'examples/memory-test/index.html'),
      },
    },
  },
});
