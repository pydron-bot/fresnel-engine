c=0
for i in 1 2 3 4 5; do npx vitest run tests/worldLaps.test.ts 2>&1 | tail -8 || c=1; done
npx vitest run tests/town.test.ts tests/townLand.test.ts tests/townPlay.test.ts tests/worldRoads.test.ts tests/apiManifest* tests/api* tests/sceneRuntime* tests/*depend* 2>&1 | tail -30
exit $c
