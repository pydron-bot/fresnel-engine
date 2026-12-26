set -e
npm run -s build:demo >/tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
npm run test:curbside:detail
