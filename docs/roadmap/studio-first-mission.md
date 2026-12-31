# Make your first small game in Fresnel Studio

A radio relay has gone quiet. A guide offers directions, but there's a shortcut. You have 90 seconds to reach the tower. The game ends with a 325-point reward and a chance to play again.

You'll make **Night shift** in a blank project, try one route in Studio, then play the other route from the web page you publish. The guide uses Studio's **Signal Ridge** starter for the landscape, player movement, two characters, music and the initial route. You supply the reward, dialogue choice, camera and sound changes. You can finish this without writing code.

## Start with no files

1. Open [Studio home](https://deeek.org/fresnel-engine/studio/home.html). For a local checkout with dependencies installed, run `npm run dev` and open `/studio/home.html` at the address it prints.
2. Choose **New project**. Type **Night shift** in **Name**. Under **Template**, choose **Blank project · no files**. Tap **Create**.
3. Look for **In this project**. There should be no scene, music or dashboard listed. If you see an open field with a finish gate, you picked **Empty game**. You can still add Signal Ridge there, but your project archive will contain the extra scene.

Stay on the project page. This is where you choose what the player opens, keep a copy of your work and publish. The browser stores the working project locally. Use the same browser and site address until you have exported a backup.

## Give the player a destination

Choose **Missions** and then **Signal Ridge**. If you already have a mission, choose **New mission** to see the scene choices. The starter creates a mission named **Last signal**. Its name is separate from the project's title. In this new project Studio makes the mission the starting point.

In **Objectives**, find **Seconds** and **Reward**. Leave the time at 90. Replace 250 with `325` and tap outside the field. Choose **Undo** and check that Reward is 250 again. Choose **Redo** and check for 325. This is a good time to learn where those two buttons are.

Read the two objectives in order. **Meet the guide** comes first. **Reach the relay** comes second. Both use **Walk**, with a radius of 2 metres and no hold time. As soon as the player gets close enough the objective counts. Leave those positions alone for this run. The route is straight so you can test it with one thumb.

## Offer a shortcut

Open **Story**. The guide's first line explains the problem. Scroll to **Reply 1** and replace its text with **Get directions**. Tap outside the field. Check that **Destination 1** still starts at **Meet the guide**.

Leave **Straight to the relay** as the second reply. It starts at the second objective, skipping the first. Editing the text alone never changes that destination. This gives you two checks for the finished game. The short route should send you to the relay immediately. The long route should first show the guide as your target.

## Frame the opening and set the mix

1. Open **Shots**. Keep **Camera** selected and the playhead on the first key at 0 seconds. The first key sets the opening view. Later keys move the camera towards the conversation.
2. Scroll to **FOV · °**, enter `47` and leave the field. This is the camera's field of view. A smaller number shows a narrower part of the scene. If a different moment changed, use Undo and select the 0-second key before trying again.
3. Open **Sound**. Enter `62` in **Effects %**. Leave **Music %** at 45. The opening, drive and pressure cues already belong to this project. The mix changes their balance with the effects.
4. Choose **Save**. Wait for **Saved in project**. If you close the page while it still says **Unsaved changes**, the next visit may open the earlier version.

## Check the short route in Studio

From Sound, choose **Play**. A player opens inside the editor. Tap its **Play** button to begin. The first tap opens the preview and the second starts the game.

Tap **Skip** during the opening. The guide should now offer **Get directions** and **Straight to the relay**. Choose **Straight to the relay**. Check that your first target is the relay. If the guide is still the target, go back and check the second reply's destination.

Choose **Back to mission** and **Done**. Under the project files, choose **Edit Last signal**, open **Story** and check that **Get directions** survived closing the editor. Choose **Done** again.

## Make two downloads

Use **Export ZIP** on the project page first. Keep the archive ending in `.fresnel.zip`. It contains the editable project. You can bring that file back into Studio with **Import** on the home page. Copy it somewhere safe before clearing site data or changing devices.

Now choose **Publish game → Web page**. The review for this run showed five included files and a download of about 1.9 MB. The size changes with the player version. Choose **Download Night shift.zip**. This second archive contains a web player and the files it needs to run. Send this version to a static host. Keep the editable archive private unless you also want to share the source.

## Serve the page

Extract **Night shift.zip** into a folder called `night-shift`. Check that `night-shift/index.html` exists and that the other extracted files sit alongside it with their original names. Keep the folder structure intact. Opening the ZIP itself in a phone's file viewer won't start the game.

For a local check, open a terminal in the folder **containing** `night-shift`. With Python 3 installed, run

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [Night shift on this computer](http://127.0.0.1:8000/night-shift/). The server runs until you press Ctrl+C in its terminal. That address is private to this computer. For a separate phone, upload the extracted game folder to an HTTPS static host you control and open its `/night-shift/` address on the phone. The public upload is optional. Studio doesn't perform it.

If you see a directory listing, look for an extra folder created by your ZIP extractor. If you see a title but Play fails, check that the host serves the player script from the same folder and hasn't replaced it with an HTML fallback.

## Finish the long route

On the published page, tap **Play**, then **Skip**, then **Get directions**. You should start with **Meet the guide**. Turn the phone to landscape. Hold the forward arrow. Keep it held as the first target changes to **Reach the relay**. The straight course takes you through both objectives. Release when the result shows **COMPLETE · +325** above **Night shift**.

Tap **Play again**. The opening should start over. If the result was 250, check that you redid the reward edit and published again after saving. A downloaded game is a snapshot. Further changes in Studio require another web export.

## Reproduce the check

Run `node scripts/studio-first-mission.mjs` with dependencies, Python 3 and Playwright Chromium available. Set `ROADMAP_SHOTS` to a folder to capture the blank project, edits, review, dialogue and result. The test uses a fresh touch browser, downloads both archives, extracts the game with Python, serves it locally under `/night-shift/`, wins and starts again. It uses software rendering. Public hosting and physical phone performance are outside this check.

Next, try [changing the objectives and checkpoints](studio-missions.md), [connecting missions into a story](studio-stories.md) or [publishing an installable game](studio-publishing.md).
