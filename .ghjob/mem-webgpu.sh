ln -sfn $PWD/node_modules /tmp/scratch/studio5/r2/node_modules; export BACK=webgpu; c=0
node /tmp/scratch/studio5/r2/engine.mjs || c=1
node /tmp/scratch/studio5/r2/studio.mjs || c=1
node /tmp/scratch/studio5/r2/walkplay.mjs || c=1
exit $c
