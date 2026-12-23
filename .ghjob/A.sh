O=/tmp/scratch/ci-review; mkdir -p $O/shots
cd /home/runner/work/fresnel-engine/fresnel-engine; r="bash $O/one.sh"
$r lbuild npm run build:site
ROADMAP_SHOTS=$O/shots REGIONS=testlake $r lregions npm run test:curbside:regions
ROADMAP_SHOTS=$O/shots REGIONS=lowkey $r lregions-gl npm run test:curbside:regions -- --webgl
