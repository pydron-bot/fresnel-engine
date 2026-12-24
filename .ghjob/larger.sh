c=0; for q in text=larger "text=larger&hand=left" text=large hand=left; do echo "--- $q"; node scripts/curbside-screens.mjs --query "$q" | grep -v portrait; done
