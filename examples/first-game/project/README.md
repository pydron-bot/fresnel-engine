# Night Round

Light six beacons on the hills before dark. Needs Node 22 or newer.

```sh
npm install
npm run dev      # play at the address it prints ("Network": the one for a phone on the same Wi-Fi)
npm run build    # the finished game, in dist/
```

The lessons: https://deeek.org/fresnel-engine/docs/night-round-1.html

`src/main.ts` is the game at its first step. `steps/` holds every step up to the finished game: copy one over
`src/main.ts` to play it. The engine is the file in `vendor/`; it is not on npm. The last lesson
uses the files in `online/` to make the game an app that starts without a network.
