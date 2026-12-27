npx vitest run tests/music.test.ts tests/curbsideMusic.test.ts tests/musicLibrary.test.ts tests/studioMusic.test.ts tests/directorSound.test.ts 2>&1 | tail -40; exit ${PIPESTATUS[0]}
