npm run build >/dev/null 2>&1; echo "lib $?"; for f in $(ls dist/experimental/trees/*.js); do echo "$f $(grep -c Greenheck $f)"; done
npm run build:studio 2>&1 | tail -4; D=$(git status --short --ignored | grep '^!!' | cut -c4- | grep -v node_modules); echo "$D"
grep -rlE "weeping_willow" --include=*.js --include=*.mjs --include=*.html $D 2>/dev/null | head -20 | while read f; do echo "$f trees yes, Greenheck $(grep -c Greenheck $f), Garrett $(grep -c 'Garrett' $f)"; done
grep -rlE "acceleratedRaycast|MeshBVH" --include=*.js $D 2>/dev/null | head | while read f; do echo "$f bvh, Garrett $(grep -c 'Garrett\|gkjohnson' $f)"; done
find $D -name "*CREDIT*" -o -name "*icens*" 2>/dev/null | grep -v node_modules | head -20
