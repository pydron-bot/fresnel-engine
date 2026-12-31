# Direct a face in Studio

**Faces** turns one written line into a silent, repeatable performance on a Fresnel character. It uses the same face shapes and five feelings as [Faces that move](faces.md). No microphone, voice generation or network service is involved.

[Happy](studio-proof/faces-happy.png) · [Open vowel](studio-proof/faces-open.png) · [Blink](studio-proof/faces-blink.png) · [Touch layout](studio-proof/faces-phone.png)

## A ten-minute rehearsal

1. Run `npm run dev`. Open `/studio/home.html` on the local server. Choose **More editors → Faces**. The preview starts paused.
2. Play “Wait, look at the moon!” and compare **Happy** and **Afraid**. Try **Strength** at half, then raise **Brows**. The changes apply to the entire line.
3. Replace the text with “Mơ, ba!” and keep **Speed** at 1. At about 0.30 seconds the lips meet for **M**. At 0.41 they round for **ơ**. At 0.96 they open for **a**. Drag the scrubber to compare. The blue bars mark letter timing and the white line shows your place.
4. Pull **Across** left and **Up / down** slightly down. Watch the upper lids follow. Set **Eyelids** to 100% for shut eyes, then return it to zero.
5. Turn off **Auto blink**, pause at the comma and tap **Add blink**. Studio advances to the closed frame. The orange line marks the onset. Tap the time chip to delete it or **Undo** to restore the last change.
6. **Save take** downloads `performance.face.json`. Change the feeling, then **Open** that file. Seek back to the vowel to compare it. Save before leaving the page. The last 50 edits are held in memory.

## Play the same take on a character

Use a `LivelyFace` already attached to a character. Save the JSON in the game's assets, load it as data, then validate and compile once. This example runs on an existing `LivelyFaces` batch.

```ts
import {
  checkFaceTake, compileFaceTake, type LivelyFace, type LivelyFaces,
} from 'fresnel-engine/characters';

export function rehearse(data: unknown, face: LivelyFace, batch: LivelyFaces) {
  checkFaceTake(data);
  const take = compileFaceTake(data);
  return (elapsedSeconds: number) => {
    const cue = take.pose(elapsedSeconds, face);
    batch.update();
    return { shape: cue.shape, finished: elapsedSeconds >= take.duration };
  };
}
```

Call the returned function after placing the head and before rendering. For many actors, pose each face before one shared batch update. While the line owns the facial controls, skip the usual FaceMotion update on that face. Resume that update after the line. Identity shapes, hair, head transform and skin remain the character's own.

The take stores a version, written line, mood, strength, brow offset, gaze, eyelid closure, reading speed, mouth amount and blink settings. `take.cues` contains seconds, letters and shapes. `take.blinks` lists the resulting onsets. Seek in either direction. Times outside the line clamp to its ends. Manual blink times are absolute seconds. Speed or text edits can move them past the end, where they stay visible in Studio but do not play.

## Scope and checks

This first version estimates lip positions from spelling and punctuation. Latin vowels with accents use their base letter. Other scripts mostly use a small jaw motion. Pronunciation, recorded speech alignment, full-body acting, imported face rigs and changing moods within a line need additional authoring. A file holds one take with up to 320 UTF-16 units and 64 manual blinks. It is separate from the scene project.

```sh
npx vitest run tests/faceTake.test.ts tests/livelyFaces.test.ts tests/dependencyRules.test.ts tests/kitSubpaths.test.ts
npx tsc -p tsconfig.examples.json
node scripts/studio-faces-smoke.mjs
node scripts/studio-faces-smoke.mjs --webgpu
```

The browser test checks the backend, the mouth interior on a vowel versus closed lips with eyes open, a blink, undo, rejection of a damaged file, identical rendered pixels after reopening, playback, and the preview staying visible above the lower controls at 390 px. The open-eye check guards a shared shader bug where later shapes could read the wrong vertex while the right eyelid was open. Software rendering verifies the picture and controls. Measure performance on a physical device.
