# First game in fifteen minutes

For a walkthrough from a blank project to a hosted mission, follow [Make your first small game](studio-first-mission.md).

Make a short driving game, test it on the phone and keep an editable copy. No code or account is needed.

## Minutes 0–3 · Create a project

1. Open [Studio home](https://deeek.org/fresnel-engine/studio/home.html). For a local checkout, run `npm run dev` and open `/studio/home.html` at the printed address.
2. Choose **New project**, type **Sunrise** in **Name** and select **Driving game · Pine Sprint** under **Template**. Tap **Create**.
3. The project contains a scene, a dashboard and a score. The **Start** badge marks the scene the player loads first.

## Minutes 3–8 · Make it yours

1. Choose **Edit in Studio**. Select **Rally car** in the scene tree. On a narrow screen open the tree and inspector from the bottom bar.
2. In **Inspect**, set **Grip** to `1.15`. Press Enter and wait for **Saved**. Select **Play**. Hold the up arrow on the pad and steer briefly to one side. On a keyboard use W, A, S and D.
3. Choose **Stop**. Select the project name at the top to return to the files. The running car resets each time. The grip change stays.

## Minutes 8–12 · Run the game

1. Choose **Publish game**, then **Web page**. Expand **Included files** to check the scene, music and dashboard. Choose **Download Sunrise.zip**.
2. Extract the ZIP. Serve that folder from a static host. For a local test, run `python3 -m http.server 8000` in it and open the server’s address. You can also use [single file](studio-publishing.md) to play without a server in a browser that runs local HTML.
3. Open the hosted address on a phone. Tap **Play**, try **Settings** and **Resume**, then hold **↑**. Cross the line beneath the gold gate. The game displays your time. Choose **Play again** to retry. The centre round arrow returns to the start screen.

## Minutes 12–15 · Keep a copy

Back in project files, **Export** downloads the editable `.fresnel.zip`. Keep this backup. **Import** on Studio home reads it on another device. Keep player downloads and editable archives in separate folders.

For a game on foot, create **Walk-about · Lantern Trail**. Walk past the lamps. The door opens as you approach. **Empty game · open ground** gives you a bare field with a finish gate. **Blank project · no files** keeps the original empty workspace.

Next, [edit the dashboard](studio-ui.md), [publish an installable game](studio-publishing.md) or [add a timed challenge](studio-extensions.md).
