npm run build:demo > /tmp/b.txt 2>&1 || tail -20 /tmp/b.txt
sed -n 1,5p /dev/null
REGIONS=lowkey,sterling,palmera timeout 1500 npm run test:curbside:regions
