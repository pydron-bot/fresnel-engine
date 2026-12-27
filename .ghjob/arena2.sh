cat > /tmp/twin.ts <<'TWIN'
/** "Twin Decks" (made in the map designer). */
export function twinDecks(): GameMap {
  const boxes: MapBox[] = [];
  const add = (...bs: MapBox[]) => boxes.push(...bs);
  // Both halves: the + x box and its mirror image (teams swapped).
  const both = (...bs: MapBox[]) => {
    for (const b of bs) add(b, mx(b));
  };

  add(
    mb('floor', -1, box(-40, -1, -26, 40, 0, 26)),
    mb('wall', -1, box(-41, 0, 26, 41, 10, 27)),
    mb('wall', -1, box(-41, 0, -27, 41, 10, -26)),
    mb('wall', -1, box(-1, 0, -6, 1, 8, 6)),
  );
  both(
    mb('wall', -1, box(40, 0, -27, 41, 10, 27)),
    mb('cover', -1, box(9, 0, 8, 11, 1.2, 14)),
    mb('cover', -1, box(9, 0, -14, 11, 1.2, -8)),
    mb('crate', -1, box(15, 0, 3, 19, 2.2, 7)),
    mb('crate', -1, box(15, 0, -7, 19, 2.2, -3)),
    mb('pillar', -1, box(22, 0, 6, 24, 6, 8)),
    mb('pillar', -1, box(22, 0, -8, 24, 6, -6)),
    mb('deck', -1, box(26, 0, 14, 36, 3, 24)),
    mb('deck', -1, box(26, 0, -24, 36, 3, -14)),
  );

  const pads: JumpPad[] = [
    { zone: box(19, -0.1, 18, 21, 0.3, 20), launch: { x: 8, y: 14, z: 0 } },
    { zone: box(19, -0.1, -20, 21, 0.3, -18), launch: { x: 8, y: 14, z: 0 } },
    { zone: box(-21, -0.1, 18, -19, 0.3, 20), launch: { x: -8, y: 14, z: 0 } },
    { zone: box(-21, -0.1, -20, -19, 0.3, -18), launch: { x: -8, y: 14, z: 0 } },
  ];
  const pickups: PickupDef[] = [
    { kind: 'health', pos: { x: 13, y: 0, z: 11 }, respawn: 15 },
    { kind: 'health', pos: { x: 13, y: 0, z: -11 }, respawn: 15 },
    { kind: 'health', pos: { x: -13, y: 0, z: 11 }, respawn: 15 },
    { kind: 'health', pos: { x: -13, y: 0, z: -11 }, respawn: 15 },
    { kind: 'armour', pos: { x: 31, y: 3, z: 19 }, respawn: 25 },
    { kind: 'armour', pos: { x: 31, y: 3, z: -19 }, respawn: 25 },
    { kind: 'armour', pos: { x: -31, y: 3, z: 19 }, respawn: 25 },
    { kind: 'armour', pos: { x: -31, y: 3, z: -19 }, respawn: 25 },
    { kind: 'ammo', pos: { x: 6, y: 0, z: 16 }, respawn: 15 },
    { kind: 'ammo', pos: { x: 6, y: 0, z: -16 }, respawn: 15 },
    { kind: 'ammo', pos: { x: -6, y: 0, z: 16 }, respawn: 15 },
    { kind: 'ammo', pos: { x: -6, y: 0, z: -16 }, respawn: 15 },
  ];
  const spawns: SpawnPoint[][] = [
    [
      { pos: { x: -34, y: 0, z: 0 }, yaw: -Math.PI / 2 },
      { pos: { x: -35, y: 0, z: 4 }, yaw: -Math.PI / 2 },
      { pos: { x: -35, y: 0, z: -4 }, yaw: -Math.PI / 2 },
      { pos: { x: -35, y: 0, z: 8 }, yaw: -Math.PI / 2 },
      { pos: { x: -35, y: 0, z: -8 }, yaw: -Math.PI / 2 },
    ],
    [
      { pos: { x: 34, y: 0, z: 0 }, yaw: Math.PI / 2 },
      { pos: { x: 35, y: 0, z: 4 }, yaw: Math.PI / 2 },
      { pos: { x: 35, y: 0, z: -4 }, yaw: Math.PI / 2 },
      { pos: { x: 35, y: 0, z: 8 }, yaw: Math.PI / 2 },
      { pos: { x: 35, y: 0, z: -8 }, yaw: Math.PI / 2 },
    ],
  ];
  const lamps: V3[] = [
    { x: 0, y: 8, z: 0 },
  ];
  return { id: 'twin-decks', name: 'Twin Decks', boxes, spawns, pads, pickups, killY: -20, roamX: 24, lamps, teamSize: 4, scoreLimit: 60 };
}

TWIN
node -e '
const fs=require("fs"),f="examples/tethered/src/sim/map.ts";let s=fs.readFileSync(f,"utf8");
s=s.replace("export const MAP_META:",fs.readFileSync("/tmp/twin.ts","utf8")+"\nexport const MAP_META:");
s=s.replace("  rift: { name: \x27Rift Crossing\x27, relay: true },","$&\n  twindecks: { name: \x27Twin Decks\x27 },").replace("  rift: riftCrossing,","$&\n  twindecks: twinDecks,");fs.writeFileSync(f,s);'
git diff --stat examples; npx tsc -p tsconfig.examples.json 2>&1 | head -5
export NO_COLOR=1; npx vitest run tests/tethered $(grep -lrE "tethered|tether" tests/*.test.ts) --reporter=json --outputFile=/tmp/out.json > /tmp/out.txt 2>&1
node -e "const r=JSON.parse(require('fs').readFileSync('/tmp/out.json'));console.log(r.numPassedTests,'passed',r.numFailedTests,'failed');for(const f of r.testResults){if(f.message&&!f.assertionResults.length)console.log('FILE',f.name,f.message.slice(0,200));for(const t of f.assertionResults)if(t.status==='failed')console.log('RED',f.name.split('/tests/')[1],'|',t.fullName.slice(0,140),'|',(t.failureMessages[0]||'').split('\n')[0].slice(0,200))}"
exit 0
