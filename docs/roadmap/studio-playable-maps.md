# Publish a playable Curbside job or TETHER match

The map editors export JSON for editing and sharing. This command builds your JSON into the real standalone game. A player opens your page with a fresh browser. They do not need a Studio project or a previously imported map. Work from the repository root after `npm ci`. Use a new output folder for every build. The builder refuses to overwrite an existing directory.

## Curbside delivery

1. Open [Curbside Studio](../../examples/studio/curbside.html), choose **New town**, name it **New Harbor** and create the town. Keep its first road and the driver's start.
2. Choose **Activities → Jobs** and **Add job**. Put the destination on the road east of the start. The example uses X 60, Z 5. Keep the first call and **Coastal delivery**. For a longer route, [add dialogue and steps](curbside-maker-2.md).
3. Choose **Check**, resolve route warnings and try **Test drive**. Return to the town and **Export**. Save the exported JSON as `town.json` in the repository root.
4. Build the site.

```sh
npx vite-node scripts/playable-map.ts -- curbside town.json harbor-site
```

The town starts in play and offers the first job. Accept the call. Drive east to the marked destination. The builder also accepts a race-only town. With several jobs use `?job=job2` to request a different opening call by its saved ID. Game progress uses the normal custom town save slot. Give different towns distinct IDs. The build does not verify that a player can finish every authored task.

## TETHER match

1. Open [the arena editor](../../examples/tethered/editor.html?new). In **Arena tools**, choose **New**, name the arena **Beacon**, then **Done**. The starting floor has two spawns. The example leaves both in place.
2. In **Map**, choose **Team size** 1 and **Score limit** 7. Keep the default rules for this first round. Try **Watch bots**, then use **Export** in Arena tools. Save the file as `arena.json`. [Slipway](tether-arenas.md) adds gates, vehicles and weapons.
3. Build the site.

```sh
npx vite-node scripts/playable-map.ts -- tether arena.json beacon-site
```

The builder checks the custom arena ID, file and navigation. Open the site and tap **Deploy**. The match uses the new arena even on a clean device. Stored drafts are untouched. This is the local game with bots. Hosting a private multiplayer server is a [separate step](tether-arenas.md).

## Test before sharing

Run `python3 -m http.server 8080 --bind 127.0.0.1 --directory harbor-site` and open [the local site](http://127.0.0.1:8080/) in a private window. Use a separate port for Beacon. Keep the whole folder together when uploading it to an HTTPS static host. Publish each game at its own path. Use the bare page URL. An explicit `map` parameter selects another map.

To repeat the touch check of the two examples above, keep the names and IDs and run these commands. The check uses fresh browser storage, deploys in the custom arena and accepts the delivery. It checks startup and input. Play the rest of the route yourself to judge the difficulty.

```sh
node scripts/playable-map-smoke.mjs beacon-site harbor-site
node scripts/playable-map-smoke.mjs beacon-site harbor-site --webgl
```
