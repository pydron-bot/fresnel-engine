# Curbside's interface

Everything on screen outside the 3D view: title, maps, driving display, menus and cards. It lives in `examples/curbside-city/ui/` on the engine's menu kit (`src/ui/`).

## The idea

A painted kerb and a road sign, seen from a car at night. Surfaces are asphalt, words are the off-white of a reflective sign, and colour means what kerb paint means:

| Paint | Means |
|---|---|
| Yellow | What to do next: the main button, the objective, the route |
| Red | Trouble: police, damage, anything that can't be undone |
| Green | Go, money, done |
| Blue | You, and information |

Colour never carries a meaning alone. Every marker has its own letter and shape (`ui/markers.ts`), the ones How to play lists. The kerb stripe is the only ornament.

Text is Barlow, and Barlow Condensed for names, numbers and titles. Words are sentences: capitals are for names.

## Rules

- **Draw from the tokens.** Type, spacing, colour, edges and times are in `ui/tokens.css`. The root text size follows the screen's height and the text size setting, so sizes are in `rem`.
- **Put driving elements in the grid.** `#hud-stage` has six areas (`hudSlot('nav' | 'mid' | 'obj' | 'score' | 'car' | 'msg')`). Things in one area push each other along and two areas can't overlap, so nothing is measured from script.
- **Show it when it matters.** `Attention` (`ui/attention.ts`) wakes an element when its value changes or something holds it up, and lets it fade after. A faded element keeps its place. The *Driving display* setting can keep everything up, or only warnings.
- **Write only on change.** Use `textSetter`, `styleSetter`, `hiddenSetter` and `classSetter`. Bars move by `transform`.
- **Animate only `transform` and `opacity`.** `tests/curbsideInterface.test.ts` reads the style sheets and fails otherwise.
- **44 px for a thumb**, clear of its neighbours, inside the safe area.
- **Below the top edge on an iPhone.** Opened from the Home Screen and held sideways, iOS gives a game no touches along the very top of the glass, and no safe area to say so. `html[data-home-screen]` moves `--edge-t` to 20 px there, so start from `--edge-t`.
- **Every screen is a `Panel`** with a `MenuNav`, so arrows, pad, mouse and touch all work and focus shows for keys and pad. A panel that scrolls needs `data-scroll` and `touch-action: pan-y`.
- **Sound comes with the menu.** `MenuNav.feedback` plays a step or a press through `ui/uiAudio.ts`; a screen asks only for the stronger ones (`confirm`, `back`, `deny`).

## Places

The world map draws `ui/atlas.ts`: each place, its number and paint, where it is, and the roads between. A place whose map isn't in `CURBSIDE_MAPS` shows with its road closed and opens by itself once it is. To add one, add a line to `ATLAS_PLACES`, its roads to `ATLAS_ROADS`, and its map.

Weather and progress come from each place's own save. The title's camera (`ui/titleCamera.ts`) plans its shots from the streets round the start, so a new map has a title of its own.

## See every screen

```sh
npm run test:curbside:screens                                  # check every screen at seven sizes
node scripts/curbside-screens.mjs --shots out --only title,world # and save pictures
node scripts/curbside-screens.mjs --query text=larger --sizes phone
```

```sh
npm run test:curbside:touch                                    # the sticks and buttons under real fingers
node scripts/curbside-touch.mjs --shots out                    # and save pictures
npm run test:curbside:press                                    # presses that roll, last, miss a little or are taken away
node scripts/curbside-press.mjs --shots out --only hud         # and pictures of what each button on the display takes
```

`test:curbside:screens` mounts the real markup and classes with made-up numbers, no game and no GPU, and fails on a control under 44 px on touch, two controls or driving elements that overlap, or anything off the screen.
