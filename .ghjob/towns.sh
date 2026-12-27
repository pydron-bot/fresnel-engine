c=0; timeout 1500 npm run -s test:curbside:palmera 2>&1 | tail -40; [ ${PIPESTATUS[0]} = 0 ] || { c=1; echo PALMERA FAILED; }
timeout 1500 npm run -s test:curbside:northpass 2>&1 | tail -40; [ ${PIPESTATUS[0]} = 0 ] || { c=1; echo NORTHPASS FAILED; }
exit $c
