# Play together on Wi-Fi

Open **Studio → Beacon Run** on two devices connected to the same Wi-Fi. This trial lets two people steer boats to a moving beacon. Each time both boats reach the ring together, the next ring lights up.

1. Tap **Invite** on the first phone. Leave this tab open. Share the invitation privately or show its QR code.
2. Open the link on the second phone, or choose **I have a link** and paste it. Tap **Join** and send the reply link back.
3. In the original tab, paste the reply and tap **Connect**. Opening the reply in a second tab of the same browser also works when the two tabs can exchange messages. If a messaging app opens its own browser, copy the reply to the original tab.
4. Tap or drag anywhere on the water. A keyboard also works after focusing the water. Rotate the screen if you like. **Leave** ends this pair. To reconnect, make a fresh invitation.

Both phones need to reach the same page. A localhost development address only works on the computer hosting it. Use a shared HTTPS deployment for phone testing. Some guest networks keep devices apart. Allow local network access when the browser asks. A suspended tab may stop sending movement.

[Portrait](studio-proof/together/phone-playing.jpg) · [Landscape](studio-proof/together/phone-landscape.jpg) · [Desktop](studio-proof/together/high-playing.jpg)

## Build a direct link into a game

The example uses the experimental `LocalPair` API. Keep one instance on each device. The three functions below run on separate user actions. The two instances exchange only the strings the players deliver.

```ts
import { LocalPair } from 'fresnel-engine/experimental';

const pair = new LocalPair();
pair.onPhase = phase => console.log(phase);
pair.onMessage = bytes => console.log(bytes.length);

export function invite() {
  return pair.invite(location.href);
}

export function join(invitation: string) {
  return pair.join(invitation, location.href);
}

export function connect(reply: string) {
  return pair.accept(reply);
}
```

When the phase is `playing`, call `pair.send(bytes)`. It returns false if the channel is closed or backed up. Call `pair.close()` on exit. Create a new instance for the next invitation. `readPairLink` checks a link without opening it or starting a connection.

Both devices gather all local candidates before sharing. The data channel requires no camera or microphone. There is no matchmaking, STUN, TURN or fallback server. The link fragment includes temporary connection details. Share it only with your partner. The page clears the fragment on load. A local BroadcastChannel can pass an opened reply back to the host tab. The other player needs no shared browser storage. The existing same-browser room APIs remain available.

Studio loads the MIT-licensed QR generator only when requested. A link longer than 1,050 characters uses copy or share. The runtime package has no QR dependency.

## Test results

Run `node scripts/together-phones-smoke.mjs`. Set `ROADMAP_SHOTS` for playfield images. Set `QR_DECODER` to a local jsQR browser script to decode the invitation and answer pictures and compare the strings. The test rejects outside HTTP requests, checks the empty ICE server list, sends an incorrect reply, pairs with a pasted reply and an opened reply, moves both boats, rotates the phone, scores and checks both Leave and closing a tab.

Desktop Chromium with two isolated browser contexts on one computer. Each timing is one observed run, including browser automation. Connect ends when both devices have received at least three packets.

| Profile | Invite / reply characters | Invite / reply time | Connect pasted / opened | Packets sent in 1.2 s |
| --- | --- | --- | --- | --- |
| Phone, 390 × 844 | 679–681 / 678–679 | 273–277 / 124–128 ms | 228 / 279 ms | 22–23 |
| High, 1280 × 720 | 674–678 / 677–678 | 253–256 / 75–91 ms | 191 / 324 ms | 22–23 |

Each update is six bytes at up to 20 Hz, at most 120 bytes per second per player before transport overhead. The field has a fixed 720 × 432 backing canvas. The test does not establish iPhone camera scanning, connectivity between two physical devices, router compatibility or wide-area play.
