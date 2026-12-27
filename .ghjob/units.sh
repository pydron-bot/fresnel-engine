npm run typecheck 2>&1 | tail -15; t=${PIPESTATUS[0]}
npx vitest run tests/music.test.ts tests/curbsideMusic.test.ts tests/musicLibrary.test.ts tests/studioMusic.test.ts tests/apiSurface.test.ts tests/supportMatrix.test.ts tests/docsSnippets.test.ts tests/lateLinks.test.ts tests/hubChangelog.test.ts 2>&1 | tail -40; v=${PIPESTATUS[0]}
echo "typecheck $t vitest $v"; exit $((t+v))
