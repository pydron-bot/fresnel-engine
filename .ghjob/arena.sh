export NO_COLOR=1 FORCE_COLOR=0
cat > /tmp/arena.patch <<'PATCH_END'
diff --git a/examples/tethered/src/sim/map.ts b/examples/tethered/src/sim/map.ts
index 72358eb1..7311e4a8 100644
--- a/examples/tethered/src/sim/map.ts
+++ b/examples/tethered/src/sim/map.ts
@@ -1418,7 +1418,77 @@ export function nightfall():GameMap {
    boxes,pickups,pads,lamps,spawns,relays:[0,-21,21].map(z=>({x:0,y:0,z}))};
 }
 
+/** "Twin Decks" (made in the map designer). */
+export function twinDecks(): GameMap {
+  const boxes: MapBox[] = [];
+  const add = (...bs: MapBox[]) => boxes.push(...bs);
+  // Both halves: the + x box and its mirror image (teams swapped).
+  const both = (...bs: MapBox[]) => {
+    for (const b of bs) add(b, mx(b));
+  };
+
+  add(
+    mb('floor', -1, box(-40, -1, -26, 40, 0, 26)),
+    mb('wall', -1, box(-41, 0, 26, 41, 10, 27)),
+    mb('wall', -1, box(-41, 0, -27, 41, 10, -26)),
+    mb('wall', -1, box(-1, 0, -6, 1, 8, 6)),
+  );
+  both(
+    mb('wall', -1, box(40, 0, -27, 41, 10, 27)),
+    mb('cover', -1, box(9, 0, 8, 11, 1.2, 14)),
+    mb('cover', -1, box(9, 0, -14, 11, 1.2, -8)),
+    mb('crate', -1, box(15, 0, 3, 19, 2.2, 7)),
+    mb('crate', -1, box(15, 0, -7, 19, 2.2, -3)),
+    mb('pillar', -1, box(22, 0, 6, 24, 6, 8)),
+    mb('pillar', -1, box(22, 0, -8, 24, 6, -6)),
+    mb('deck', -1, box(26, 0, 14, 36, 3, 24)),
+    mb('deck', -1, box(26, 0, -24, 36, 3, -14)),
+  );
+
+  const pads: JumpPad[] = [
+    { zone: box(19, -0.1, 18, 21, 0.3, 20), launch: { x: 8, y: 14, z: 0 } },
+    { zone: box(19, -0.1, -20, 21, 0.3, -18), launch: { x: 8, y: 14, z: 0 } },
+    { zone: box(-21, -0.1, 18, -19, 0.3, 20), launch: { x: -8, y: 14, z: 0 } },
+    { zone: box(-21, -0.1, -20, -19, 0.3, -18), launch: { x: -8, y: 14, z: 0 } },
+  ];
+  const pickups: PickupDef[] = [
+    { kind: 'health', pos: { x: 13, y: 0, z: 11 }, respawn: 15 },
+    { kind: 'health', pos: { x: 13, y: 0, z: -11 }, respawn: 15 },
+    { kind: 'health', pos: { x: -13, y: 0, z: 11 }, respawn: 15 },
+    { kind: 'health', pos: { x: -13, y: 0, z: -11 }, respawn: 15 },
+    { kind: 'armour', pos: { x: 31, y: 3, z: 19 }, respawn: 25 },
+    { kind: 'armour', pos: { x: 31, y: 3, z: -19 }, respawn: 25 },
+    { kind: 'armour', pos: { x: -31, y: 3, z: 19 }, respawn: 25 },
+    { kind: 'armour', pos: { x: -31, y: 3, z: -19 }, respawn: 25 },
+    { kind: 'ammo', pos: { x: 6, y: 0, z: 16 }, respawn: 15 },
+    { kind: 'ammo', pos: { x: 6, y: 0, z: -16 }, respawn: 15 },
+    { kind: 'ammo', pos: { x: -6, y: 0, z: 16 }, respawn: 15 },
+    { kind: 'ammo', pos: { x: -6, y: 0, z: -16 }, respawn: 15 },
+  ];
+  const spawns: SpawnPoint[][] = [
+    [
+      { pos: { x: -34, y: 0, z: 0 }, yaw: -Math.PI / 2 },
+      { pos: { x: -35, y: 0, z: 4 }, yaw: -Math.PI / 2 },
+      { pos: { x: -35, y: 0, z: -4 }, yaw: -Math.PI / 2 },
+      { pos: { x: -35, y: 0, z: 8 }, yaw: -Math.PI / 2 },
+      { pos: { x: -35, y: 0, z: -8 }, yaw: -Math.PI / 2 },
+    ],
+    [
+      { pos: { x: 34, y: 0, z: 0 }, yaw: Math.PI / 2 },
+      { pos: { x: 35, y: 0, z: 4 }, yaw: Math.PI / 2 },
+      { pos: { x: 35, y: 0, z: -4 }, yaw: Math.PI / 2 },
+      { pos: { x: 35, y: 0, z: 8 }, yaw: Math.PI / 2 },
+      { pos: { x: 35, y: 0, z: -8 }, yaw: Math.PI / 2 },
+    ],
+  ];
+  const lamps: V3[] = [
+    { x: 0, y: 8, z: 0 },
+  ];
+  return { id: 'twin-decks', name: 'Twin Decks', boxes, spawns, pads, pickups, killY: -20, roamX: 24, lamps, teamSize: 4, scoreLimit: 60 };
+}
+
 export const MAP_META: Record<string, { name: string; assault?: boolean; relay?: boolean }> = {
+  'twin-decks': { name: 'Twin Decks' },
   terminal: { name: 'Ore Terminal' },
   yard: { name: 'Refinery Yard' },
   deepcut: { name: 'Deepcut Station', assault: true },
@@ -1432,6 +1502,7 @@ export const MAP_META: Record<string, { name: string; assault?: boolean; relay?:
 /** Every arena by id (the ?map= query value). The first is the default. */
 export const MAPS: Record<string, () => GameMap> = {
   terminal: oreTerminal,
+  'twin-decks': twinDecks,
   yard: refineryYard,
   deepcut: deepcutStation,
   smelter: smelterNine,
diff --git a/tests/tethered/navExact.test.ts b/tests/tethered/navExact.test.ts
index 169e6586..aa98c2c2 100644
--- a/tests/tethered/navExact.test.ts
+++ b/tests/tethered/navExact.test.ts
@@ -27,6 +27,7 @@ const GOLDEN: Record<string, { nodes: number; links: number; dead: number; sha25
   basin: { nodes: 15836, links: 146660, dead: 326, sha256: '65fac09b364354187b3190a5ab85dc55b6fa730a95aa3ab99ff3391f1c63dce8' },
   nightfall: { nodes: 1346, links: 10284, dead: 0, sha256: 'd39bbe1eb4139e462c0fac1c745e7986a57e85f8c2979e76fb58023e006b8d51' },
   rift: { nodes: 7944, links: 64092, dead: 996, sha256: 'e07328f32e39b5fd940c4f9d379703fd198deea743bd1ae25a99979d758bc593' },
+  'twin-decks': { dead: 8, links: 7720, nodes: 990, sha256: '70370efa00de364acd3b90a609819457816157ae4fe158ab0fafc9bc6b0a22b0' },
   range: { nodes: 4278, links: 32658, dead: 23, sha256: 'bc7a443b8b4519a6f7d89961d1e2c49be84d27bd8e9da79a4ca53b9314e5756f' },
 };
 
PATCH_END
git apply /tmp/arena.patch && git diff --stat && npx tsc --noEmit -p tsconfig.json 2>&1 | tail -5; npx vitest run tests/tethered/ 2>&1 | tail -40
exit 0
