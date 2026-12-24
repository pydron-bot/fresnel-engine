SCREENS=1
cd /home/runner/work/fresnel-engine/fresnel-engine
time node scripts/curbside-touch.mjs --shots /tmp/pics; c=$?
[ -z "$SCREENS" ] || { node scripts/curbside-screens.mjs --shots /tmp/pics/s --only hud-car,hud-foot,hud-busy,hud-radio,hud-dialogue,hud-passed,talk --sizes phone,small,tablet,portrait; c=$((c+$?)); }
for f in $(find /tmp/pics -name '*.png'); do echo "@@@ pic $(basename $f .png)"; base64 -w 900 $f; echo "@@@ endpic"; done
exit $c
