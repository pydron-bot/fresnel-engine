# Install and play offline

Use the last Night Round build for this check. An open game that keeps running after the network drops has only proved that the files it needed were already in memory.

## Build a complete release

Follow [the publishing lesson](../start/first-game/7-online.md) to add `offlineApp` from `fresnel-engine/vite`. Keep an independent cache ID per game. Keep the manifest identity, start URL and scope stable. Include every file the game needs in the build, including lazy levels and audio. Host it over HTTPS or on localhost.

In the built game register early and keep a visible status line.

```ts
import { installOffline, offlineText } from 'fresnel-engine/offline';

const line = document.createElement('p');
document.body.append(line);
void installOffline({
  onChange(status) {
    line.textContent = status.updateReady
      ? 'Update ready on next launch'
      : offlineText(status);
  },
});
```

## Prove the installation

1. In a clean profile wait for `ready`. Close the page.
2. Go offline and start the game again. Open a level you never visited. Start sound with a tap.
3. Reconnect. Publish a distinguishable second build. Keep one window open as the update downloads. Start a new window after the update is ready.
4. Check the old window can finish its round and the new one can read its save.

A full cache can report `unavailable` with `why` set to `full`. An interrupted download can continue on the next launch. Caches take storage on every device and updates can temporarily need two builds. Keep progress in [a separate save](save.md). Multiplayer still needs a connection.
