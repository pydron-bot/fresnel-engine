npm run test:curbside:screens; a=$?; npm run typecheck; b=$?; echo "screens $a types $b"; [ $((a+b)) = 0 ]
