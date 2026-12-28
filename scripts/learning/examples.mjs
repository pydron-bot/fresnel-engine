import ts from 'typescript';

// Type-only exports disappear at runtime. Use actual literals or a checked property list
// (e.g. columns for an inspector). Only the latter is a partial view of a record.
const hand = {
  KnobValue:
    "const controls: Record<string, KnobValue> = { hz: 440, kind: 'bell', on: true };\nconsole.log(controls.hz);",
  KnobSettings:
    "const settings: KnobSettings = { bands: [{ kind: 'bell', hz: 440, gain: -6, q: 1 }] };\nconsole.log(settings.bands);",
  HumanoidFrames:
    "import { HumanoidFrame } from 'fresnel-engine/characters';\nconst places: HumanoidFrames = { seat: new HumanoidFrame() };\nconsole.log(places.seat.matrix.elements);",
  RoadJoints:
    'const slabs: RoadJoints = (from, to, visit) => {\n  for (let at = Math.ceil(from / 4.6) * 4.6; at <= to; at += 4.6) visit(at, 1);\n};\nslabs(0, 10, (at) => console.log(at));',
  EntityId: 'const ids = new Set<EntityId>([1, 2]);\nconsole.log(ids.has(2));',
  Pt2: 'const point: Pt2 = [3, 4];\nconsole.log(Math.hypot(...point));',
  Deg3: 'const angles: Deg3 = [0, 90, 0];\nconsole.log(angles.map(deg => deg * Math.PI / 180));',
  VehicleState:
    "import { createVehicleState, vehicleSpeed } from 'fresnel-engine/vehicles';\nconst car: VehicleState = createVehicleState(2, 4);\ncar.vz = 5;\nconsole.log(vehicleSpeed(car));",
  VehicleControls:
    'const drive: VehicleControls = { throttle: 1, steer: 0.1, handbrake: false };\nconsole.log(drive);',
  SeaWave:
    'const wave: SeaWave = { length: 12, calm: 0.1, storm: 0.6, angle: 0 };\nconsole.log(wave.storm - wave.calm);',
  HullSpec:
    "import { LIFEBOAT_HULL } from 'fresnel-engine/vehicles';\nconst boat: HullSpec = LIFEBOAT_HULL;\nconsole.log(boat.length / boat.beam);",
  WeatherCycleOptions:
    "import { DEFAULT_WEATHER_CYCLE_OPTIONS } from 'fresnel-engine';\nconst wet: WeatherCycleOptions = { ...DEFAULT_WEATHER_CYCLE_OPTIONS, rampIn: 10 };\nconsole.log(wet.rampIn);",
  MapView2D:
    'const map: MapView2D = { cx: 0, cz: 0, scale: 4, width: 320, height: 240 };\nconsole.log(map.width / map.scale);',
  GridRoadOptions:
    "import { RoadGraph } from 'fresnel-engine/urban';\nconst grid: GridRoadOptions = { cols: 3, rows: 3, spacing: 40 };\nconsole.log(RoadGraph.createGrid(grid).nodes.length);",
  GamePipelineOptions:
    "const phone: GamePipelineOptions = { tier: 'phone', backend: 'auto' };\nconsole.log(phone);",
  GpuRendererOptions:
    "const lowPower: GpuRendererOptions = { powerPreference: 'low-power' };\nconsole.log(lowPower);",
  HumanoidDims:
    "import { humanoidDims } from 'fresnel-engine/characters';\nconst dims: HumanoidDims = humanoidDims({ height: 1.7 });\nconsole.log(dims.hipY);",
  HumanoidFrames:
    "import { HumanoidFrame } from 'fresnel-engine/characters';\nconst places: HumanoidFrames = { boat: new HumanoidFrame() };\nconsole.log(Object.keys(places));",
  PoseKey: 'const nod: PoseKey = { rot: { head: [15, 0, 0] } };\nconsole.log(nod.rot?.head);',
  OfflineOptions:
    "const options: OfflineOptions = { worker: './sw.js', scope: './' };\nconsole.log(options.scope);",
  OfflineWorkerOptions:
    "const site: OfflineWorkerOptions = { id: 'trail', revision: 'v1', files: ['index.html'] };\nconsole.log(site.files);",
  OfflineStatus:
    "const cached: OfflineStatus = { state: 'ready', updateReady: false, stored: 64e6, size: 64e6 };\nconsole.log(cached.state === 'ready');",
  OfflineAppOptions:
    "const app: OfflineAppOptions = { id: 'trail', version: '1', manifest: { name: 'Trail' } };\nconsole.log(app.manifest);",
  OfflineAppPlugin:
    "import { offlineApp } from 'fresnel-engine/vite';\nconst site: OfflineAppPlugin = offlineApp({ id: 'trail', version: '1', manifest: { name: 'Trail' } });\nconsole.log(site.transformIndexHtml('<html></html>'));",
  Reading:
    "const values: Reading[] = [16, { unavailable: 'No timer' }];\nconsole.log(values.map(x => typeof x === 'number' ? x + ' ms' : x.unavailable));",
  EventHandler: 'const receive: EventHandler<number> = score => console.log(score);\nreceive(100);',
  EventMap: 'const events: EventMap = { win: 1 };\nconsole.log(Object.keys(events));',
  KitPalette: 'const colors: KitPalette = { roof: 0x128ea6 };\nconsole.log(colors.roof);',
  Rest: "const rest: Rest = step => console.log(step);\nawait rest('Terrain');",
  PostEffect:
    'const pass: PostEffect = input => input;\nconst chain: PostEffect[] = [pass];\nconsole.log(chain.length);',
  Settings: 'const changes: Settings = { bloom: true };\nconsole.log(changes.bloom);',
  PoleKnockHandler:
    'const onHit: PoleKnockHandler = pole => console.log(pole.id);\nconst handlers = [onHit];\nconsole.log(handlers.length);',
  SurfaceSampler: 'const ground: SurfaceSampler = x => x < 0 ? 0 : 1;\nconsole.log(ground(2, 0));',
  DmsTarget:
    "import { Vector3 } from 'three';\nconst goal: DmsTarget = () => new Vector3(0, 1, 2);\nconsole.log(goal().y);",
  WebManifest: "const manifest: WebManifest = { name: 'Trail', start_url: './' };\nconsole.log(manifest.name);",
};
function typed({ name, symbol, declaration }, checker) {
  if (Object.hasOwn(hand, name)) return hand[name];
  const type = checker.getDeclaredTypeOfSymbol(symbol);
  if (type.flags & ts.TypeFlags.String)
    return 'const tags = new Set<' + name + ">(['trail']);\nconsole.log(tags.has('trail'));";
  const literal = type.isUnion() ? type.types.find((t) => t.isLiteral()) : type;
  if (literal?.isLiteral())
    return 'const choice: ' + name + ' = ' + JSON.stringify(literal.value) + ';\nconsole.log(choice);';
  const params = declaration.typeParameters?.map((p) =>
    p.constraint?.getText() === 'string' ? "'jump'" : '{ score: number }',
  );
  const ref = params?.length ? name + '<' + params.join(', ') + '>' : name;
  const keys = type
    .getProperties()
    .map((p) => p.name)
    .filter((key) => !key.startsWith('__@'))
    .slice(0, 4);
  if (!keys.length) throw Error('Write a type example for ' + name);
  return (
    'const columns = ' +
    JSON.stringify(keys) +
    ' satisfies (keyof ' +
    ref +
    ')[];\nconsole.log(columns.join(", "));'
  );
}

export function smallExample(record, checker) {
  const { name, kind, entry, symbol, declaration } = record;
  const prefix = 'import ' + (kind === 'type' ? 'type ' : '') + '{ ' + name + " } from '" + entry + "';\n";
  if (kind === 'type') return prefix + typed(record, checker);
  const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
  const expr =
    type.flags & ts.TypeFlags.NumberLike
      ? 'Number(' + name + ').toLocaleString("en", { maximumSignificantDigits: 6 })'
      : type.flags & ts.TypeFlags.StringLike
        ? name + '.slice(0, 80)'
        : type.flags & ts.TypeFlags.BooleanLike
          ? name + ' ? "on" : "off"'
          : checker.isArrayType(type) || checker.isTupleType(type)
            ? name + '.slice(0, 2)'
            : 'Object.keys(' + name + ').slice(0, 8)';
  return prefix + 'console.log(' + expr + ');';
}

export function example(record, checker, use) {
  const { name, entry, kind, standing } = record;
  if (!['class', 'function'].includes(kind)) {
    if (standing === 'experimental') return;
    return {
      code: smallExample(record, checker),
      mode: 'snippet',
      command: 'npx tsc --target es2022 --module nodenext --skipLibCheck example.mts && node example.mjs',
      file: 'example.mts',
    };
  }
  if (!use) {
    if (standing === 'supported') throw Error('No runnable example for ' + entry + '#' + name);
    return;
  }
  const { file, line, node } = use;
  const source = node.getSourceFile();
  if (file.startsWith('examples/')) {
    const fn = ts.findAncestor(node, ts.isFunctionDeclaration);
    const imports = source.statements
      .filter(ts.isImportDeclaration)
      .map((s) => s.getText())
      .join('\n');
    const title = fn.name.text;
    const recipe = file.includes('recipes/');
    const call = recipe
      ? 'console.log(await ' + title + '());'
      : "await offlineStatus(document.body.appendChild(document.createElement('span')));";
    const code = [imports, fn.getFullText().trim(), call].join('\n\n');
    const command = recipe
      ? 'node scripts/learning/recipes.mjs ' + title + ' ' + file.split('/').pop()
      : 'npm run test:learning';
    return { code, file, line, command, mode: 'browser' };
  }
  // Tests can share fixtures. Keep the command for the whole file with the excerpt.
  const test = ts.findAncestor(node, (n) => ts.isCallExpression(n) && /^(it|test)$/.test(n.expression.getText()));
  let shown = test && test.getWidth() < 1700 ? test : ts.findAncestor(node, ts.isStatement);
  if (!shown || shown.getWidth() > 2200) shown = node;
  const indent = source.getLineAndCharacterOfPosition(shown.getStart()).character;
  const code = shown.getText().replaceAll('\n' + ' '.repeat(indent), '\n');
  const ref = node.expression.getText();
  return {
    code,
    file,
    line,
    alias: ref.split('.').pop() === name ? undefined : ref,
    command: 'npm test -- ' + file,
    mode: 'test',
  };
}
