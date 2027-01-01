# First visit to the feature labs

Open the [feature catalog](../../examples/features/index.html) and pick a card. On a phone the title sits beside the performance figures. Tap that row to expand the figures. The menu next to the quality control opens the panel. On the specialist pages, use **Controls** to change the scene and **Compare** to inspect reference pictures.

## Pictures

- RC120 first visit on [phone](../proof/j375/phone-ten.jpg) and [desktop](../proof/j375/desktop-ten.jpg). Home first, then the catalog and all 67 labs.
- Ten revised scenes on [phone](../proof/j375/phone-ready.jpg) and [desktop](../proof/j375/desktop-ready.jpg). These are settled views collected during the fixes. An asterisk records a detected loading screen on the first attempt. The exact time in a moving scene varies.
- [Additional phone checks](../proof/j375/more-phone.jpg) and [additional desktop checks](../proof/j375/more-desktop.jpg), including Vehicles and Storm.

## Ten that most needed attention

I ranked a missing or misleading subject first, then blocked controls, then text and framing. The live view takes precedence over gallery art.

| Page | What was hard to see or use | What to check now |
| --- | --- | --- |
| Colour Grade | The road was above the sky. In portrait even the neon was outside the shot and the labels overlapped. | The street reflects the lights underneath the shops. Both halves look across the same row. Check WebGPU and WebGL 2. |
| Animals | Most of the deer's head and antlers fell outside the phone. | The opening view fits the posed body, allowing for the controls. Try another species, then zoom in by hand. |
| Catalog | Two long trial descriptions pushed every feature below the fold on a phone. | Two cards are visible. Open the extra links for both trials or filter by name. |
| Effects | Only the edge of a waterfall survived the portrait crop. | Four stations in two rows. Fireworks pause between bursts. Rotate to see the original row on wide screens. |
| Furnishings | A fixed 390 by 844 drawing surface stretched on rotation. Of three examples the middle one filled the phone. | All three examples fit side by side. The drawing surface follows rotation within the original pixel budget. |
| Active Ragdoll | A control hung off the side of the display. | Two rows leave room for the movement stick. |
| Film Camera | The red car disappeared across the left edge and the floating button covered the chase. | The split crosses the lead car. Both toolbar actions stay above the chase. |
| Clustered Lighting | The centre knot filled more than the available width. | The moving camera stays inside the pillars. The full knot fits in portrait. It is still dark on the phone tier, which uses fewer lights. |
| Flocks | The outer buttons ran off both screen edges. | Two rows keep Falcon and Under water reachable. |
| Weathering | The car was truncated and the facade stretched past the split. | See both ends of the car and the two halves of the facade at once. |

Glass also shows the two objects beside the prism. Drawings and Liquids keep Compare off the subject. Explosions offers a direct **Play chain reaction** button without triggering a flash on load. Fur and Open Water use less horizontal padding. The shared specialist toolbar keeps a back arrow, a title, Controls and Compare in reach on narrow screens. The home and building selectors intentionally scroll sideways, as does the strip of destinations in Planet.

## Other issues found while visiting

**Vehicles** showed a windshield and a mirror above the settings sheet. The camera now aims into the usable space without changing the orbit target. Turn the car, switch vehicle, rotate the screen and look for all four corners of the vehicle.

**A Living Storm** hid its controls completely on a phone. **Storm controls** opens the wind presets without a special URL. Change Tornado to Breeze and close the panel. In both Storm and Furnishings the canvas now gets a new drawing buffer on rotation. CSS sets the display size. This avoids carrying a landscape width into the next portrait layout.

In **Rooms** and **Roadmap**, Compare now sits with the other actions. It previously covered the floor plan or the live route numbers.

## Measurements

All 69 pages returned pictures on both profiles. Against RC120, 61 made one fewer initial request and 68 reduced the initial compressed download. Home stayed level. The largest reduction was 4,061 bytes on Fur. RT Trial's extra eight pixels of horizontal overflow are gone at both widths. The build supplies a data icon where a missing favicon caused 404s.

On software graphics, the desktop Fur and Scans visits needed retries. Their first screenshot requests returned after 157 and 174 seconds respectively. Desktop Flocks was still loading at the first check and drew later. The Towns loader can remain in the DOM after it disappears, so the follow-up check looks for visibility. These results do not establish on-device startup speed.

## How to repeat the review

Use two checkouts and two builds. Keep the first build intact. Here `BEFORE` is the absolute path to the RC120 `dist-demo` directory at `2a7142302`. Run the following from the revised checkout after installing its locked dependencies.

```sh
node_modules/.bin/vite build
export ROADMAP_SHOTS="$(mktemp -d)"
node scripts/features-first-view.mjs --build=dist-demo --baseline="$BEFORE"
node scripts/features-first-view.mjs --resume
node scripts/features-first-view.mjs --sheet --at=ready
node scripts/features-gallery-smoke.mjs
node scripts/features-touch-layout.mjs
QUALITY_PREVIEW=examples/public/quality node scripts/features-compare-smoke.mjs
```

Repeat with a **fresh output directory** and `--build` pointing to the old build for the before pictures. To repeat just one comparison use `--page=colour-grade`, then a fresh directory and `--page=colour-grade --backend=webgl`. The default visits leave the address alone. Each visit uses a fresh Chromium context with an empty cache, a 390 × 844 touch viewport or a 1280 × 800 desktop viewport, and a pixel ratio of one.

- The screenshot request goes out ten seconds after navigation starts. The compositor can take much longer to return it, particularly when software rendering is busy. Read `captureMs` for the elapsed time to receipt. A browser screenshot is not a stopwatch for a phone.
- The script keeps the first frame even when the page is loading. A star indicates a loader detected near the capture. The loader can disappear between the picture and sampling the page. Use `--ready` to request a second picture even for pages with custom startup screens.
- Each page has a JSON record with load and first-paint times, resource counts, errors, clipped text candidates and the state of the panel. Check the pictures too. A horizontally scrolling strip can have offscreen buttons by design. A centred subject can still be hidden behind a perfectly fitting panel.
- The startup comparison counts the HTML and its directly linked scripts, module preloads and stylesheets, compressed separately with gzip. It does not time shader compilation, count runtime asset fetches or predict network latency. Browser captures used software graphics. Physical phone timing remains to be measured.

The gallery and touch checks run against the built site. The touch check changes from 390 × 844 to 844 × 390 and then 360 × 640. It taps Compare and tests the actual hit target, opens Storm controls and changes wind, checks for horizontal overflow and checks the canvas pixel limit in Storm and Furnishings. The comparison smoke opens the local measurement from a separate development server.
