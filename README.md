# Clips for motion from video (Job 336)

Made with Gemini's video tool. The man is invented, nobody real. 1280 × 720, 24 frames a second, 192 frames, no sound.

| Clip | Motion | Use |
|---|---|---|
| `sit.mp4` | Sits down on a chair, gets up again. One shot from the side | Best. Begin here |
| `car.mp4` | Gets into a car without doors and takes the wheel. One shot from the side, still from about second 5 on | Good. The car is right-hand drive: mirror it for our cars. He lifts a foot and puts it down again at 1 to 2 s: cut that out |
| `apple.mp4` | Picks an apple up from the ground, three times from three sides | Frames 71 to 143 (the side) only. Every shot is another performance, never mix them |

`*.json`: the joints as read, per frame `picture` (x, y as shares of the picture, depth, certainty) and `meters` (around the hips, y down, certainty).
`read.py` reads them: `python read.py clip.mp4 out.json`, with `mediapipe` and its [heavy pose model](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task) beside it.
`clean.py` is a first, quick clean-up of `sit`: smooth over 3 frames, turn the guessed depth until he stands upright (16.8 degrees), one length for left and right limbs, the near foot held still. Trembling at the wrists goes from 14 to 1.4 mm a frame, hips from 82 cm standing to 44 sitting. Still wrong: the far foot dips below the floor and slides, the near foot's small step while seated is lost, hands float beside the knees. It reads the joints in their raw form, not this JSON; take the steps, not the file.

Not for release: nothing here belongs in `main` or in a game.
