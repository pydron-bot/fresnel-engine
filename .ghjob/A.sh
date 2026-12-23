export O=/tmp/scratch/ci-review; mkdir -p $O/checks $O/shots
cd /home/runner/work/fresnel-engine/fresnel-engine; r="bash $O/one.sh"
$r build npm run build:site
$r home npm run test:studio:home
$r showcase npm run test:showcase
$r music npm run test:studio-music -- --showcase
ROADMAP_SHOTS=$O/shots REGIONS=testlake $r regions npm run test:curbside:regions
cat $O/results.txt
