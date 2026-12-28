npx vite build > /tmp/scratch/build.log 2>&1; echo "vite build exit $?"
D=$(ls -d dist-demo dist 2>/dev/null | head -1); ls $D/features | tr '\n' ' '; echo
ls -la $D/features/grass; ls -la $D/features/liquids
grep -rl "Evening meadow grass" $D/assets | head
